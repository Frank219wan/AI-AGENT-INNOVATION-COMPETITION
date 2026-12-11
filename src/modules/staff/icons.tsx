import type { ReactNode } from "react";

const paths = {
  box: (
    <>
      <path d="m12 3 9 5v8l-9 5-9-5V8l9-5Z" />
      <path d="m3 8 9 5 9-5M12 13v8M7.5 5.5l9 5V14" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.3" />
      <rect x="14" y="3" width="7" height="7" rx="1.3" />
      <rect x="3" y="14" width="7" height="7" rx="1.3" />
      <rect x="14" y="14" width="7" height="7" rx="1.3" />
    </>
  ),
  list: (
    <>
      <path d="M9 6h12M9 12h12M9 18h12" />
      <path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth="3" />
    </>
  ),
  sparkle: (
    <>
      <path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2Z" />
      <path d="M20 2v4m-2-2h4" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="m10 3-.6 2.3-2 .9-2.1-1.1-2 3.5 1.8 1.5v2.4L3.3 14l2 3.5 2.1-1.1 2 .9.6 2.7h4l.6-2.7 2-.9 2.1 1.1 2-3.5-1.8-1.5v-2.4l1.8-1.5-2-3.5-2.1 1.1-2-.9L14 3Z" />
    </>
  ),
  logOut: (
    <>
      <path d="M10 17l-5 0a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5M13 8l4 4-4 4m-4-4h12" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v2" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  checkCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12 2.3 2.3 4.7-4.7" />
    </>
  ),
  megaphone: (
    <>
      <path d="M3 10v4h4l10 4V6L7 10H3Zm4 4 2 5h3l-2-4m10-6 2-1m-2 7 2 1" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 7v5h-5M4 17v-5h5" />
      <path d="M5.4 8a7.5 7.5 0 0 1 12-2L20 9m-16 6 2.6 3a7.5 7.5 0 0 0 12-2" />
    </>
  ),
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  next: <path d="m6 6 8 6-8 6V6Zm12 0v12" />,
  pause: (
    <>
      <path d="M9 5v14M15 5v14" strokeWidth="3" />
    </>
  ),
  play: <path d="m8 5 11 7-11 7V5Z" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="m15 15 4 4" />
    </>
  ),
  ticket: (
    <path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4V6Zm12 2v1m0 3v1m0 3v1" />
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 3v4m10-4v4M3 10h18" />
    </>
  ),
  bot: (
    <>
      <rect x="4" y="7" width="16" height="13" rx="5" />
      <path d="M12 7V4m-2 0h4M2 12v4m20-4v4M8 13h.01M16 13h.01m-6 3a3 3 0 0 0 4 0" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 2v3" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export function Icon({
  name,
  size = 19,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
