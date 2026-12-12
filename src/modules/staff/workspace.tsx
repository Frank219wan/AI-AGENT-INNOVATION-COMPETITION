"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { COMPETITION_RULES } from "@/lib/business-rules";
import { subscribeQueueUpdates } from "@/lib/realtime/queue-updates";
import { createLiveStaffClient } from "./live-client";
import { getStaffAuth } from "./staff-auth";
import type {
  Announcement,
  CurrentAnnouncement,
} from "@/lib/contracts/approvals";
import type { StaffAction, StaffQueueSnapshot } from "@/lib/contracts/queue";
import { getStaffOperationsReport } from "@/modules/operations-agent/staff-report";
import { StaffClientError, type StaffClient, type StaffRole } from "./client";
import { createMockStaffClient } from "./mock-client";
import { Icon } from "./icons";
import { useI18n } from "@/lib/i18n/context";
import { LanguageToggle } from "@/lib/i18n/language-toggle";
import { HomeLink } from "@/components/home-link";
import Link from "next/link";
import { OperationsPanel, OperationsPreview } from "./operations-panel";
import {
  CurrentTicket,
  QueuePanel,
  WaitInfo,
  stationTime,
} from "./queue-panel";

type View = "overview" | "queue" | "operations" | "settings";
type Confirmation =
  | { type: "pause"; version: number }
  | { type: "complete"; action: StaffAction; ticket: string }
  | {
      type: "announcement";
      text: string;
      stationId: string;
      stationName: string;
      operatingDate: string;
      version: number;
    }
  | { type: "withdraw"; announcementId: string; text: string };
const views = [
  {
    id: "overview",
    label: "Overview",
    icon: "grid",
    title: "Station overview",
  },
  { id: "queue", label: "Pickup queue", icon: "list", title: "Pickup queue" },
  {
    id: "operations",
    label: "Operations Agent",
    icon: "sparkle",
    title: "Operations Agent",
  },
  {
    id: "settings",
    label: "Station settings",
    icon: "settings",
    title: "Station settings",
  },
] as const;
const roleLabels = { staff: "Staff", manager: "Manager" };
const titles = {
  pause: "Pause ticket issuance?",
  complete: "Confirm parcel pickup",
  announcement: "Review announcement",
  withdraw: "Withdraw announcement?",
};
const { timezone } = COMPETITION_RULES.station;
// Business Rules v1.2: a manager sets one daily window. Older servers omit it,
// so fall back to the competition default.
function hoursOf(snapshot: StaffQueueSnapshot | null | undefined) {
  return (
    snapshot?.hours ?? {
      open: COMPETITION_RULES.station.openingTime,
      close: COMPETITION_RULES.station.closingTime,
    }
  );
}
const shiftText = (snapshot: StaffQueueSnapshot | null | undefined) => {
  const { open, close } = hoursOf(snapshot);
  return `${open}–${close}`;
};
const shiftDate = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeZone: timezone,
});
const shiftDateZh = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "long",
  timeZone: timezone,
});
// English source labels; Dashboard shadows `views` with translated copies.
const viewDefinitions = views;

function Brand() {
  const { t } = useI18n();
  return (
    <Link href="/" className="pf-brand" title={t("Back to home")}>
      <span className="pf-brand-mark">
        <Icon name="box" size={25} />
      </span>
      <div>
        <strong>
          ParcelFlow <em>AI</em>
        </strong>
        <small>{t("Staff Console")}</small>
      </div>
    </Link>
  );
}

function StaffLogin({
  onDemo,
  onSignIn,
  authError,
  configured,
}: {
  onDemo: (role: StaffRole) => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  authError: string | null;
  configured: boolean;
}) {
  const [submitting, setSubmitting] = useState(false);
  const { t, tm } = useI18n();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setSubmitting(true);
    try {
      await onSignIn(
        String(fields.get("email") ?? "").trim(),
        String(fields.get("password") ?? ""),
      );
    } finally {
      const password = form.elements.namedItem("password");
      if (password instanceof HTMLInputElement) password.value = "";
      setSubmitting(false);
    }
  }
  return (
    <main className="pf-login">
      <div className="pf-login-card">
        <div className="pf-login-top">
          <HomeLink />
          <LanguageToggle />
        </div>
        <Brand />
        <div className="pf-login-illustration" aria-hidden="true" />
        <h1>{t("Staff sign-in")}</h1>
        {configured ? (
          <form className="pf-form" onSubmit={(event) => void submit(event)}>
            <label htmlFor="pf-email">{t("Staff email")}</label>
            <input
              type="email"
              id="pf-email"
              name="email"
              autoComplete="username"
              required
            />
            <label htmlFor="pf-password">{t("Password")}</label>
            <input
              type="password"
              id="pf-password"
              name="password"
              autoComplete="current-password"
              required
            />
            <button className="pf-btn pf-primary" disabled={submitting}>
              {submitting ? t("Signing in…") : t("Sign in")}
            </button>
          </form>
        ) : (
          <p>{t("Supabase sign-in is unavailable in this environment.")}</p>
        )}
        {authError && (
          <p className="pf-notice pf-notice-error" role="alert">
            {tm(authError)}
          </p>
        )}
        <p>{t("Try either role with synthetic data in the local demo.")}</p>
        <button className="pf-btn" onClick={() => onDemo("staff")}>
          <Icon name="user" />
          {t("Continue as staff")} <Icon name="arrow" size={17} />
        </button>
        <button className="pf-btn" onClick={() => onDemo("manager")}>
          <Icon name="settings" />
          {t("Continue as manager")} <Icon name="arrow" size={17} />
        </button>
      </div>
    </main>
  );
}

function ConfirmDialog({
  confirmation,
  blocked,
  onClose,
  onConfirm,
}: {
  confirmation: Confirmation;
  blocked: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const { t } = useI18n();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirmation.type !== "pause" || reason.trim())
      onConfirm(reason.trim());
  }
  return (
    <dialog
      className="pf-dialog"
      ref={dialog}
      aria-labelledby="pf-confirm-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form onSubmit={submit}>
        <div className="pf-dialog-head">
          <h2 id="pf-confirm-title">{t(titles[confirmation.type])}</h2>
          <button
            className="pf-icon-btn"
            type="button"
            aria-label={t("Close dialog")}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        {confirmation.type === "pause" && (
          <>
            <p>
              {t(
                "Students won’t be able to request new tickets. You can still serve the existing queue.",
              )}
            </p>
            <label htmlFor="pf-reason">{t("Reason shown to students")}</label>
            <input
              id="pf-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={200}
              required
            />
          </>
        )}
        {confirmation.type === "complete" && (
          <p>
            {t("Confirm you verified and handed over the parcel for")}{" "}
            <strong>{confirmation.ticket}</strong>
            {t(".")}
          </p>
        )}
        {confirmation.type === "announcement" && (
          <>
            <p>
              {confirmation.stationName === "the demo station"
                ? t(
                    "Confirm this exact text for publication to the demo station.",
                  )
                : t("Confirm this exact text for publication to {station}.", {
                    station: confirmation.stationName,
                  })}
            </p>
            <blockquote>{confirmation.text}</blockquote>
          </>
        )}
        {confirmation.type === "withdraw" && (
          <>
            <p>
              {t(
                "Students will stop seeing this announcement. Nothing replaces it.",
              )}
            </p>
            <blockquote>{confirmation.text}</blockquote>
          </>
        )}
        <div className="pf-form-actions">
          <button className="pf-btn" type="button" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            className="pf-btn pf-primary"
            disabled={
              blocked || (confirmation.type === "pause" && !reason.trim())
            }
          >
            {confirmation.type === "pause"
              ? t("Pause issuance")
              : confirmation.type === "complete"
                ? t("Confirm pickup")
                : confirmation.type === "withdraw"
                  ? t("Withdraw")
                  : t("Approve and publish")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function HoursSettings({
  snapshot,
  busy,
  onSaveHours,
}: {
  snapshot: StaffQueueSnapshot;
  busy: boolean;
  onSaveHours: (open: string, close: string, version: number) => void;
}) {
  const current = hoursOf(snapshot);
  const [edit, setEdit] = useState<{
    open: string;
    close: string;
    version: number;
  } | null>(null);
  const open = edit?.open ?? current.open;
  const close = edit?.close ?? current.close;
  const unfinished = snapshot.waitingCount + (snapshot.current ? 1 : 0);
  const invalid = !(open < close);
  const unchanged = open === current.open && close === current.close;
  const { t } = useI18n();
  const change = (field: "open" | "close", value: string) =>
    setEdit({
      open,
      close,
      version: edit?.version ?? snapshot.version,
      [field]: value,
    });
  return (
    <form
      className="pf-form pf-hours-form"
      aria-label={t("Operating hours")}
      onSubmit={(e) => {
        e.preventDefault();
        if (invalid || unchanged) return;
        onSaveHours(open, close, edit?.version ?? snapshot.version);
        setEdit(null);
      }}
    >
      <h3>{t("Operating hours (daily, {timezone})", { timezone })}</h3>
      <div className="pf-hours-row">
        <label>
          {t("Opens at")}
          <input
            type="time"
            step={60}
            required
            value={open}
            onChange={(e) => change("open", e.target.value)}
          />
        </label>
        <label>
          {t("Closes at")}
          <input
            type="time"
            step={60}
            required
            value={close}
            onChange={(e) => change("close", e.target.value)}
          />
        </label>
      </div>
      {invalid ? (
        <p role="alert">{t("Opening time must be before closing time.")}</p>
      ) : unfinished > 0 ? (
        <p>
          {unfinished === 1
            ? t("1 unfinished ticket today.")
            : t("{count} unfinished tickets today.", {
                count: unfinished,
              })}{" "}
          {t("Complete, skip or let them expire before changing hours.")}
        </p>
      ) : (
        <p>
          {t(
            "Applies to every day. Unfinished tickets expire at the closing time.",
          )}
        </p>
      )}
      <button
        className="pf-btn pf-primary"
        disabled={busy || invalid || unchanged || unfinished > 0}
      >
        {t("Save operating hours")}
      </button>
    </form>
  );
}

function noShowSecondsOf(snapshot: StaffQueueSnapshot) {
  return (
    snapshot.noShowTimeoutSeconds ??
    COMPETITION_RULES.queue.noShowTimeoutSeconds
  );
}

function NoShowSettings({
  snapshot,
  busy,
  onSaveNoShow,
}: {
  snapshot: StaffQueueSnapshot;
  busy: boolean;
  onSaveNoShow: (seconds: number, version: number) => void;
}) {
  const { noShowTimeoutMinSeconds: min, noShowTimeoutMaxSeconds: max } =
    COMPETITION_RULES.queue;
  const current = noShowSecondsOf(snapshot);
  const [edit, setEdit] = useState<{ value: string; version: number } | null>(
    null,
  );
  const value = edit?.value ?? String(current);
  const seconds = Number(value);
  const invalid =
    value.trim() === "" ||
    !Number.isInteger(seconds) ||
    seconds < min ||
    seconds > max;
  const unchanged = !invalid && seconds === current;
  const serving = Boolean(snapshot.current);
  const { t } = useI18n();
  return (
    <form
      className="pf-form pf-hours-form"
      aria-label={t("No-show wait")}
      onSubmit={(e) => {
        e.preventDefault();
        if (invalid || unchanged) return;
        onSaveNoShow(seconds, edit?.version ?? snapshot.version);
        setEdit(null);
      }}
    >
      <h3>{t("No-show wait")}</h3>
      <div className="pf-hours-row">
        <label>
          {t("Seconds before staff can skip ({min}–{max})", { min, max })}
          <input
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={1}
            required
            value={value}
            onChange={(e) =>
              setEdit({
                value: e.target.value,
                version: edit?.version ?? snapshot.version,
              })
            }
          />
        </label>
      </div>
      {invalid ? (
        <p role="alert">
          {t("Enter a whole number from {min} to {max}.", { min, max })}
        </p>
      ) : serving ? (
        <p>
          {t(
            "Complete or skip the ticket being served before changing the no-show wait.",
          )}
        </p>
      ) : (
        <p>
          {t(
            "Applies from the next call. Staff can skip a called ticket only after this wait.",
          )}
        </p>
      )}
      <button
        className="pf-btn pf-primary"
        disabled={busy || invalid || unchanged || serving}
      >
        {t("Save no-show wait")}
      </button>
    </form>
  );
}

function StationSettings({
  snapshot,
  busy,
  editable,
  onSave,
  onSaveHours,
  onSaveNoShow,
}: {
  snapshot: StaffQueueSnapshot;
  busy: boolean;
  editable: boolean;
  onSave: (name: string, version: number) => void;
  onSaveHours: (open: string, close: string, version: number) => void;
  onSaveNoShow: (seconds: number, version: number) => void;
}) {
  const [edit, setEdit] = useState<{ name: string; version: number } | null>(
    null,
  );
  const name = edit?.name ?? snapshot.stationName;
  const { t } = useI18n();
  return (
    <section className="pf-panel pf-pad pf-settings">
      <h2>{t("Station details")}</h2>
      {snapshot.role === "manager" && editable ? (
        <form
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (edit?.name.trim()) onSave(edit.name.trim(), edit.version);
            setEdit(null);
          }}
        >
          <label htmlFor="pf-station-name">{t("Station display name")}</label>
          <input
            id="pf-station-name"
            maxLength={120}
            required
            value={name}
            onChange={(e) =>
              setEdit({
                name: e.target.value,
                version: edit?.version ?? snapshot.version,
              })
            }
          />
          <button
            className="pf-btn pf-primary"
            disabled={
              busy || !name.trim() || name.trim() === snapshot.stationName
            }
          >
            {t("Save station name")}
          </button>
        </form>
      ) : (
        <p>
          <strong>{snapshot.stationName}</strong>
          <br />
          {snapshot.role === "manager"
            ? t("Station name editing is unavailable in the live console.")
            : t("A manager can edit the station name.")}
        </p>
      )}
      {snapshot.role === "manager" ? (
        <>
          <HoursSettings
            snapshot={snapshot}
            busy={busy}
            onSaveHours={onSaveHours}
          />
          <NoShowSettings
            snapshot={snapshot}
            busy={busy}
            onSaveNoShow={onSaveNoShow}
          />
        </>
      ) : (
        <p>
          {t("A manager can change the operating hours and the no-show wait.")}
        </p>
      )}
      <div className="pf-settings-policy">
        <h3>
          <Icon name="lock" size={16} />
          {t("Station policy")}
        </h3>
        <dl>
          <div>
            <dt>{t("Operating hours")}</dt>
            <dd>{t("Daily, {hours}", { hours: shiftText(snapshot) })}</dd>
          </div>
          <div>
            <dt>{t("Time zone")}</dt>
            <dd>{timezone}</dd>
          </div>
          <div>
            <dt>{t("No-show threshold")}</dt>
            <dd>
              {t("{seconds} seconds", {
                seconds: noShowSecondsOf(snapshot),
              })}
            </dd>
          </div>
          <div>
            <dt>{t("Daily numbering starts at")}</dt>
            <dd>{COMPETITION_RULES.station.dailyPrefix}001</dd>
          </div>
          <div>
            <dt>{t("End-of-day handling")}</dt>
            <dd>
              {t("Unfinished tickets expire at {time}", {
                time: hoursOf(snapshot).close,
              })}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

function ShiftBanner({ snapshot }: { snapshot: StaffQueueSnapshot }) {
  const status = snapshot.operatingStatus;
  const { t } = useI18n();
  return (
    <section className="pf-banner" aria-label={t("Station status")}>
      <div className="pf-banner-copy">
        <span className={`pf-badge pf-shift-${status}`}>
          <i />
          {status === "open"
            ? t("Station open")
            : status === "paused"
              ? t("Issuance paused")
              : t("Station closed")}
        </span>
        <h2>{snapshot.stationName}</h2>
        <p>
          {status === "paused"
            ? snapshot.pauseReason
            : status === "open"
              ? t("Serving until {time} today", {
                  time: hoursOf(snapshot).close,
                })
              : t("Daily pickup hours are {hours}", {
                  hours: shiftText(snapshot),
                })}
        </p>
      </div>
      <div className="pf-banner-art" aria-hidden="true" />
    </section>
  );
}

function Stats({
  snapshot,
  demo,
}: {
  snapshot: StaffQueueSnapshot;
  demo: boolean;
}) {
  const { t } = useI18n();
  return (
    <section className="pf-stats" aria-label={t("Shift statistics")}>
      <div className="pf-stat">
        <span className="pf-stat-icon pf-orange">
          <Icon name="users" />
        </span>
        <div>
          <p>{t("Waiting in queue")}</p>
          <strong>{snapshot.waitingCount}</strong>
          <small>{t("Tickets awaiting a call")}</small>
        </div>
      </div>
      <div className="pf-stat">
        <span className="pf-stat-icon pf-green">
          <Icon name="checkCircle" />
        </span>
        <div>
          <p>{t("Completed today")}</p>
          <strong>{snapshot.counts.completed}</strong>
          <small>{t("Parcels handed over")}</small>
        </div>
      </div>
      <div className="pf-stat">
        <span className="pf-stat-icon pf-yellow">
          <Icon name="clock" />
        </span>
        <div>
          <p>{t("Estimated wait")}</p>
          {demo ? (
            <WaitInfo snapshot={snapshot} />
          ) : (
            <>
              <strong>—</strong>
              <small>{t("Metrics service pending")}</small>
            </>
          )}
        </div>
      </div>
      <div className="pf-stat">
        <span className="pf-stat-icon pf-rose">
          <Icon name="ticket" />
        </span>
        <div>
          <p>{t("Expired today")}</p>
          <strong>{snapshot.counts.expired}</strong>
          <small>{t("Unfinished at closing")}</small>
        </div>
      </div>
    </section>
  );
}

function Dashboard({
  client,
  onLogout,
  onSessionExpired,
}: {
  client: StaffClient;
  onLogout: () => void;
  onSessionExpired: () => void;
}) {
  const demo = client.kind === "demo";
  const [snapshot, setSnapshot] = useState<StaffQueueSnapshot | null>(null);
  const [view, setView] = useState<View>("overview");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(
    null,
  );
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [published, setPublished] = useState<Announcement[]>([]);
  const [liveAnnouncement, setLiveAnnouncement] =
    useState<CurrentAnnouncement | null>(null);
  const writing = useRef(false);
  const generation = useRef(0);
  const requestRefresh = useRef<() => void>(() => {});
  const [observedAt, setObservedAt] = useState(0);
  const [clock, setClock] = useState(Date.now);
  const [readError, setReadError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const lastBoundary = useRef<string | null>(null);
  const { locale, t, tm } = useI18n();
  const views = viewDefinitions.map((item) => ({
    ...item,
    label: t(item.label),
    title: t(item.title),
  }));

  function acceptSnapshot(next: StaffQueueSnapshot) {
    const receivedAt = Date.now();
    setObservedAt(receivedAt);
    setClock(receivedAt);
    setSnapshot(next);
    setReadError(null);
  }

  useEffect(() => {
    let active = true;
    let reading = false;
    let queued = false;
    async function refresh() {
      if (!active || writing.current || document.hidden) return;
      if (reading) {
        queued = true;
        return;
      }
      const requestGeneration = generation.current;
      reading = true;
      try {
        const next = await client.queue();
        if (active && requestGeneration === generation.current)
          acceptSnapshot(next);
      } catch (error) {
        if (!active || requestGeneration !== generation.current) return;
        if (
          error instanceof StaffClientError &&
          error.code === "UNAUTHENTICATED"
        ) {
          onSessionExpired();
        } else {
          if (error instanceof StaffClientError && error.code === "FORBIDDEN")
            setSnapshot(null);
          setReadError(
            error instanceof StaffClientError
              ? error.message
              : "Could not load the queue. Refresh to try again.",
          );
        }
      } finally {
        reading = false;
        if (queued) {
          queued = false;
          void refresh();
        }
      }
    }
    requestRefresh.current = () => void refresh();
    void refresh();
    const tick = window.setInterval(() => {
      if (demo) void refresh();
      else setClock(Date.now());
    }, 1000);
    const unsubscribe = demo
      ? undefined
      : subscribeQueueUpdates({
          refetch: () => void refresh(),
          onConnectionChange: setConnected,
        });
    const onVisible = () => {
      if (demo) void refresh();
      else setClock(Date.now());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe?.();
    };
  }, [client, demo, onSessionExpired]);

  // Every publish or withdrawal bumps the station version, so re-read the live
  // announcement whenever the version changes (also after a page reload).
  const stationVersion = snapshot?.version;
  useEffect(() => {
    if (stationVersion === undefined) return;
    let active = true;
    client
      .currentAnnouncement()
      .then((next) => {
        if (active) setLiveAnnouncement(next);
      })
      .catch(() => {
        // Non-fatal: the queue stays usable if this read fails.
      });
    return () => {
      active = false;
    };
  }, [client, stationVersion]);

  const now = snapshot
    ? Date.parse(snapshot.asOf) + (demo ? 0 : Math.max(0, clock - observedAt))
    : 0;
  const date = snapshot?.operatingDate;
  const { open: openingTime, close: closingTime } = hoursOf(snapshot);
  const openAt = date ? Date.parse(`${date}T${openingTime}:00+08:00`) : 0;
  const closeAt = date ? Date.parse(`${date}T${closingTime}:00+08:00`) : 0;
  const hoursOpen = Boolean(date && now >= openAt && now < closeAt);
  const nextDayAt = date
    ? Date.parse(`${date}T00:00:00+08:00`) + 86_400_000
    : 0;
  const boundary =
    date &&
    (now >= nextDayAt
      ? `${date}:next-day`
      : now >= closeAt
        ? `${date}:close`
        : hoursOpen
          ? `${date}:open`
          : `${date}:before`);

  useEffect(() => {
    if (demo || !boundary) return;
    if (
      lastBoundary.current &&
      lastBoundary.current !== boundary &&
      !document.hidden
    ) {
      requestRefresh.current();
    }
    lastBoundary.current = boundary;
  }, [boundary, demo]);

  // The backend still owns expiration and counts. Effective hours immediately
  // gate controls while the closing read is in progress or issuance was paused.
  const displaySnapshot = useMemo(
    () =>
      snapshot && !hoursOpen && snapshot.operatingStatus !== "closed"
        ? { ...snapshot, operatingStatus: "closed" as const }
        : snapshot,
    [snapshot, hoursOpen],
  );
  const operations = useMemo(
    () =>
      displaySnapshot
        ? getStaffOperationsReport(displaySnapshot, {
            source: demo ? "synthetic" : "staff_metrics",
          })
        : null,
    [demo, displaySnapshot],
  );
  const writesBlocked = pending || Boolean(readError);

  async function run(operation: () => Promise<void>, success: string) {
    if (writing.current) return;
    writing.current = true;
    generation.current++;
    setPending(true);
    setNotice(null);
    let feedback = { text: success, error: false };
    try {
      await operation();
    } catch (error) {
      feedback = {
        text:
          error instanceof StaffClientError
            ? error.message
            : "The operation failed. Review the current state and try again.",
        error: true,
      };
    }
    try {
      acceptSnapshot(await client.queue());
    } catch (error) {
      if (error instanceof StaffClientError && error.code === "UNAUTHENTICATED")
        onSessionExpired();
      if (error instanceof StaffClientError && error.code === "FORBIDDEN")
        setSnapshot(null);
      setReadError(
        error instanceof StaffClientError
          ? error.message
          : "Could not refresh the queue.",
      );
    }
    setNotice(feedback);
    writing.current = false;
    setPending(false);
  }

  function changeView(next: View) {
    setNotice(null);
    setView(next);
    window.scrollTo(0, 0);
  }

  function ticketAction(action: StaffAction["action"]) {
    if (!snapshot || !hoursOpen || writesBlocked) return;
    if (action === "call_next") {
      void run(() => client.act({ action }), "Next ticket called.");
      return;
    }
    const current = snapshot.current;
    if (!current) return;
    const request = {
      action,
      ticketId: current.id,
      expectedVersion: current.version,
    };
    if (action === "complete") {
      setConfirmation({
        type: "complete",
        action: request,
        ticket: current.displayNumber,
      });
    } else {
      void run(
        () => client.act(request),
        action === "recall"
          ? `${current.displayNumber} called again.`
          : `${current.displayNumber} skipped.`,
      );
    }
  }

  function confirm(reason: string) {
    if (!confirmation) return;
    setConfirmation(null);
    if (
      writesBlocked ||
      (confirmation.type !== "announcement" &&
        confirmation.type !== "withdraw" &&
        !hoursOpen)
    )
      return;
    if (confirmation.type === "withdraw") {
      const { announcementId } = confirmation;
      void run(async () => {
        await client.withdraw(announcementId);
        setLiveAnnouncement(null);
      }, "Announcement withdrawn. Students no longer see it.");
      return;
    }
    if (confirmation.type === "pause") {
      void run(
        () =>
          client.setIssuance({
            paused: true,
            reason,
            expectedVersion: confirmation.version,
          }),
        "New ticket issuance paused.",
      );
    } else if (confirmation.type === "complete") {
      void run(
        () => client.act(confirmation.action),
        `${confirmation.ticket} completed.`,
      );
    } else {
      const { text, stationId, operatingDate, version } = confirmation;
      if (
        snapshot?.stationId !== stationId ||
        snapshot.operatingDate !== operatingDate
      ) {
        setNotice({
          text: "The station or shift changed. Review the draft again before publishing.",
          error: true,
        });
        return;
      }
      if (snapshot.version !== version) {
        setNotice({
          text: "The queue changed since you reviewed this announcement. Review the draft and confirm again.",
          error: true,
        });
        return;
      }
      void run(
        async () => {
          const handle = await client.approve({ text, stationId });
          const announcement = await client.publish({
            text,
            approvalId: handle.approvalId,
            expectedVersion: version,
          });
          setPublished((items) => [announcement, ...items]);
        },
        demo
          ? "Announcement published to the demo station."
          : "Announcement published to the station.",
      );
    }
  }

  const currentView = views.find(({ id }) => id === view);
  const serving = view === "overview" || view === "queue";
  return (
    <div className="pf-shell">
      <a href="#pf-main" className="pf-skip-link">
        {t("Skip to content")}
      </a>
      <aside className="pf-sidebar">
        <Brand />
        <nav aria-label="Staff navigation">
          {views.map(({ id, label, icon }) => (
            <button
              key={id}
              aria-current={id === view ? "page" : undefined}
              onClick={() => changeView(id)}
              title={label}
            >
              <Icon name={icon} size={19} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="pf-sidebar-bottom">
          <div className="pf-side-hours">
            <Icon name="clock" size={16} />
            <div>
              <strong>{t("Station hours")}</strong>
              <small>
                {t("{hours} MYT · Daily", { hours: shiftText(snapshot) })}
              </small>
            </div>
          </div>
          <div className="pf-profile">
            <span className="pf-avatar">
              <Icon name="user" size={18} />
            </span>
            <div>
              <strong>
                {demo ? t("Demo ") : ""}
                {snapshot ? t(roleLabels[snapshot.role]) : t("Operator")}
              </strong>
              <small>{demo ? t("Local session") : t("Supabase session")}</small>
            </div>
            <button
              className="pf-icon-btn"
              aria-label={t("Sign out")}
              title={t("Sign out")}
              disabled={pending}
              onClick={onLogout}
            >
              <Icon name="logOut" size={19} />
            </button>
          </div>
        </div>
      </aside>
      <div className="pf-content">
        <header className="pf-top">
          <span className="pf-location">
            <Icon name="box" size={17} />
            {t("Campus Parcel Service")}
          </span>
          <div>
            <HomeLink />
            <LanguageToggle />
            <span className="pf-demo">
              <i />
              {demo
                ? t("Local demo")
                : connected && !readError
                  ? t("Live updates")
                  : t("Checking for updates")}
            </span>
            <button
              className="pf-icon-btn pf-mobile-logout"
              aria-label={t("Sign out")}
              disabled={pending}
              onClick={onLogout}
            >
              <Icon name="logOut" />
            </button>
          </div>
        </header>
        <main className="pf-main" id="pf-main" tabIndex={-1}>
          <div className="pf-page-heading">
            <div>
              <h1>{currentView?.title}</h1>
              {snapshot && (
                <p>
                  <Icon name="calendar" size={16} />
                  {(locale === "zh" ? shiftDateZh : shiftDate).format(
                    new Date(now),
                  )}{" "}
                  <span>·</span> {stationTime.format(new Date(now))} MYT
                </p>
              )}
            </div>
            <div className="pf-page-actions">
              <button
                className="pf-btn pf-refresh"
                disabled={pending}
                onClick={() => void run(async () => {}, "Queue refreshed.")}
              >
                <Icon name="refresh" size={17} />
                <span>{t("Refresh")}</span>
              </button>
              {snapshot && serving && (
                <button
                  className="pf-btn pf-pause"
                  disabled={
                    writesBlocked ||
                    !hoursOpen ||
                    snapshot.operatingStatus === "closed"
                  }
                  onClick={() =>
                    snapshot.operatingStatus === "paused"
                      ? void run(
                          () =>
                            client.setIssuance({
                              paused: false,
                              expectedVersion: snapshot.version,
                            }),
                          "Ticket issuance resumed.",
                        )
                      : setConfirmation({
                          type: "pause",
                          version: snapshot.version,
                        })
                  }
                >
                  <Icon
                    name={
                      snapshot.operatingStatus === "paused" ? "play" : "pause"
                    }
                    size={17}
                  />
                  {snapshot.operatingStatus === "paused"
                    ? t("Resume issuance")
                    : t("Pause issuance")}
                </button>
              )}
            </div>
          </div>
          {readError && (
            <p className="pf-notice pf-notice-error" role="alert">
              {tm(readError)}
            </p>
          )}
          {notice && (
            <div
              className={`pf-notice ${notice.error ? "pf-notice-error" : ""}`}
              role={notice.error ? "alert" : "status"}
            >
              {tm(notice.text)}
              <button
                className="pf-icon-btn"
                aria-label={t("Dismiss message")}
                onClick={() => setNotice(null)}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          )}
          {displaySnapshot ? (
            <>
              {view === "overview" && (
                <>
                  <ShiftBanner snapshot={displaySnapshot} />
                  <Stats snapshot={displaySnapshot} demo={demo} />
                </>
              )}
              {serving && (
                <div className="pf-columns pf-queue-columns">
                  <QueuePanel
                    key={view}
                    snapshot={displaySnapshot}
                    full={view === "queue"}
                  />
                  <div className="pf-right">
                    <CurrentTicket
                      snapshot={displaySnapshot}
                      now={now}
                      busy={writesBlocked || !hoursOpen}
                      onAction={ticketAction}
                    />
                    {operations && (
                      <OperationsPreview
                        operations={operations}
                        demo={demo}
                        onOpen={() => changeView("operations")}
                      />
                    )}
                  </div>
                </div>
              )}
              {view === "operations" && operations && (
                <OperationsPanel
                  key={`${displaySnapshot.stationId}:${displaySnapshot.operatingDate}`}
                  operations={operations}
                  demo={demo}
                  busy={writesBlocked}
                  published={published}
                  live={liveAnnouncement}
                  onWithdraw={(item) =>
                    setConfirmation({
                      type: "withdraw",
                      announcementId: item.id,
                      text: item.text,
                    })
                  }
                  onReview={(text) =>
                    setConfirmation({
                      type: "announcement",
                      text,
                      stationId: displaySnapshot.stationId,
                      stationName: demo
                        ? "the demo station"
                        : displaySnapshot.stationName,
                      operatingDate: displaySnapshot.operatingDate,
                      version: displaySnapshot.version,
                    })
                  }
                />
              )}
              {view === "settings" && (
                <StationSettings
                  snapshot={displaySnapshot}
                  busy={pending}
                  editable={demo}
                  onSave={(name, expectedVersion) => {
                    if (client.kind === "demo")
                      void run(
                        () => client.saveSettings({ name, expectedVersion }),
                        "Station name saved.",
                      );
                  }}
                  onSaveHours={(open, close, expectedVersion) =>
                    void run(
                      () => client.setHours({ open, close, expectedVersion }),
                      `Operating hours saved: ${open}–${close} daily.`,
                    )
                  }
                  onSaveNoShow={(seconds, expectedVersion) =>
                    void run(
                      () =>
                        client.setNoShowTimeout({ seconds, expectedVersion }),
                      `No-show wait saved: ${seconds} seconds.`,
                    )
                  }
                />
              )}
            </>
          ) : (
            !notice &&
            !readError && (
              <p role="status">{t("Loading the station workspace…")}</p>
            )
          )}
        </main>
      </div>
      {confirmation && (
        <ConfirmDialog
          confirmation={confirmation}
          blocked={
            writesBlocked ||
            (confirmation.type !== "announcement" &&
              confirmation.type !== "withdraw" &&
              !hoursOpen)
          }
          onClose={() => setConfirmation(null)}
          onConfirm={confirm}
        />
      )}
    </div>
  );
}

const authConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

function LiveStaffWorkspace({ onDemo }: { onDemo: (role: StaffRole) => void }) {
  const [userId, setUserId] = useState<string | null | undefined>(
    authConfigured ? undefined : null,
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const { t, tm } = useI18n();
  const [client] = useState(() =>
    createLiveStaffClient(async () => {
      const auth = getStaffAuth();
      const result = await auth?.auth.getSession();
      return result?.data.session?.access_token ?? null;
    }),
  );

  useEffect(() => {
    const auth = getStaffAuth();
    if (!auth) return;
    const { data } = auth.auth.onAuthStateChange((event, session) => {
      if (
        event === "INITIAL_SESSION" ||
        event === "SIGNED_IN" ||
        event === "SIGNED_OUT" ||
        event === "TOKEN_REFRESHED"
      ) {
        setUserId(session?.user.id ?? null);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function signIn(email: string, password: string) {
    const auth = getStaffAuth();
    if (!auth) return;
    setAuthError(null);
    try {
      const { data, error } = await auth.auth.signInWithPassword({
        email,
        password,
      });
      if (error || !data.session) {
        setAuthError(
          error?.status && error.status >= 500
            ? "The sign-in service is unavailable. Try again shortly."
            : "Sign-in failed. Check your email and password.",
        );
        return;
      }
      setUserId(data.session.user.id);
    } catch {
      setAuthError("The sign-in service is unavailable. Try again shortly.");
    }
  }

  const expireSession = useCallback(() => {
    setUserId(null);
    setAuthError("Your staff session ended. Sign in again.");
    void getStaffAuth()?.auth.signOut({ scope: "local" });
  }, []);

  async function signOut() {
    try {
      const result = await getStaffAuth()?.auth.signOut({ scope: "local" });
      if (result?.error) throw result.error;
      setUserId(null);
      setAuthError(null);
    } catch {
      setAuthError("Could not sign out. Try again.");
    }
  }

  if (userId === undefined)
    return (
      <main className="pf-login">
        <p role="status">{t("Checking your session…")}</p>
      </main>
    );
  if (userId)
    return (
      <>
        {authError && (
          <p className="pf-notice pf-notice-error" role="alert">
            {tm(authError)}
          </p>
        )}
        <Dashboard
          key={userId}
          client={client}
          onLogout={() => void signOut()}
          onSessionExpired={expireSession}
        />
      </>
    );
  return (
    <StaffLogin
      onDemo={onDemo}
      onSignIn={signIn}
      authError={authError}
      configured={authConfigured}
    />
  );
}

const ignoreDemoExpiry = () => {};

export function StaffWorkspace({ demoRole }: { demoRole: StaffRole | null }) {
  const [demo, setDemo] = useState<StaffClient | null>(() =>
    demoRole ? createMockStaffClient(demoRole) : null,
  );
  return demo ? (
    <Dashboard
      client={demo}
      onSessionExpired={ignoreDemoExpiry}
      onLogout={() => {
        window.history.replaceState(null, "", window.location.pathname);
        setDemo(null);
      }}
    />
  ) : (
    <LiveStaffWorkspace
      onDemo={(role) => setDemo(createMockStaffClient(role))}
    />
  );
}
