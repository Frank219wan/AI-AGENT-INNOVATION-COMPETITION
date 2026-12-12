export function HomeArt({ scene }: { scene: "student" | "staff" }) {
  return (
    <svg viewBox="0 0 190 155" fill="currentColor" aria-hidden="true">
      {scene === "student" ? (
        <>
          <path d="M16 145h160v5H16z" />
          <path d="M47 48c0-15 10-26 24-26 13 0 23 10 23 24v9H47z" />
          <circle cx="71" cy="56" r="16" />
          <path d="M52 79c11-6 29-6 40 0 7 4 11 10 12 18l5 48H35l6-48c1-8 5-14 11-18Z" />
          <path d="M43 91 23 119c-3 4-2 10 2 13 4 3 9 2 12-2l22-24-16-15ZM93 91l22 15-8 13-26-15 12-13Z" />
          <path d="m116 100 28-13 30 13v33l-30 13-28-13v-33Z" />
          <path d="M64 113h13v32H64z" />
          <path
            d="m117 101 27 14 29-14m-29 14v29m-15-49 28 14m-28-14v13l9 5v-13"
            fill="none"
            stroke="#f4dec9"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M152 122h14v10h-14z" fill="#f4dec9" />
          <path
            d="M155 125h8m-8 3h5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          />
        </>
      ) : (
        <>
          <path d="M13 145h165v5H13z" />
          <path d="M91 25h75c6 0 10 4 10 10v59c0 6-4 10-10 10H91c-6 0-10-4-10-10V35c0-6 4-10 10-10Z" />
          <path d="M123 100h10v22h-10zM108 120h40v7h-40z" />
          <path d="M22 66c0-15 10-26 24-26s24 11 24 26v7H22z" />
          <circle cx="46" cy="72" r="16" />
          <path d="M27 94c10-6 28-6 38 0 8 5 13 13 14 23l3 28H11l3-28c1-10 6-18 13-23Z" />
          <path d="m64 101 26 16-8 13-29-11 11-18Z" />
          <path d="m138 116 20-9 21 9v19l-21 9-20-9v-19Z" />
          <path
            d="M93 39h70v46H93zm10 14h30m-30 11h46m-46 11h34m11-22h6"
            fill="none"
            stroke="#f4dec9"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="m139 116 19 10 20-10m-20 10v18m-12-32 20 10m-20-10v9l8 4v-9"
            fill="none"
            stroke="#f4dec9"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
}
