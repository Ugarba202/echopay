import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "EchoPay · Your permission, your independence",
    template: "%s · EchoPay",
  },
  description:
    "EchoPay is an accessible financial interaction and transaction authorization simulator.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
