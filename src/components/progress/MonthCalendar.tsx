// A month of check-ins and setbacks (#128). Check-in days are filled and setback
// days are outlined with a dot, so the two never differ by colour alone.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, isSameMonth, isToday, startOfMonth, startOfWeek, subMonths } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales, fill } from "@guru/shared/i18n";
import { dayKey } from "@guru/shared/logic/dates";
import { moodFor } from "@guru/shared/logic/mood";
import { cn } from "@/lib/utils";
import { listJournalEntries } from "@guru/shared/api/journalService";
import { listCheckIns, type CheckIn, type Relapse } from "@guru/shared/api/recoveryService";

interface MonthCalendarProps {
  userId: string | undefined;
  relapses: readonly Relapse[];
}

export function MonthCalendar({ userId, relapses }: MonthCalendarProps) {
  const { t, language } = useLanguage();
  const locale = dateLocales[language];
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [openDay, setOpenDay] = useState<Date | null>(null);

  const since = startOfMonth(month).toISOString();
  const until = endOfMonth(month).toISOString();
  const monthKey = dayKey(month);

  const { data: checkIns = [] } = useQuery({
    queryKey: ["check-ins", userId, "month", monthKey],
    queryFn: () => listCheckIns({ since, until, order: "asc" }),
    enabled: !!userId,
  });
  const { data: journal = [] } = useQuery({
    queryKey: ["journal-entries", userId, "month", monthKey],
    queryFn: () => listJournalEntries({ since, until, order: "asc" }),
    enabled: !!userId,
  });

  const byDay = useMemo(() => {
    const map = new Map<string, { checkIns: CheckIn[]; relapses: Relapse[]; journal: typeof journal }>();
    const slot = (key: string) => {
      let s = map.get(key);
      if (!s) map.set(key, (s = { checkIns: [], relapses: [], journal: [] }));
      return s;
    };
    for (const c of checkIns) slot(dayKey(new Date(c.created_at))).checkIns.push(c);
    for (const r of relapses) slot(dayKey(new Date(r.relapse_date))).relapses.push(r);
    for (const j of journal) slot(dayKey(new Date(j.created_at))).journal.push(j);
    return map;
  }, [checkIns, relapses, journal]);

  // Monday first, padded to whole weeks so the columns line up.
  const days = eachDayOfInterval({
    start: startOfWeek(month, { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
  });
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  const weekdayLong = new Intl.DateTimeFormat(locale, { weekday: "long" });
  const monthFormat = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const dayFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" });
  const fullFormat = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const timeFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  const atCurrentMonth = isSameMonth(month, new Date());
  const open = openDay ? byDay.get(dayKey(openDay)) : undefined;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="icon" className="h-10 w-10" aria-label={t("progress.prevMonth")} onClick={() => setMonth(subMonths(month, 1))}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </Button>
        <p className="text-sm font-medium" aria-live="polite">
          {monthFormat.format(month)}
        </p>
        <Button
          variant="outline"
          size="icon"
          className="h-10 w-10"
          aria-label={t("progress.nextMonth")}
          disabled={atCurrentMonth}
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {days.slice(0, 7).map((d) => (
          <span key={d.toISOString()} className="pb-1 text-xs font-medium text-muted-foreground" title={weekdayLong.format(d)} aria-hidden>
            {weekdayFormat.format(d)}
          </span>
        ))}
        {days.map((d) => {
          const info = byDay.get(dayKey(d));
          const inMonth = isSameMonth(d, month);
          const checked = !!info?.checkIns.length;
          const relapsed = !!info?.relapses.length;
          const future = d > new Date();
          const status = [checked && t("progress.legend.checkIn"), relapsed && t("progress.legend.relapse")].filter(Boolean).join(", ");
          if (!inMonth) return <span key={d.toISOString()} aria-hidden />;
          return (
            <button
              key={d.toISOString()}
              type="button"
              disabled={future}
              onClick={() => setOpenDay(d)}
              aria-label={status ? `${dayFormat.format(d)}: ${status}` : dayFormat.format(d)}
              className={cn(
                "relative flex h-10 items-center justify-center rounded-md text-xs font-medium tabular-nums transition-colors",
                "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                checked ? "bg-success text-success-foreground" : "bg-muted/60 text-foreground hover:bg-muted",
                relapsed && "ring-2 ring-inset ring-destructive",
                isToday(d) && !checked && "ring-1 ring-inset ring-primary",
                future && "cursor-default opacity-40",
              )}
            >
              {d.getDate()}
              {relapsed && <span className="absolute bottom-0.5 h-1.5 w-1.5 rounded-full bg-destructive" aria-hidden />}
            </button>
          );
        })}
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-success" aria-hidden />
          {t("progress.legend.checkIn")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="relative h-3 w-3 rounded-sm ring-2 ring-inset ring-destructive" aria-hidden />
          {t("progress.legend.relapse")}
        </li>
      </ul>

      <Dialog open={!!openDay} onOpenChange={(o) => !o && setOpenDay(null)}>
        {/* An empty day has a one-line description; a day with activity has its list instead. */}
        <DialogContent className="max-w-lg" {...(open ? { "aria-describedby": undefined } : {})}>
          <DialogHeader>
            <DialogTitle>{openDay && fullFormat.format(openDay)}</DialogTitle>
            {!open && <DialogDescription>{t("progress.noActivity")}</DialogDescription>}
          </DialogHeader>
          {open && (
            <div className="max-h-[60vh] space-y-4 overflow-y-auto">
              {open.checkIns.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">{t("progress.day.checkIns")}</h3>
                  {open.checkIns.map((c) => {
                    const mood = moodFor(c.mood);
                    return (
                      <div key={c.id} className="rounded-lg border border-success/30 bg-success/5 p-3 text-sm">
                        <p className="font-medium">
                          {mood ? `${mood.emoji} ${t(mood.labelKey)}` : c.mood}
                          {c.urge_intensity !== null && (
                            <span className="font-normal text-muted-foreground"> · {fill(t("progress.day.urge"), { value: c.urge_intensity })}</span>
                          )}
                          <span className="font-normal text-muted-foreground"> · {timeFormat.format(new Date(c.created_at))}</span>
                        </p>
                        {c.notes && <p className="mt-1 break-words text-muted-foreground">{c.notes}</p>}
                      </div>
                    );
                  })}
                </section>
              )}
              {open.journal.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">{t("progress.day.journal")}</h3>
                  {open.journal.map((j) => (
                    <div key={j.id} className="rounded-lg border border-chart-3/30 bg-chart-3/5 p-3 text-sm">
                      <p className="font-medium">{j.title || t("journal.untitled")}</p>
                      <p className="mt-1 line-clamp-3 break-words text-muted-foreground">{j.content}</p>
                    </div>
                  ))}
                </section>
              )}
              {open.relapses.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">{t("progress.relapsesTitle")}</h3>
                  {open.relapses.map((r) => (
                    <div key={r.id} className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
                      {r.notes ? <p className="break-words">{r.notes}</p> : <p className="text-muted-foreground">{t("progress.legend.relapse")}</p>}
                    </div>
                  ))}
                </section>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
