import { COMPETITION_RULES } from "@/lib/business-rules";
import {
  announcementApprovalRequestSchema,
  publishAnnouncementRequestSchema,
  type ApprovalHandle,
} from "@/lib/contracts/approvals";
import {
  issuanceControlRequestSchema,
  staffActionSchema,
  stationHoursRequestSchema,
  noShowTimeoutRequestSchema,
  stationSettingsPatchSchema,
  type StaffTicketView,
} from "@/lib/contracts/queue";
import {
  StaffClientError,
  type DemoStaffClient,
  type StaffRole,
} from "./client";

const STATION_ID = "00000000-0000-4000-8000-000000000001";
const DEMO_START = Date.parse("2026-12-11T06:16:00Z");
const { station, queue, approval } = COMPETITION_RULES;
const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: station.timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const iso = (at: number) => new Date(at).toISOString();

function fixture(
  number: number,
  status: StaffTicketView["status"],
  createdAt: number,
  calledAt: number | null = null,
  updatedAt = createdAt,
): StaffTicketView {
  return {
    id: `00000000-0000-4000-9000-${String(number).padStart(12, "0")}`,
    displayNumber: `A${String(number).padStart(3, "0")}`,
    status,
    version: status === "waiting" ? 0 : 1,
    createdAt: iso(createdAt),
    calledAt: calledAt === null ? null : iso(calledAt),
    skipEligibleAt:
      calledAt === null
        ? null
        : iso(calledAt + queue.noShowTimeoutSeconds * 1000),
    completedAt: status === "completed" ? iso(updatedAt) : null,
    updatedAt: iso(updatedAt),
    operatingDate: localDate.format(createdAt),
  };
}

function createFixtures() {
  const recent = Array.from({ length: 19 }, (_, index) => {
    const at = DEMO_START - (20 - index) * 40_000;
    const status = index === 13 ? "cancelled" : "completed";
    return fixture(
      index + 1,
      status,
      at - 35_000,
      status === "completed" ? at - 30_000 : null,
      at,
    );
  });
  return [
    ...recent,
    fixture(20, "called", DEMO_START - 133_000, DEMO_START - 32_000),
    ...Array.from({ length: 6 }, (_, index) =>
      fixture(21 + index, "waiting", DEMO_START - (6 - index) * 18_000),
    ),
  ];
}

// Browser-local synthetic session. A new login starts a fresh demo shift.
export function createMockStaffClient(
  role: StaffRole,
  elapsedClock: () => number = Date.now,
): DemoStaffClient {
  const started = elapsedClock();
  const now = () => DEMO_START + Math.max(0, elapsedClock() - started);
  let name = "Main Campus Parcel Station";
  let version = 42;
  let updated = DEMO_START;
  let pauseReason: string | null = null;
  let hours: { open: string; close: string } = {
    open: station.openingTime,
    close: station.closingTime,
  };
  let noShowTimeoutSeconds: number = queue.noShowTimeoutSeconds;
  const tickets = createFixtures();
  const approvals = new Map<string, ApprovalHandle>();
  let live: { id: string; text: string; publishedAt: string } | null = null;

  function bump(at: number) {
    version++;
    updated = at;
  }

  function updateTicket(
    ticket: StaffTicketView,
    status: StaffTicketView["status"],
    at: number,
  ) {
    ticket.status = status;
    ticket.version++;
    ticket.updatedAt = iso(at);
    bump(at);
  }

  function read() {
    const at = now();
    const date = localDate.format(at);
    const open = Date.parse(`${date}T${hours.open}:00+08:00`);
    const close = Date.parse(`${date}T${hours.close}:00+08:00`);
    for (const ticket of tickets) {
      const cutoff = Date.parse(
        `${ticket.operatingDate}T${hours.close}:00+08:00`,
      );
      if (
        at >= cutoff &&
        (ticket.status === "waiting" || ticket.status === "called")
      ) {
        updateTicket(ticket, "expired", at);
      }
    }
    const today = tickets.filter((ticket) => ticket.operatingDate === date);
    const waiting = today.filter((ticket) => ticket.status === "waiting");
    const terminal = today.filter(
      (ticket) => ticket.status !== "waiting" && ticket.status !== "called",
    );
    const closed = at < open || at >= close;
    return {
      at,
      closed,
      date,
      waiting,
      current: today.find((ticket) => ticket.status === "called") ?? null,
      terminal,
    };
  }

  function requireVersion(expected: number | undefined, actual: number) {
    if (expected !== undefined && expected !== actual) {
      throw new StaffClientError(
        "CONFLICT",
        "The queue changed. Review the refreshed state and try again.",
      );
    }
  }

  return {
    kind: "demo",
    async queue() {
      const { at, closed, date, waiting, current, terminal } = read();
      const count = (status: StaffTicketView["status"]) =>
        terminal.filter((ticket) => ticket.status === status).length;
      return {
        stationId: STATION_ID,
        stationName: name,
        operatingDate: date,
        operatingStatus: closed ? "closed" : pauseReason ? "paused" : "open",
        pauseReason,
        version,
        updatedAt: iso(updated),
        asOf: iso(at),
        role,
        hours: { ...hours },
        noShowTimeoutSeconds,
        current: current && { ...current },
        waitingCount: waiting.length,
        waiting: waiting.slice(0, 200).map((ticket) => ({ ...ticket })),
        recent: terminal
          .sort(
            (a, b) =>
              b.updatedAt.localeCompare(a.updatedAt) ||
              b.createdAt.localeCompare(a.createdAt),
          )
          .slice(0, 20)
          .map((ticket) => ({ ...ticket })),
        counts: {
          completed: count("completed"),
          cancelled: count("cancelled"),
          skipped: count("skipped"),
          expired: count("expired"),
        },
      };
    },
    async act(input) {
      const request = staffActionSchema.parse(input);
      const { at, current, closed, waiting } = read();
      if (closed)
        throw new StaffClientError("STATION_CLOSED", "The station is closed.");
      if (request.action === "call_next") {
        const next = waiting[0];
        if (current || !next) {
          throw new StaffClientError(
            "CONFLICT",
            "The next ticket is no longer available. Review the queue.",
          );
        }
        next.calledAt = iso(at);
        next.skipEligibleAt = iso(at + noShowTimeoutSeconds * 1000);
        updateTicket(next, "called", at);
        return;
      }
      if (!current || current.id !== request.ticketId) {
        throw new StaffClientError(
          "CONFLICT",
          "That ticket is no longer being served.",
        );
      }
      requireVersion(request.expectedVersion, current.version);
      if (
        request.action === "skip" &&
        at < Date.parse(current.skipEligibleAt ?? "")
      ) {
        throw new StaffClientError(
          "CONFLICT",
          "The no-show wait for this ticket has not finished yet.",
        );
      }
      if (request.action === "complete") current.completedAt = iso(at);
      const status = {
        recall: "called",
        skip: "skipped",
        complete: "completed",
      } as const;
      updateTicket(current, status[request.action], at);
    },
    async setIssuance(input) {
      const request = issuanceControlRequestSchema.parse(input);
      const { at } = read();
      requireVersion(request.expectedVersion, version);
      const reason = request.paused ? (request.reason ?? null) : null;
      if (reason !== pauseReason) {
        pauseReason = reason;
        bump(at);
      }
    },
    async setHours(input) {
      if (role !== "manager")
        throw new StaffClientError(
          "FORBIDDEN",
          "A manager must change the operating hours.",
        );
      const request = stationHoursRequestSchema.parse(input);
      const { at } = read();
      requireVersion(request.expectedVersion, version);
      if (request.open === hours.open && request.close === hours.close) return;
      if (
        tickets.some(
          (ticket) => ticket.status === "waiting" || ticket.status === "called",
        )
      )
        throw new StaffClientError(
          "CONFLICT",
          "Finish or close out all waiting and called tickets before changing hours.",
        );
      hours = { open: request.open, close: request.close };
      bump(at);
    },
    async setNoShowTimeout(input) {
      if (role !== "manager")
        throw new StaffClientError(
          "FORBIDDEN",
          "A manager must change the no-show wait.",
        );
      const request = noShowTimeoutRequestSchema.parse(input);
      const { at } = read();
      requireVersion(request.expectedVersion, version);
      if (request.seconds === noShowTimeoutSeconds) return;
      if (tickets.some((ticket) => ticket.status === "called"))
        throw new StaffClientError(
          "CONFLICT",
          "Complete or skip the ticket being served before changing the no-show wait.",
        );
      noShowTimeoutSeconds = request.seconds;
      bump(at);
    },
    async saveSettings(input) {
      if (role !== "manager")
        throw new StaffClientError(
          "FORBIDDEN",
          "A manager must change the station name.",
        );
      const request = stationSettingsPatchSchema.parse(input);
      const { at } = read();
      requireVersion(request.expectedVersion, version);
      const newName = request.name?.trim();
      if (!newName)
        throw new StaffClientError(
          "VALIDATION_ERROR",
          "Enter a station display name.",
        );
      if (name !== newName) {
        name = newName;
        bump(at);
      }
    },
    async approve(input) {
      const { stationId, text } =
        announcementApprovalRequestSchema.parse(input);
      if (stationId !== STATION_ID)
        throw new StaffClientError("NOT_FOUND", "Station not found.");
      const at = now();
      for (const [id, handle] of approvals) {
        if (Date.parse(handle.expiresAt) <= at) approvals.delete(id);
      }
      const handle: ApprovalHandle = {
        approvalId: crypto.randomUUID(),
        action: "publish_announcement",
        expiresAt: iso(at + approval.ttlSeconds * 1000),
        text,
      };
      approvals.set(handle.approvalId, handle);
      return { ...handle };
    },
    async publish(input) {
      const request = publishAnnouncementRequestSchema.parse(input);
      const { at } = read();
      const handle = approvals.get(request.approvalId);
      if (!handle || handle.text !== request.text) {
        throw new StaffClientError(
          "APPROVAL_REQUIRED",
          "Approve the exact announcement text again.",
        );
      }
      if (Date.parse(handle.expiresAt) <= at) {
        approvals.delete(handle.approvalId);
        throw new StaffClientError(
          "APPROVAL_EXPIRED",
          "The approval expired. Review the text again.",
        );
      }
      requireVersion(request.expectedVersion, version);
      approvals.delete(handle.approvalId);
      bump(at);
      live = {
        id: crypto.randomUUID(),
        text: request.text,
        publishedAt: iso(at),
      };
      return { ...live, status: "published" };
    },
    async currentAnnouncement() {
      return live
        ? { ...live, status: "published", visibleToStudents: true }
        : null;
    },
    async withdraw(announcementId) {
      if (live && live.id === announcementId) {
        live = null;
        bump(now());
      }
    },
  };
}
