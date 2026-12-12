type Sketch = "station" | "wait" | "queue" | "pickup";

const drawings: Record<Sketch, React.ReactNode> = {
  station: (
    <>
      <path d="M13 35 53 15l40 20v48H13V35Z" />
      <path d="M8 35h90M25 29v54m56-54v54M35 83V48h36v35M44 57h18M44 67h18" />
      <path d="m48 17 5-9 5 9M14 68h12m55 0h12" />
      <circle cx="82" cy="13" r="4" />
    </>
  ),
  wait: (
    <>
      <circle cx="52" cy="51" r="34" />
      <path d="M52 27v25l17 10M41 8h22M52 8v8M25 19l-7-7m61 7 7-7" />
      <path d="M18 76c-5-5-8-11-9-18m86-1c-1 7-4 13-9 19" />
      <circle cx="52" cy="51" r="3" />
    </>
  ),
  queue: (
    <>
      <path d="M19 29h67v17a8 8 0 0 0 0 16v17H19V62a8 8 0 0 0 0-16V29Z" />
      <path d="M67 29v7m0 8v7m0 8v7m0 8v5M29 45h26M29 55h17M29 65h22" />
      <path d="m22 17 7-8 7 8M52 16h15m-8-7v14M83 14l5-5m-2 14 7-2" />
    </>
  ),
  pickup: (
    <>
      <path d="m19 37 33-15 33 15v40L52 91 19 77V37Z" />
      <path d="m19 37 33 15 33-15M52 52v39m-17-61 33 15M35 45v17l9 4V49" />
      <path d="m73 16 4-7 4 7 7 4-7 4-4 7-4-7-7-4 7-4ZM14 13v13m-6-7h13" />
    </>
  ),
};

export function ParcelSketch({ variant }: { variant: Sketch }) {
  return (
    <svg
      width="106"
      height="106"
      viewBox="0 0 106 106"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {drawings[variant]}
    </svg>
  );
}
