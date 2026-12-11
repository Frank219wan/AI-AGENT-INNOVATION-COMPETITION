import type { Clock, StationHours } from "../types";

// Competition default; live pages use the hours returned by the server.
export const DEFAULT_HOURS: StationHours = {
  timezone: "Asia/Kuala_Lumpur",
  opens: "14:00",
  closes: "17:00",
};
const toMinutes = (hhmm: string) =>
  Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** "14:00" -> "2:00 PM". */
export function formatClock(hhmm: string): string {
  const minutes = toMinutes(hhmm);
  const hour = Math.floor(minutes / 60);
  const suffix = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${suffix}`;
}
/** "2:00 PM–5:00 PM". */
export function hoursLabel(hours: StationHours = DEFAULT_HOURS): string {
  return `${formatClock(hours.opens)}–${formatClock(hours.closes)}`;
}

export function stationDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
export function stationMinutes(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(date)
    .split(":");
  return Number(parts[0]) * 60 + Number(parts[1]);
}
export function isOpen(
  date: Date,
  hours: StationHours = DEFAULT_HOURS,
): boolean {
  const minutes = stationMinutes(date);
  return minutes >= toMinutes(hours.opens) && minutes < toMinutes(hours.closes);
}
export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}
export function nextBoundary(
  date: Date,
  hours: StationHours = DEFAULT_HOURS,
): number {
  const day = stationDate(date);
  for (const hour of [hours.opens, hours.closes]) {
    const boundary = new Date(`${day}T${hour}:00+08:00`).getTime();
    if (boundary > date.getTime()) return boundary - date.getTime();
  }
  return (
    new Date(`${day}T${hours.opens}:00+08:00`).getTime() +
    86_400_000 -
    date.getTime()
  );
}
// Synthetic time progresses naturally; never changes the operating system clock.
export class DemoClock implements Clock {
  private readonly startedAt = Date.now();
  constructor(private readonly initial: number) {}
  now() {
    return new Date(this.initial + Date.now() - this.startedAt);
  }
}
