import type { Metadata } from "next";
import { StaffWorkspace } from "@/modules/staff/workspace";
import "@/modules/staff/staff.css";

export const metadata: Metadata = {
  title: "Staff Console | ParcelFlow AI",
  description: "Staff workspace for the campus parcel station",
};

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string }>;
}) {
  const { demo } = await searchParams;
  const demoRole = demo === "manager" || demo === "staff" ? demo : null;
  return <StaffWorkspace demoRole={demoRole} />;
}
