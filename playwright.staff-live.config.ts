import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:31741";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "staff-live.spec.ts",
  use: { baseURL },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 31741",
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "https://supabase-e2e.invalid",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "",
    },
  },
});
