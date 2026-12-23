// Seven days, Monday first, each with its check-in mood (DESIGN_PLAN.md §6).
// The arrows move a week at a time, never past this week; tapping a day hands
// its date to the page.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { addDays, addWeeks, isAfter, isSameDay, startOfDay, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales } from "@guru/shared/i18n";
import { dayKey } from "@guru/shared/logic/dates";
import { moodFor } from "@guru/shared/logic/mood";
import { cn } from "@/lib/utils";

export interface WeekStripDay {
  /** The day, as dayKey gives it. */
  date: string;
  /** The stored mood ("Great" … "Difficult"); if a day has several, the first wins. */
  mood?: string | null;
}

interface WeekStripProps {
  checkIns: WeekStripDay[];
  /** Called with the tapped day's key; without it the days are not buttons. */
  onSelectDay?: (date: string) => void;
  /** The day to show as chosen. */
  selected?: string;
  /** Called with the new week's Monday, so the page can load that week. */
  onWeekChange?: (weekStart: Date) => void;
  /** Today, for tests. */
  today?: Date;
  /** Shown under the days, such as the chosen day's check-in. */
  children?: ReactNode;
  className?: string;
}

export function WeekStrip({ checkIns, onSelectDay, selected, onWeekChange, today: todayProp, children, className }: WeekStripProps) {
  const { t, language } = useLanguage();
  const locale = dateLocales[language];
  const today = startOfDay(todayProp ?? new Date());
  const [weeksBack, setWeeksBack] = useState(0);
  const prevRef = useRef<HTMLButtonElement>(null);

  const moods = useMemo(() => {
    const byDay = new Map<string, string>();
    for (const c of checkIns) if (c.mood && !byDay.has(c.date)) byDay.set(c.date, c.mood);
    return byDay;
  }, [checkIns]);

  const weekStart = addWeeks(startOfWeek(today, { weekStartsOn: 1 }), -weeksBack);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const shortDay = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const longDay = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
  const rangeDay = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });

  const move = (by: number) => {
    const next = Math.max(0, weeksBack + by);
    setWeeksBack(next);
    // Next disables itself on this week; keep keyboard focus on the strip.
    if (next === 0) prevRef.current?.focus();
    onWeekChange?.(addWeeks(startOfWeek(today, { weekStartsOn: 1 }), -next));
  };

  return (
    <div className={cn("rounded-lg border bg-card p-3 shadow-soft sm:p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <Button ref={prevRef} variant="ghost" size="icon" className="h-11 w-11" onClick={() => move(1)} aria-label={t("blocks.weekPrev")}>
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </Button>
        <p className="text-sm font-medium" aria-live="polite">
          {rangeDay.format(days[0])} – {rangeDay.format(days[6])}
        </p>
        <Button
          variant="ghost"
          size="icon"
          className="h-11 w-11"
          onClick={() => move(-1)}
          disabled={weeksBack === 0}
          aria-label={t("blocks.weekNext")}
        >
          <ChevronRight className="h-5 w-5" aria-hidden />
        </Button>
      </div>

      <ul aria-label={t("blocks.weekDays")} className="mt-2 grid grid-cols-7 gap-1">
        {days.map((day) => {
          const key = dayKey(day);
          const future = isAfter(day, today);
          const isToday = isSameDay(day, today);
          const mood = moodFor(moods.get(key));
          const status = future ? "" : mood ? `${mood.emoji} ${t(mood.labelKey)}` : t("blocks.noCheckIn");
          const label = [longDay.format(day), status].filter(Boolean).join(": ");
          const body = (
            <>
              <span className="text-caption text-muted-foreground">{shortDay.format(day)}</span>
              <span
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium tabular-nums",
                  isToday && "bg-primary text-primary-foreground",
                )}
              >
                {day.getDate()}
              </span>
              <span
                className={cn(
                  "h-2.5 w-2.5 rounded-full",
                  future ? "invisible" : mood ? mood.dotClass : "border border-muted-foreground",
                )}
              />
            </>
          );
          const cell = "flex min-h-11 w-full flex-col items-center gap-1 rounded-md py-1.5";
          return (
            <li key={key} className="min-w-0">
              {onSelectDay ? (
                <button
                  type="button"
                  onClick={() => onSelectDay(key)}
                  disabled={future}
                  aria-label={label}
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={selected === key}
                  className={cn(
                    cell,
                    "transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                    selected === key && "bg-accent",
                  )}
                >
                  {body}
                </button>
              ) : (
                <div className={cell} aria-label={label} role="group" aria-current={isToday ? "date" : undefined}>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {children && <div className="mt-3 border-t pt-3">{children}</div>}
    </div>
  );
}
