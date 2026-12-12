export function HomeArt({ scene }: { scene: "student" | "staff" }) {
  return (
    <svg viewBox="0 0 190 155" fill="currentColor" aria-hidden="true">
      {scene === "student" ? (
        <>
          <path d="M16 145h160v5H16z" />
          <path d="M30 85c-11 0-16 8-16 18v34c0 5 4 8 9 8h35V90c-9-3-19-5-28-5Z" />
          <path
            d="M23 88v-7c0-8 14-8 14 0v7"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path d="M50 59c0-22 10-34 25-34s26 12 26 34v21c0 6 2 10 6 13-9 3-17-2-19-10-2-7-1-21-1-28H64c0 7 1 21-2 28-3 8-11 13-20 10 5-4 8-9 8-15V59Z" />
          <path
            d="M57 57c0-13 7-22 18-22s18 9 18 22v6c0 13-8 23-18 23S57 76 57 63v-6Z"
            fill="#f4dec9"
          />
          <path d="M55 54c0-18 9-29 21-29 13 0 22 10 22 28-7-1-12-5-15-10-7 7-16 10-28 11Z" />
          <path d="M53 87c10-6 34-6 44 0 7 4 10 10 11 18l4 40H39l4-40c1-8 4-14 10-18Z" />
          <path d="M45 99 27 121c-3 4-2 9 2 12s9 2 12-2l19-20-15-12ZM98 98l19 11-8 13-25-12 14-12Z" />
          <path d="m116 100 28-13 30 13v33l-30 13-28-13v-33Z" />
          <path d="M68 116h13v29H68z" />
          <path
            d="M21 112h14v20H21z"
            fill="none"
            stroke="#f4dec9"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M55 87c4 9 6 21 6 37h-6c0-15-2-27-5-33l5-4ZM95 87c-4 9-6 21-6 37h6c0-15 2-27 5-33l-5-4Z"
            fill="#f4dec9"
          />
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
          <path d="M22 25h77c6 0 10 4 10 10v59c0 6-4 10-10 10H22c-6 0-10-4-10-10V35c0-6 4-10 10-10Z" />
          <path d="M56 101h10v21H56zM42 120h39v7H42z" />
          <path
            d="M128 57c0-12 7-20 17-20s17 8 17 20v6c0 13-7 22-17 22s-17-9-17-22v-6Z"
            fill="#f4dec9"
          />
          <path d="M127 59c-2-15 5-25 18-26 12-1 20 8 20 22l-4 5-3-14c-7 1-15-2-22 5l-9 8Z" />
          <path d="M126 89c11-6 30-6 41 0 8 5 12 13 13 22l3 34h-76l4-34c1-9 6-17 15-22Z" />
          <path d="m126 98-21 12 7 14 27-12-13-14Z" />
          <path d="m17 116 20-9 21 9v19l-21 9-20-9v-19Z" />
          <path
            d="M24 39h73v46H24zm10 14h31m-31 11h49m-49 11h37m7-22h7"
            fill="none"
            stroke="#f4dec9"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="m18 116 19 10 20-10m-20 10v18m-12-32 20 10m-20-10v9l8 4v-9m101-27 11 10 11-10m-11 10v17"
            fill="none"
            stroke="#f4dec9"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M149 119h13v11h-13z" fill="#f4dec9" />
          <path
            d="M152 122h7m-7 4h4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </>
      )}
    </svg>
  );
}
