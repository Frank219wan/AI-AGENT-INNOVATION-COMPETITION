import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ParcelFlow AI",
  description: "Parcel queue and agent project foundation",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
