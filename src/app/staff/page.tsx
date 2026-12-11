import type { Metadata } from "next";
import { getServerT } from "@/lib/i18n/server";
import { StaffWorkspace } from "@/modules/staff/workspace";
import "@/modules/staff/staff.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return {
    title: t("Staff Console | ParcelFlow AI"),
    description: t("Staff workspace for the campus parcel station"),
  };
}

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string }>;
}) {
  const { demo } = await searchParams;
  const demoRole = demo === "manager" || demo === "staff" ? demo : null;
  return <StaffWorkspace demoRole={demoRole} />;
}
