import type { Metadata } from "next";
import { AccountClient } from "@/components/AccountClient";

export const metadata: Metadata = {
  title: "Account",
  description: "Manage your SSA profiles, playback defaults, notifications, devices and privacy."
};

export default function AccountPage() {
  return <AccountClient />;
}
