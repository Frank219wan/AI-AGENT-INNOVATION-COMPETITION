export function HomeArt({ scene }: { scene: "student" | "staff" }) {
  return (
    <svg
      viewBox="0 0 190 155"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {scene === "student" ? (
        <>
          <path d="M15 143h160M25 50l11-13 11 13M36 37V25h30l9 12M154 25l5-10 5 10 10 5-10 5-5 10-5-10-10-5 10-5" />
          <circle cx="66" cy="61" r="18" />
          <path d="M49 56c5-16 24-18 34-8M48 92c8-6 31-7 39 1l8 49H36l9-44M42 104l-18 18 9 8 24-20M84 105l20 12 8-10-25-21M56 80v12m18-12v12" />
          <path d="m112 87 30-13 29 13v39l-29 13-30-13V87Zm0 0 30 14 29-14m-29 14v38m-14-58 30 13m-24 3v17l11 4v-17" />
          <path d="m102 118 12-11m-6 18 12-11" />
        </>
      ) : (
        <>
          <path d="M15 143h163M67 25h98a8 8 0 0 1 8 8v66a8 8 0 0 1-8 8H67a8 8 0 0 1-8-8V33a8 8 0 0 1 8-8Z" />
          <path d="M59 91h114m-67 16v15m-19 0h40M78 47h34m-34 12h20m28-12h27m-27 12h17m-65 14h65" />
          <circle cx="46" cy="71" r="15" />
          <path d="M31 68c6-13 23-15 30-4M21 143l4-43c5-9 35-9 40 0l7 43M44 86v16m-18 1 20 13 17-13m-18 13v27M24 113l-7 19m49-18 13 18" />
          <path d="m143 115 16-7 15 7v21l-15 7-16-7v-21Zm0 0 16 8 15-8m-15 8v20" />
        </>
      )}
    </svg>
  );
}
