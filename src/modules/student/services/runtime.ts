import type { StudentRuntime } from "../types";

// Until Frank approves real services, production fails closed before importing
// any mock composition. A Live factory can implement StudentRuntime directly.
export async function createStudentRuntime(): Promise<StudentRuntime> {
  if (process.env.NODE_ENV !== "development") {
    throw new Error(
      "The student demo is available only in local development. Live integration is not configured.",
    );
  }
  const { createBrowserDemo } = await import("../mocks/browser-runtime");
  return createBrowserDemo();
}
