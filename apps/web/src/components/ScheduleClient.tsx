"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, EmptyState, Skeleton, useToast } from "@ssa/ui";
import type { ScheduleEntryDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { BellIcon, CalendarIcon } from "./icons";

interface SchedulePayload {
  weekStart: string;
  weekEnd: string;
  timezone: string;
  entries: ScheduleEntryDTO[];
}

function ymd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function startOfWeek(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  const day = copy.getDay();
  copy.setDate(copy.getDate() - ((day + 6) % 7));
  return copy;
}

function dayKey(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function ScheduleClient({ initialWeek }: { initialWeek: string | null }) {
  const toast = useToast();
  const { user, profile } = useSession();
  const [weekOffset, setWeekOffset] = useState(0);
  const [payload, setPayload] = useState<SchedulePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reminders, setReminders] = useState<Set<number>>(new Set());
  const [busyId, setBusyId] = useState<number | null>(null);
  const [timezone, setTimezone] = useState<string>("");

  useEffect(() => {
    try {
      setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    } catch {
      setTimezone("UTC");
    }
  }, []);

  const baseWeek = useMemo(() => {
    if (initialWeek && /^\d{4}-\d{2}-\d{2}$/.test(initialWeek)) {
      const [year, month, day] = initialWeek.split("-").map(Number);
      return startOfWeek(new Date(year!, month! - 1, day!));
    }
    return startOfWeek(new Date());
  }, [initialWeek]);

  const weekStart = useMemo(() => addDays(baseWeek, weekOffset * 7), [baseWeek, weekOffset]);

  const loadReminders = useCallback(() => {
    if (!user || !profile) {
      setReminders(new Set());
      return;
    }
    api
      .reminders(profile.id)
      .then((response) => setReminders(new Set(response.items.map((entry) => entry.scheduleEntryId))))
      .catch(() => undefined);
  }, [user, profile]);

  useEffect(() => {
    loadReminders();
  }, [loadReminders, profile?.id]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .schedule({ week: ymd(weekStart), tz: timezone || undefined })
      .then((response) => {
        if (alive) setPayload(response);
      })
      .catch((cause) => {
        if (alive) {
          setError((cause as Error).message || "Could not load the schedule");
          setPayload(null);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [weekStart, timezone]);

  const toggleReminder = async (entryId: number) => {
    if (!user || !profile) {
      toast.error("Sign in to set episode reminders");
      return;
    }
    const has = reminders.has(entryId);
    setBusyId(entryId);
    try {
      if (has) {
        await api.removeReminder(profile.id, entryId);
        setReminders((current) => {
          const next = new Set(current);
          next.delete(entryId);
          return next;
        });
        toast.toast("Reminder removed");
      } else {
        await api.addReminder({ profileId: profile.id, scheduleEntryId: entryId });
        setReminders((current) => new Set(current).add(entryId));
        toast.success("We'll remind you when it airs");
      }
    } catch (cause) {
      toast.error((cause as Error).message || "Could not update the reminder");
    } finally {
      setBusyId(null);
    }
  };

  const days = useMemo(() => {
    const entries = payload?.entries ?? [];
    const todayKey = ymd(new Date());
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(weekStart, index);
      const key = ymd(date);
      return {
        key,
        date,
        isToday: key === todayKey,
        entries: entries
          .filter((entry) => dayKey(entry.airAt) === key)
          .sort((a, b) => Date.parse(a.airAt) - Date.parse(b.airAt))
      };
    });
  }, [payload, weekStart]);

  const rangeLabel = useMemo(() => {
    const end = addDays(weekStart, 6);
    const format: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
    const year = weekStart.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined;
    return `${weekStart.toLocaleDateString(undefined, { ...format, year })} – ${end.toLocaleDateString(undefined, { ...format, year: end.getFullYear() !== weekStart.getFullYear() ? "numeric" : undefined })}`;
  }, [weekStart]);

  const totalEntries = payload?.entries.length ?? 0;

  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <nav className="ssa-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Schedule</span>
        </nav>
        <h1 className="ssa-page-title">Release schedule</h1>
        <p className="ssa-page-sub">
          Every simulcast episode airing this week{timezone ? ` in ${timezone.replace(/_/g, " ")}` : ""}. Set a reminder and
          we&apos;ll ping you the moment it drops.
        </p>
      </div>

      <div className="ssa-schedule__toolbar">
        <div className="ssa-schedule__week">
          <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" onClick={() => setWeekOffset((value) => value - 1)} aria-label="Previous week">
            ← Previous
          </button>
          <span className="ssa-schedule__range" aria-live="polite">
            {rangeLabel}
          </span>
          <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" onClick={() => setWeekOffset((value) => value + 1)} aria-label="Next week">
            Next →
          </button>
          {weekOffset !== 0 ? (
            <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => setWeekOffset(0)}>
              This week
            </button>
          ) : null}
        </div>
        <span className="ssa-result-count">
          {loading ? "Loading…" : payload ? `${totalEntries} episode${totalEntries === 1 ? "" : "s"} scheduled` : ""}
        </span>
      </div>

      {error ? (
        <EmptyState
          icon={<CalendarIcon size={36} />}
          title="Schedule unavailable"
          body={error}
          action={
            <button type="button" className="ssa-btn ssa-btn--primary" onClick={() => setWeekOffset((value) => value)}>
              Try again
            </button>
          }
        />
      ) : loading && !payload ? (
        <div className="ssa-stack" aria-busy="true">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} style={{ height: 112 }} />
          ))}
        </div>
      ) : (
        <div className="ssa-schedule__days" style={{ opacity: loading ? 0.6 : 1 }}>
          {days.map((day) => (
            <section key={day.key} className="ssa-schedule__day" aria-label={day.date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}>
              <div className={`ssa-schedule__day-head ${day.isToday ? "is-today" : ""}`}>
                <h2>{day.date.toLocaleDateString(undefined, { weekday: "long" })}</h2>
                <span>
                  {day.date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  {day.isToday ? " · Today" : ""}
                </span>
              </div>
              {day.entries.length === 0 ? (
                <p className="ssa-hint">No episodes scheduled.</p>
              ) : (
                day.entries.map((entry) => {
                  const hasReminder = reminders.has(entry.id);
                  const airDate = new Date(entry.airAt);
                  const airsIn = airDate.getTime() - Date.now();
                  const isSoon = airsIn > 0 && airsIn < 24 * 3600 * 1000;
                  return (
                    <article key={entry.id} className="ssa-schedule__row">
                      <span className="ssa-schedule__time">{airDate.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span>
                      <img className="ssa-schedule__poster" src={entry.poster} alt="" loading="lazy" />
                      <div className="ssa-schedule__info">
                        <strong>
                          <Link href={`/series/${entry.slug}`}>{entry.title}</Link>
                        </strong>
                        <small>
                          Episode {entry.episodeNumber}
                          {entry.episodeTitle ? ` · ${entry.episodeTitle}` : ""}
                        </small>
                        <div className="ssa-chip-row">
                          {isSoon ? <Badge tone="new">Airs within 24h</Badge> : null}
                          {entry.genres.slice(0, 2).map((genre) => (
                            <Badge key={genre} tone="neutral">
                              {genre}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`ssa-btn ssa-btn--sm ssa-schedule__action ${hasReminder ? "ssa-btn--primary" : "ssa-btn--secondary"}`}
                        aria-pressed={hasReminder}
                        disabled={busyId === entry.id}
                        onClick={() => void toggleReminder(entry.id)}
                      >
                        <BellIcon size={14} filled={hasReminder} /> {hasReminder ? "Reminder set" : "Remind me"}
                      </button>
                    </article>
                  );
                })
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
