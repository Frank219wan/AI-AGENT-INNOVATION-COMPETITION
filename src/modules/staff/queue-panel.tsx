import { useState } from "react";
import type {
  StaffQueueSnapshot,
  StaffTicketView,
} from "@/lib/contracts/queue";
import type { TicketStatus } from "@/lib/contracts/common";
import { COMPETITION_RULES } from "@/lib/business-rules";
import { Icon } from "./icons";

export const stationTime = new Intl.DateTimeFormat("en-MY", {
  timeZone: COMPETITION_RULES.station.timezone,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export const statusLabels: Record<TicketStatus, string> = {
  waiting: "Waiting",
  called: "Called",
  completed: "Completed",
  skipped: "Skipped",
  cancelled: "Cancelled",
  expired: "Expired",
};

export function Status({ value }: { value: TicketStatus }) {
  return (
    <span className={`pf-badge pf-${value}`}>
      <i />
      {statusLabels[value]}
    </span>
  );
}

export function WaitInfo({ snapshot }: { snapshot: StaffQueueSnapshot }) {
  // The staff queue history is truncated. A full sample comes from the future M5 adapter.
  const assumedMinutes =
    COMPETITION_RULES.agent.waitEstimate.fallbackServiceMinutes;
  const calledRemaining = snapshot.current?.calledAt
    ? Math.max(
        0,
        assumedMinutes -
          (Date.parse(snapshot.asOf) - Date.parse(snapshot.current.calledAt)) /
            60_000,
      )
    : 0;
  const estimate = Math.ceil(
    snapshot.waitingCount * assumedMinutes + calledRemaining,
  );
  return (
    <>
      <strong>
        {snapshot.operatingStatus === "closed" ? "—" : `~${estimate} min`}
      </strong>
      <small>{assumedMinutes} min assumed per pickup</small>
    </>
  );
}

function TicketRow({
  ticket,
  position,
  history,
}: {
  ticket: StaffTicketView;
  position: number;
  history: boolean;
}) {
  return (
    <tr>
      <td className="pf-position">
        {history ? "—" : String(position).padStart(2, "0")}
      </td>
      <th scope="row">
        <span className="pf-ticket-mark">
          <Icon name="ticket" size={15} />
        </span>
        {ticket.displayNumber}
      </th>
      <td>
        <Status value={ticket.status} />
      </td>
      <td className="pf-time">
        {stationTime.format(
          new Date(history ? ticket.updatedAt : ticket.createdAt),
        )}
      </td>
    </tr>
  );
}

export function QueuePanel({
  snapshot,
  full,
}: {
  snapshot: StaffQueueSnapshot;
  full: boolean;
}) {
  const [history, setHistory] = useState(false);
  const [search, setSearch] = useState("");
  const items = history ? snapshot.recent : snapshot.waiting;
  const rows = items
    .map((ticket, index) => ({ ticket, position: index + 1 }))
    .filter(({ ticket }) =>
      ticket.displayNumber.includes(search.trim().toUpperCase()),
    );
  return (
    <section className="pf-panel pf-queue" aria-labelledby="pf-queue-title">
      <div className="pf-panel-heading">
        <div>
          <h2 id="pf-queue-title">Pickup queue</h2>
          <p>
            {history
              ? "Latest terminal tickets for this shift"
              : "Tickets are called in arrival order"}
          </p>
        </div>
        {!history && (
          <span className="pf-count">{snapshot.waitingCount} waiting</span>
        )}
      </div>
      <div className="pf-queue-tools">
        <div className="pf-switch" aria-label="Queue view">
          <button
            type="button"
            aria-pressed={!history}
            onClick={() => setHistory(false)}
          >
            Waiting
          </button>
          <button
            type="button"
            aria-pressed={history}
            onClick={() => setHistory(true)}
          >
            History
          </button>
        </div>
        <label className="pf-search">
          <Icon name="search" size={17} />
          <input
            type="search"
            aria-label="Find a ticket"
            placeholder="Find ticket..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <div className={full ? "" : "pf-table-scroll"}>
        <table>
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Ticket</th>
              <th scope="col">Status</th>
              <th scope="col">{history ? "Updated" : "Joined"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ ticket, position }) => (
              <TicketRow
                key={ticket.id}
                ticket={ticket}
                position={position}
                history={history}
              />
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="pf-empty">
            {search.trim()
              ? "No tickets match this search."
              : history
                ? "No completed or closed tickets yet."
                : "The waiting queue is empty."}
          </p>
        )}
      </div>
      {!history && snapshot.waitingCount > items.length && (
        <p className="pf-table-note">
          Showing the first {items.length} waiting tickets.
        </p>
      )}
    </section>
  );
}

export function CurrentTicket({
  snapshot,
  now,
  busy,
  onAction,
}: {
  snapshot: StaffQueueSnapshot;
  now: number;
  busy: boolean;
  onAction: (action: "call_next" | "recall" | "skip" | "complete") => void;
}) {
  const current = snapshot.current;
  const seconds = current?.skipEligibleAt
    ? Math.max(0, Math.ceil((Date.parse(current.skipEligibleAt) - now) / 1000))
    : 0;
  const timer = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const locked = busy || snapshot.operatingStatus === "closed";
  return (
    <section className="pf-panel pf-serving" aria-labelledby="pf-serving-title">
      <div className="pf-panel-heading">
        <h2 id="pf-serving-title">
          <Icon name="megaphone" size={21} />
          Now serving
        </h2>
        <span className="pf-counter">Counter 01</span>
      </div>
      <div className="pf-ticket">
        <span>{current ? "CURRENT TICKET" : "COUNTER STATUS"}</span>
        <strong>{current?.displayNumber ?? "Available"}</strong>
        <small>
          {current?.calledAt
            ? `Called at ${stationTime.format(new Date(current.calledAt))}`
            : "No ticket currently called"}
        </small>
      </div>
      <div className="pf-serving-actions">
        {current ? (
          <>
            <button
              className="pf-btn pf-primary"
              disabled={locked}
              onClick={() => onAction("complete")}
            >
              <Icon name="check" />
              Complete pickup
            </button>
            <div className="pf-serving-secondary">
              <button
                className="pf-btn"
                disabled={locked}
                onClick={() => onAction("recall")}
              >
                <Icon name="refresh" size={17} />
                Recall
              </button>
              <button
                className="pf-btn"
                disabled={locked || seconds > 0}
                onClick={() => onAction("skip")}
              >
                <Icon name="next" size={17} />
                Skip{seconds > 0 && <small>{timer}</small>}
              </button>
            </div>
          </>
        ) : (
          <button
            className="pf-btn pf-primary"
            disabled={locked || !snapshot.waiting.length}
            onClick={() => onAction("call_next")}
          >
            <Icon name="megaphone" />
            Call next
            {snapshot.waiting[0] && ` · ${snapshot.waiting[0].displayNumber}`}
          </button>
        )}
        {current && (
          <p className="pf-help">
            {seconds > 0
              ? "Skip unlocks 3 minutes after the first call."
              : "Skip if the customer has not arrived."}
          </p>
        )}
      </div>
    </section>
  );
}
