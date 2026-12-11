import type { Clock } from "../types";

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
export function isOpen(date: Date): boolean {
  const minutes = stationMinutes(date);
  return minutes >= 840 && minutes < 1020;
}
export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}
export function nextBoundary(date: Date): number {
  const day = stationDate(date);
  for (const hour of ["14:00", "17:00"]) {
    const boundary = new Date(`${day}T${hour}:00+08:00`).getTime();
    if (boundary > date.getTime()) return boundary - date.getTime();
  }
  return (
    new Date(`${day}T14:00:00+08:00`).getTime() + 86_400_000 - date.getTime()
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
