import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@ssa/ui/tokens.css";
import "@ssa/ui/styles.css";
import "./globals.css";
import { ToastProvider } from "@ssa/ui";
import { AdminSessionProvider } from "@/lib/session";
import { AdminShell } from "@/components/AdminShell";

export const metadata: Metadata = {
  title: { default: "SSA Admin", template: "%s | SSA Admin" },
  description: "SSA operations console.",
  robots: { index: false, follow: false }
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>
        <ToastProvider>
          <AdminSessionProvider>
            <AdminShell>{children}</AdminShell>
          </AdminSessionProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
