"""Generate synthetic ParcelFlow demo data (M6 QA).

Run from the repository root:
    python scripts/qa/generate_demo_fixtures.py

It writes one JSON file per scenario into tests/fixtures/demo/.
Each file contains:
  - "queueSummary":       what GET /api/stations/current/queue returns
  - "staffQueueSnapshot": what GET /api/staff/queue returns
  - "tickets":            every ticket of the day, with extra test fields
  - "expected":           the answers a correct system/Agent should give

Everything is fake: no names, student IDs, phone numbers or tracking numbers.
The same seed always produces the same files, so results are repeatable.
This script only writes local files. It never talks to any database.
"""

import json
import random
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

SEED = 20261211                     # fixed seed = same output every run
STATION_ID = "00000000-0000-4000-8000-000000000001"
STATION_NAME = "Synthetic Parcel Station"
MYT = timezone(timedelta(hours=8))  # Asia/Kuala_Lumpur, no daylight saving
OPEN_HOUR, CLOSE_HOUR = 14, 17      # Business rule B2: 14:00 to 17:00
NO_SHOW_SECONDS = 180               # B3: skip allowed 180 s after first call
OUTPUT_DIR = Path("tests/fixtures/demo")

# Each scenario: the local time "now", and how many tickets end up in each state.
SCENARIOS = [
    # name,          now,     completed, skipped, cancelled, waiting, called
    ("quiet",        "14:20",  3,         0,       0,         2,       1),
    ("normal",       "15:00", 20,         1,       1,         8,       1),
    ("busy",         "15:30", 35,         3,       2,        18,       1),
    ("critical",     "16:00", 50,         5,       3,        34,       1),
    ("near_closing", "16:45", 70,         4,       3,        25,       1),
]
TERMINAL = ("completed", "skipped", "cancelled", "expired")


def congestion_level(waiting):
    """Business rule B10: 0-4 low, 5-14 normal, 15-29 high, 30+ critical."""
    if waiting >= 30:
        return "critical"
    if waiting >= 15:
        return "high"
    if waiting >= 5:
        return "normal"
    return "low"


def utc_text(moment):
    """Malaysia time -> the UTC text format the API uses, e.g. 2030-12-09T07:30:00Z."""
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ticket_id(scenario, number):
    """A stable fake UUID, the same every run."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"parcelflow-demo/{scenario}/{number}"))


def make_ticket(rng, scenario, number, status, created, now, day):
    called = completed = None
    service_seconds = None
    if status in ("called", "completed", "skipped"):
        called = created + timedelta(minutes=1)
    if status == "completed":
        service_seconds = rng.randint(60, 300)          # 1 to 5 minutes
        completed = called + timedelta(seconds=service_seconds)
    if status == "skipped":
        updated = called + timedelta(seconds=NO_SHOW_SECONDS + 10)
    elif status == "called":
        updated = called
    elif status == "waiting":
        updated = created
    else:
        updated = completed or created + timedelta(minutes=2)
    return {
        "id": ticket_id(scenario, number),
        "displayNumber": f"A{number:03d}",              # A001, A002, ... restarts every day
        "status": status,
        "version": 0 if status == "waiting" else (2 if status in ("completed", "skipped") else 1),
        "createdAt": utc_text(created),
        "calledAt": utc_text(called) if called else None,
        "skipEligibleAt": utc_text(called + timedelta(seconds=NO_SHOW_SECONDS)) if called else None,
        "completedAt": utc_text(completed) if completed else None,
        "updatedAt": utc_text(min(updated, now)),
        "operatingDate": day.isoformat(),
        "serviceSeconds": service_seconds,              # extra field for Agent tests
    }


STAFF_FIELDS = ["id", "displayNumber", "status", "version", "createdAt", "calledAt",
                "skipEligibleAt", "completedAt", "updatedAt", "operatingDate"]


def staff_view(ticket):
    """Keep only the fields of the StaffTicketView contract."""
    return {key: ticket[key] for key in STAFF_FIELDS}


def build_views(name, tickets, now, day, status, version):
    waiting = [t for t in tickets if t["status"] == "waiting"]
    current = next((t for t in tickets if t["status"] == "called"), None)
    terminal = [t for t in tickets if t["status"] in TERMINAL]
    recent = sorted(terminal, key=lambda t: t["updatedAt"], reverse=True)[:20]
    count = lambda s: sum(1 for t in tickets if t["status"] == s)
    now_text = utc_text(now)
    summary = {
        "stationId": STATION_ID,
        "stationName": STATION_NAME,
        "operatingDate": day.isoformat(),
        "operatingStatus": status,
        "pauseReason": None,
        "currentlyCalled": current["displayNumber"] if current else None,
        "waitingCount": len(waiting),
        "announcement": None,
        "updatedAt": now_text,
        "version": version,
    }
    snapshot = {
        "stationId": STATION_ID,
        "stationName": STATION_NAME,
        "operatingDate": day.isoformat(),
        "operatingStatus": status,
        "pauseReason": None,
        "version": version,
        "updatedAt": now_text,
        "asOf": now_text,
        "role": "staff",
        "current": staff_view(current) if current else None,
        "waitingCount": len(waiting),
        "waiting": [staff_view(t) for t in waiting[:200]],   # FIFO, max 200
        "recent": [staff_view(t) for t in recent],            # newest first, max 20
        "counts": {s: count(s) for s in TERMINAL},
    }
    # peopleAhead for each waiting ticket: earlier waiting tickets only (B8).
    people_ahead = {t["displayNumber"]: i for i, t in enumerate(waiting)}
    return summary, snapshot, people_ahead


def build_scenario(rng, name, now_text, counts, day):
    completed, skipped, cancelled, waiting, called = counts
    hour, minute = map(int, now_text.split(":"))
    opening = datetime(day.year, day.month, day.day, OPEN_HOUR, 0, tzinfo=MYT)
    now = opening.replace(hour=hour, minute=minute)

    # Finished tickets first (oldest), then the called one, then waiting (newest).
    statuses = ["completed"] * completed + ["skipped"] * skipped + ["cancelled"] * cancelled
    rng.shuffle(statuses)
    statuses += ["called"] * called + ["waiting"] * waiting

    step = (now - opening) / (len(statuses) + 1)      # spread tickets evenly
    tickets = [make_ticket(rng, name, i, s, opening + step * i, now, day)
               for i, s in enumerate(statuses, start=1)]

    summary, snapshot, people_ahead = build_views(name, tickets, now, day, "open", len(tickets) * 2)
    return {
        "scenario": name,
        "synthetic": True,
        "nowLocal": now.isoformat(),
        "nowUtc": utc_text(now),
        "queueSummary": summary,
        "staffQueueSnapshot": snapshot,
        "tickets": tickets,
        "expected": {
            "congestion": congestion_level(waiting),
            "minutesUntilClose": CLOSE_HOUR * 60 - (hour * 60 + minute),
            "peopleAhead": people_ahead,
        },
    }


def build_after_closing(near_closing, day):
    """At 17:00 every waiting or called ticket becomes expired (B2, B3)."""
    close = datetime(day.year, day.month, day.day, CLOSE_HOUR, 0, tzinfo=MYT)
    tickets = json.loads(json.dumps(near_closing["tickets"]))   # deep copy
    for t in tickets:
        if t["status"] in ("waiting", "called"):
            t["status"] = "expired"
            t["version"] += 1
            t["updatedAt"] = utc_text(close)
    version = near_closing["queueSummary"]["version"] + 1
    summary, snapshot, _ = build_views("after_closing", tickets, close, day, "closed", version)
    return {
        "scenario": "after_closing",
        "synthetic": True,
        "nowLocal": close.isoformat(),
        "nowUtc": utc_text(close),
        "queueSummary": summary,
        "staffQueueSnapshot": snapshot,
        "tickets": tickets,
        "expected": {"congestion": "low", "minutesUntilClose": 0, "peopleAhead": {}},
    }


def main():
    rng = random.Random(SEED)
    day = datetime(2030, 12, 9).date()  # fake future date, same as M1's SQL tests
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    results = {}
    for name, now_text, *counts in SCENARIOS:
        results[name] = build_scenario(rng, name, now_text, counts, day)
    results["after_closing"] = build_after_closing(results["near_closing"], day)

    for name, data in results.items():
        path = OUTPUT_DIR / f"{name}.json"
        path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8", newline="\n")
        s = data["queueSummary"]
        print(f"{path}: {len(data['tickets'])} tickets, {s['waitingCount']} waiting, "
              f"congestion={data['expected']['congestion']}")


if __name__ == "__main__":
    main()
