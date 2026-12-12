import type { Metadata } from "next";
import { getServerT } from "@/lib/i18n/server";
import { StudentProvider } from "../../modules/student/hooks/use-student";
import { StudentShell } from "../../modules/student/components/shell";
import { StudentLocaleProvider } from "../../modules/student/i18n/provider";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return {
    title: t("Student Space · ParcelFlow AI"),
    description: t(
      "Plan your campus parcel pickup and recover your queue ticket.",
    ),
    referrer: "no-referrer",
  };
}
export default function StudentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <StudentLocaleProvider>
      <StudentProvider>
        <StudentShell>{children}</StudentShell>
      </StudentProvider>
    </StudentLocaleProvider>
  );
}
