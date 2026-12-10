import type { StudentRuntime } from "../types";

export function selectStudentMode(
  environment: string | undefined,
  search: string,
) {
  const params = new URLSearchParams(search);
  return environment === "development" &&
    (params.get("runtime") === "mock" || params.has("demo"))
    ? "mock"
    : "live";
}

export async function createStudentRuntime(): Promise<StudentRuntime> {
  if (
    selectStudentMode(process.env.NODE_ENV, window.location.search) === "mock"
  ) {
    const { createBrowserDemo } = await import("../mocks/browser-runtime");
    return createBrowserDemo();
  }
  const { createLiveRuntime } = await import("./live-runtime");
  return createLiveRuntime();
}
