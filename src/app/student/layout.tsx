import type { Metadata } from "next";
import { StudentProvider } from "../../modules/student/hooks/use-student";
import { StudentShell } from "../../modules/student/components/shell";

export const metadata: Metadata = {
  title: "Student Space · ParcelFlow AI",
  description: "Plan your campus parcel pickup and recover your queue ticket.",
  referrer: "no-referrer",
};
export default function StudentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <StudentProvider>
      <StudentShell>{children}</StudentShell>
    </StudentProvider>
  );
}
