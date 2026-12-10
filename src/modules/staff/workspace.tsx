"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { COMPETITION_RULES } from "@/lib/business-rules";
import type { Announcement } from "@/lib/contracts/approvals";
import type { StaffAction, StaffQueueSnapshot } from "@/lib/contracts/queue";
import { StaffClientError, type StaffClient, type StaffRole } from "./client";
import { createMockStaffClient } from "./mock-client";
import { Icon } from "./icons";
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
  | { type: "announcement"; text: string; stationId: string; version: number };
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
};
const { openingTime, closingTime, timezone } = COMPETITION_RULES.station;
const shiftHours = `${openingTime}–${closingTime}`;
const shiftDate = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeZone: timezone,
});

function Brand() {
  return (
    <div className="pf-brand">
      <span className="pf-brand-mark">
        <Icon name="box" size={25} />
      </span>
      <div>
        <strong>
          ParcelFlow <em>AI</em>
        </strong>
        <small>Staff Console</small>
      </div>
    </div>
  );
}

function DemoLogin({ onLogin }: { onLogin: (role: StaffRole) => void }) {
  return (
    <main className="pf-login">
      <div className="pf-login-card">
        <Brand />
        <div className="pf-login-illustration" aria-hidden="true" />
        <h1>Staff sign-in</h1>
        <p>
          Choose a demo role to explore the parcel station workspace with
          synthetic data.
        </p>
        <button className="pf-btn pf-primary" onClick={() => onLogin("staff")}>
          <Icon name="user" />
          Continue as staff <Icon name="arrow" size={17} />
        </button>
        <button className="pf-btn" onClick={() => onLogin("manager")}>
          <Icon name="settings" />
          Continue as manager <Icon name="arrow" size={17} />
        </button>
      </div>
    </main>
  );
}

function ConfirmDialog({
  confirmation,
  onClose,
  onConfirm,
}: {
  confirmation: Confirmation;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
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
          <h2 id="pf-confirm-title">{titles[confirmation.type]}</h2>
          <button
            className="pf-icon-btn"
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        {confirmation.type === "pause" && (
          <>
            <p>
              Students won’t be able to request new tickets. You can still serve
              the existing queue.
            </p>
            <label htmlFor="pf-reason">Reason shown to students</label>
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
            Confirm you verified and handed over the parcel for{" "}
            <strong>{confirmation.ticket}</strong>.
          </p>
        )}
        {confirmation.type === "announcement" && (
          <>
            <p>Confirm this exact text for publication to the demo station.</p>
            <blockquote>{confirmation.text}</blockquote>
          </>
        )}
        <div className="pf-form-actions">
          <button className="pf-btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            className="pf-btn pf-primary"
            disabled={confirmation.type === "pause" && !reason.trim()}
          >
            {confirmation.type === "pause"
              ? "Pause issuance"
              : confirmation.type === "complete"
                ? "Confirm pickup"
                : "Approve and publish"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function StationSettings({
  snapshot,
  busy,
  onSave,
}: {
  snapshot: StaffQueueSnapshot;
  busy: boolean;
  onSave: (name: string, version: number) => void;
}) {
  const [edit, setEdit] = useState<{ name: string; version: number } | null>(
    null,
  );
  const name = edit?.name ?? snapshot.stationName;
  return (
    <section className="pf-panel pf-pad pf-settings">
      <h2>Station details</h2>
      {snapshot.role === "manager" ? (
        <form
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (edit?.name.trim()) onSave(edit.name.trim(), edit.version);
            setEdit(null);
          }}
        >
          <label htmlFor="pf-station-name">Station display name</label>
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
            Save station name
          </button>
        </form>
      ) : (
        <p>
          <strong>{snapshot.stationName}</strong>
          <br />A manager can edit the station name.
        </p>
      )}
      <div className="pf-settings-policy">
        <h3>
          <Icon name="lock" size={16} />
          Fixed station policy
        </h3>
        <dl>
          <div>
            <dt>Operating hours</dt>
            <dd>Daily, {shiftHours}</dd>
          </div>
          <div>
            <dt>Time zone</dt>
            <dd>{timezone}</dd>
          </div>
          <div>
            <dt>No-show threshold</dt>
            <dd>{COMPETITION_RULES.queue.noShowTimeoutSeconds} seconds</dd>
          </div>
          <div>
            <dt>Daily numbering starts at</dt>
            <dd>{COMPETITION_RULES.station.dailyPrefix}001</dd>
          </div>
          <div>
            <dt>End-of-day handling</dt>
            <dd>Unfinished tickets expire at {closingTime}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

function ShiftBanner({ snapshot }: { snapshot: StaffQueueSnapshot }) {
  const status = snapshot.operatingStatus;
  return (
    <section className="pf-banner" aria-label="Station status">
      <div className="pf-banner-copy">
        <span className={`pf-badge pf-shift-${status}`}>
          <i />
          {status === "open"
            ? "Station open"
            : status === "paused"
              ? "Issuance paused"
              : "Station closed"}
        </span>
        <h2>{snapshot.stationName}</h2>
        <p>
          {status === "paused"
            ? snapshot.pauseReason
            : status === "open"
              ? `Serving until ${closingTime} today`
              : `Daily pickup hours are ${shiftHours}`}
        </p>
      </div>
      <div className="pf-banner-art" aria-hidden="true" />
    </section>
  );
}

function Stats({ snapshot }: { snapshot: StaffQueueSnapshot }) {
  return (
    <section className="pf-stats" aria-label="Shift statistics">
      <div className="pf-stat">
        <span className="pf-stat-icon pf-orange">
          <Icon name="users" />
        </span>
        <div>
          <p>Waiting in queue</p>
          <strong>{snapshot.waitingCount}</strong>
          <small>Tickets awaiting a call</small>
        </div>
      </div>
      <div className="pf-stat">
        <span className="pf-stat-icon pf-green">
          <Icon name="checkCircle" />
        </span>
        <div>
          <p>Completed today</p>
          <strong>{snapshot.counts.completed}</strong>
          <small>Parcels handed over</small>
        </div>
      </div>
      <div className="pf-stat">
        <span className="pf-stat-icon pf-yellow">
          <Icon name="clock" />
        </span>
        <div>
          <p>Estimated wait</p>
          <WaitInfo snapshot={snapshot} />
        </div>
      </div>
      <div className="pf-stat">
        <span className="pf-stat-icon pf-rose">
          <Icon name="ticket" />
        </span>
        <div>
          <p>Expired today</p>
          <strong>{snapshot.counts.expired}</strong>
          <small>Unfinished at closing</small>
        </div>
      </div>
    </section>
  );
}

function Dashboard({
  client,
  onLogout,
}: {
  client: StaffClient;
  onLogout: () => void;
}) {
  const [snapshot, setSnapshot] = useState<StaffQueueSnapshot | null>(null);
  const [view, setView] = useState<View>("overview");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(
    null,
  );
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [published, setPublished] = useState<Announcement[]>([]);
  const writing = useRef(false);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const next = await client.queue();
        if (active && !writing.current) setSnapshot(next);
      } catch {
        if (active && !writing.current)
          setNotice({
            text: "Could not load the queue. Refresh to try again.",
            error: true,
          });
      }
    }
    void refresh();
    // A local read drives the demo countdown and applies 17:00 expiration.
    const interval = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [client]);

  async function run(operation: () => Promise<void>, success: string) {
    if (writing.current) return;
    writing.current = true;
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
      setSnapshot(await client.queue());
    } catch {
      feedback = {
        text: `${feedback.text} Could not refresh the queue.`,
        error: true,
      };
      setSnapshot(null);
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
    if (!snapshot) return;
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
      void run(async () => {
        const { text, stationId, version } = confirmation;
        const handle = await client.approve({ text, stationId });
        const announcement = await client.publish({
          text,
          approvalId: handle.approvalId,
          expectedVersion: version,
        });
        setPublished((items) => [announcement, ...items]);
      }, "Announcement published to the demo station.");
    }
  }

  const currentView = views.find(({ id }) => id === view);
  const serving = view === "overview" || view === "queue";
  return (
    <div className="pf-shell">
      <a href="#pf-main" className="pf-skip-link">
        Skip to content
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
              <strong>Station hours</strong>
              <small>{shiftHours} MYT · Daily</small>
            </div>
          </div>
          <div className="pf-profile">
            <span className="pf-avatar">
              <Icon name="user" size={18} />
            </span>
            <div>
              <strong>
                Demo{" "}
                {snapshot
                  ? roleLabels[snapshot.role].toLowerCase()
                  : "operator"}
              </strong>
              <small>Local session</small>
            </div>
            <button
              className="pf-icon-btn"
              aria-label="Sign out"
              title="Sign out"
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
            Campus Parcel Service
          </span>
          <div>
            <span className="pf-demo">
              <i />
              Local demo
            </span>
            <button
              className="pf-icon-btn pf-mobile-logout"
              aria-label="Sign out"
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
                  {shiftDate.format(new Date(snapshot.asOf))} <span>·</span>{" "}
                  {stationTime.format(new Date(snapshot.asOf))} MYT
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
                <span>Refresh</span>
              </button>
              {snapshot && serving && (
                <button
                  className="pf-btn pf-pause"
                  disabled={pending || snapshot.operatingStatus === "closed"}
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
                    ? "Resume issuance"
                    : "Pause issuance"}
                </button>
              )}
            </div>
          </div>
          {notice && (
            <div
              className={`pf-notice ${notice.error ? "pf-notice-error" : ""}`}
              role={notice.error ? "alert" : "status"}
            >
              {notice.text}
              <button
                className="pf-icon-btn"
                aria-label="Dismiss message"
                onClick={() => setNotice(null)}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          )}
          {snapshot ? (
            <>
              {view === "overview" && (
                <>
                  <ShiftBanner snapshot={snapshot} />
                  <Stats snapshot={snapshot} />
                </>
              )}
              {serving && (
                <div className="pf-columns pf-queue-columns">
                  <QueuePanel
                    key={view}
                    snapshot={snapshot}
                    full={view === "queue"}
                  />
                  <div className="pf-right">
                    <CurrentTicket
                      snapshot={snapshot}
                      now={Date.parse(snapshot.asOf)}
                      busy={pending}
                      onAction={ticketAction}
                    />
                    <OperationsPreview
                      snapshot={snapshot}
                      onOpen={() => changeView("operations")}
                    />
                  </div>
                </div>
              )}
              {view === "operations" && (
                <OperationsPanel
                  snapshot={snapshot}
                  busy={pending}
                  published={published}
                  onReview={(text) =>
                    setConfirmation({
                      type: "announcement",
                      text,
                      stationId: snapshot.stationId,
                      version: snapshot.version,
                    })
                  }
                />
              )}
              {view === "settings" && (
                <StationSettings
                  snapshot={snapshot}
                  busy={pending}
                  onSave={(name, expectedVersion) =>
                    void run(
                      () => client.saveSettings({ name, expectedVersion }),
                      "Station name saved.",
                    )
                  }
                />
              )}
            </>
          ) : (
            !notice && <p role="status">Loading the station workspace…</p>
          )}
        </main>
      </div>
      {confirmation && (
        <ConfirmDialog
          confirmation={confirmation}
          onClose={() => setConfirmation(null)}
          onConfirm={confirm}
        />
      )}
    </div>
  );
}

export function StaffWorkspace({ demoRole }: { demoRole: StaffRole | null }) {
  const [client, setClient] = useState<StaffClient | null>(() =>
    demoRole ? createMockStaffClient(demoRole) : null,
  );
  return client ? (
    <Dashboard
      client={client}
      onLogout={() => {
        window.history.replaceState(null, "", window.location.pathname);
        setClient(null);
      }}
    />
  ) : (
    <DemoLogin onLogin={(role) => setClient(createMockStaffClient(role))} />
  );
}
