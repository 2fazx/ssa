import type { Metadata } from "next";
import { ScheduleClient } from "@/components/ScheduleClient";

export const metadata: Metadata = {
  title: "Release schedule",
  description: "See every anime episode airing this week in your timezone and set reminders on SSA."
};

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const query = await searchParams;
  const week = typeof query.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.week) ? query.week : null;
  return <ScheduleClient initialWeek={week} />;
}
