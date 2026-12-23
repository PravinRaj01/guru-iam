// Goals in three regions (#127): Active goals (progress ring and day tracker),
// Add a goal (an inline form, closed until asked) and Completed (closed until
// asked).
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { differenceInDays, format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { Check, ChevronDown, Loader2, Pencil, Plus, RotateCcw, Share2, Sparkles, Target, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/blocks/EmptyState";
import { ErrorState } from "@/components/blocks/ErrorState";
import { ListSkeleton } from "@/components/blocks/PageLoading";
import { ProgressRing } from "@/components/blocks/ProgressRing";
import { Section } from "@/components/blocks/Section";
import { DateRangePicker } from "@/components/DateRangePicker";
import ShareMilestoneDialog from "@/components/community/ShareMilestoneDialog";
import AISuggestDialog from "@/components/goals/AISuggestDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToastAction } from "@/components/ui/toast";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { dateLocales, fill } from "@guru/shared/i18n";
import { errorMessage } from "@guru/shared/logic/errors";
import { refreshEarnings } from "@/lib/refreshAfterSave";
import { cn } from "@/lib/utils";
import { getMyProfile, type PrivacySettings } from "@guru/shared/api/profileService";
import {
  completeGoalDay,
  createGoal,
  deleteGoal,
  listGoalCompletions,
  listGoals,
  undoGoalDay,
  updateGoal,
  type Goal,
} from "@guru/shared/api/goalsService";

/** The day tracker shows at most this many days. */
const MAX_DAYS = 30;

/** Each active goal gets its own accent, so the list doesn't read as one block. */
const GOAL_TONES = [
  { arc: "stroke-chart-3", chip: "bg-chart-3/15 text-chart-3" },
  { arc: "stroke-chart-5", chip: "bg-chart-5/15 text-chart-5" },
  { arc: "stroke-warning", chip: "bg-warning/20 text-warning-strong" },
  { arc: "stroke-chart-2", chip: "bg-chart-2/15 text-chart-2" },
];

/** The calendar date of day n (from 1) of a goal, in local time (#21). */
const dayDate = (startDate: string, n: number) => {
  const d = new Date(startDate);
  d.setDate(d.getDate() + n - 1);
  return d;
};

const Goals = () => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  // The finished goal the member chose to share (#185); never posted without that tap.
  const [sharing, setSharing] = useState<string | null>(null);
  const { data: profile } = useQuery({ queryKey: ["profile", user?.id], queryFn: getMyProfile, enabled: !!user });
  const shareAnonymously = !(profile?.privacy_settings as PrivacySettings | null | undefined)?.share_milestones;
  const [description, setDescription] = useState("");
  const [dateRange, setDateRange] = useState<DateRange | undefined>();
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [aiSuggestOpen, setAiSuggestOpen] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  const goalsQuery = useQuery({ queryKey: ["goals", user?.id], queryFn: listGoals, enabled: !!user });
  // Same key as the Dashboard's, so both share one copy of the list.
  const completionsQuery = useQuery({ queryKey: ["goal-completions", user?.id], queryFn: listGoalCompletions, enabled: !!user });

  const goals = goalsQuery.data ?? [];
  const active = goals.filter((g) => !g.completed);
  const completed = goals.filter((g) => g.completed);
  const doneDays = useMemo(() => {
    const byGoal = new Map<string, Set<string>>();
    for (const c of completionsQuery.data ?? []) {
      if (!byGoal.has(c.goal_id)) byGoal.set(c.goal_id, new Set());
      byGoal.get(c.goal_id)!.add(c.completion_date);
    }
    return byGoal;
  }, [completionsQuery.data]);

  const dateFormat = new Intl.DateTimeFormat(dateLocales[language], { day: "numeric", month: "short", year: "numeric" });
  const dayFormat = new Intl.DateTimeFormat(dateLocales[language], { weekday: "short", day: "numeric", month: "short" });

  const refresh = () => {
    for (const key of ["goals", "goal-completions", "dashboard"]) void queryClient.invalidateQueries({ queryKey: [key] });
    // A finished goal can earn an achievement and XP on the server.
    refreshEarnings(queryClient);
  };

  const resetForm = () => {
    setTitle("");
    setDescription("");
    setDateRange(undefined);
    setEditingId(null);
  };

  const openForm = () => {
    setFormOpen(true);
    // After the form renders.
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      titleRef.current?.focus({ preventScroll: true });
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    const fields = {
      title: title.trim(),
      description: description.trim() || null,
      target_days: dateRange?.from && dateRange?.to ? differenceInDays(dateRange.to, dateRange.from) : null,
      start_date: dateRange?.from?.toISOString() ?? null,
      end_date: dateRange?.to?.toISOString() ?? null,
    };
    try {
      if (editingId) {
        await updateGoal(editingId, fields);
        toast({ title: t("goals.toastUpdated") });
      } else {
        await createGoal(fields);
        toast({ title: t("goals.toastCreated") });
      }
      resetForm();
      setFormOpen(false);
      refresh();
    } catch (error) {
      toast({ title: t("goals.saveFailed"), description: errorMessage(error), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (goal: Goal) => {
    setEditingId(goal.id);
    setTitle(goal.title);
    setDescription(goal.description || "");
    setDateRange({
      from: goal.start_date ? new Date(goal.start_date) : undefined,
      to: goal.end_date ? new Date(goal.end_date) : undefined,
    });
    openForm();
  };

  const act = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      toast({ title: success });
      refresh();
    } catch (error) {
      toast({ title: t("goals.actionFailed"), description: errorMessage(error), variant: "destructive" });
    }
  };

  const handleDelete = (goal: Goal) =>
    act(async () => {
      await deleteGoal(goal.id);
      if (editingId === goal.id) resetForm();
    }, t("goals.toastDeleted"));

  // Completing a goal can earn an achievement (awarded on the server). The
  // toast offers to share it; nothing is posted unless the member taps that.
  const setDone = async (goal: Goal, done: boolean) => {
    if (!done) return act(() => updateGoal(goal.id, { completed: false }), t("goals.toastReopened"));
    try {
      await updateGoal(goal.id, { completed: true });
      toast({
        title: t("goals.toastDone"),
        action: (
          <ToastAction altText={t("goals.shareToCommunity")} onClick={() => setSharing(goal.title)}>
            {t("goals.shareToCommunity")}
          </ToastAction>
        ),
      });
      refresh();
    } catch (error) {
      toast({ title: t("goals.actionFailed"), description: errorMessage(error), variant: "destructive" });
    }
  };

  const toggleDay = async (goal: Goal, n: number) => {
    if (!goal.start_date) return;
    const dateStr = format(dayDate(goal.start_date, n), "yyyy-MM-dd");
    try {
      if (doneDays.get(goal.id)?.has(dateStr)) await undoGoalDay(goal.id, dateStr);
      else await completeGoalDay(goal.id, dateStr);
      refresh();
    } catch (error) {
      toast({ title: t("goals.actionFailed"), description: errorMessage(error), variant: "destructive" });
    }
  };

  const datesLine = (goal: Goal) => {
    if (goal.start_date && goal.end_date)
      return fill(t("goals.dates"), { start: dateFormat.format(new Date(goal.start_date)), end: dateFormat.format(new Date(goal.end_date)) });
    if (goal.start_date) return fill(t("goals.from"), { start: dateFormat.format(new Date(goal.start_date)) });
    return null;
  };

  const goalActions = (goal: Goal) => (
    <div className="-my-1 flex shrink-0 gap-1">
      <Button
        variant="ghost"
        size="icon"
        className="h-9 w-9"
        aria-label={fill(t("goals.editAria"), { title: goal.title })}
        onClick={() => handleEdit(goal)}
      >
        <Pencil className="h-4 w-4" aria-hidden />
      </Button>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={fill(t("goals.deleteAria"), { title: goal.title })}>
            <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("goals.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("goals.deleteDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("goals.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => handleDelete(goal)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t("goals.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );

  let activeList;
  if (goalsQuery.isPending) {
    activeList = <ListSkeleton rows={3} />;
  } else if (goalsQuery.isError) {
    activeList = <ErrorState onRetry={() => goalsQuery.refetch()} retrying={goalsQuery.isFetching} />;
  } else if (active.length === 0) {
    activeList = (
      <EmptyState
        icon={Target}
        title={t("goals.noActive")}
        description={t("goals.noActiveHint")}
        action={{ label: t("goals.showForm"), onClick: openForm }}
      />
    );
  } else {
    activeList = (
      <ul className="divide-y">
        {active.map((goal, index) => {
          const tone = GOAL_TONES[index % GOAL_TONES.length];
          const done = doneDays.get(goal.id)?.size ?? 0;
          const target = goal.target_days ?? 0;
          const percent = target ? Math.min((done / target) * 100, 100) : 0;
          const dates = datesLine(goal);
          return (
            <li key={goal.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
              <div className="flex items-start gap-3">
                {target ? (
                  <ProgressRing percent={percent} arcClassName={tone.arc} label={fill(t("goals.percent"), { percent: Math.round(percent) })} />
                ) : (
                  <span className={cn("flex h-14 w-14 shrink-0 items-center justify-center rounded-full", tone.chip)}>
                    <Target className="h-6 w-6" aria-hidden />
                  </span>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="break-words font-medium">{goal.title}</h3>
                  {goal.description && <p className="break-words text-sm text-muted-foreground">{goal.description}</p>}
                  <p className="text-xs text-muted-foreground">
                    {target ? fill(t("goals.daysDone"), { done, total: target }) : t("goals.noTarget")}
                    {dates && ` · ${dates}`}
                  </p>
                </div>
                {goalActions(goal)}
              </div>

              {target > 0 && goal.start_date && (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">{t("goals.trackDays")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: Math.min(target, MAX_DAYS) }, (_, i) => {
                      const n = i + 1;
                      const date = dayDate(goal.start_date!, n);
                      const isDone = doneDays.get(goal.id)?.has(format(date, "yyyy-MM-dd")) ?? false;
                      const future = date > new Date();
                      return (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={isDone}
                          aria-label={fill(t("goals.dayAria"), { n, date: dayFormat.format(date) })}
                          disabled={future}
                          onClick={() => toggleDay(goal, n)}
                          className={cn(
                            "flex h-9 w-9 items-center justify-center rounded-md border text-xs font-medium tabular-nums transition-colors",
                            "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                            isDone ? "border-success bg-success text-success-foreground" : "hover:bg-muted",
                            future && "cursor-not-allowed opacity-40",
                          )}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </div>
                  {target > MAX_DAYS && <p className="text-xs text-muted-foreground">{t("goals.first30")}</p>}
                </div>
              )}

              <Button variant="outline" size="sm" className="min-h-9 border-success/40 text-success hover:bg-success/10 hover:text-success" onClick={() => setDone(goal, true)}>
                <Check className="mr-1.5 h-4 w-4" aria-hidden />
                {t("goals.finish")}
              </Button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader title={t("goals.title")} subtitle={t("hint.goals")} />

      <AISuggestDialog open={aiSuggestOpen} onClose={() => setAiSuggestOpen(false)} onGoalCreated={refresh} />

      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-start gap-4 px-4 pb-6 pt-4 sm:gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Section
          title={t("goals.activeTitle")}
          description={t("goals.activeHint")}
        >
          {activeList}
        </Section>

        {/* The right column stacks on its own, so Completed sits right under the form. */}
        <div className="grid grid-cols-1 gap-4 sm:gap-6">
          <div ref={formRef} className="scroll-mt-4">
            <Section title={editingId ? t("goals.editGoal") : t("goals.addTitle")} description={editingId ? t("goals.editHint") : t("goals.addHint")}>
              {formOpen ? (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="goal-title">{t("goals.goalTitle")}</Label>
                    <Input
                      id="goal-title"
                      ref={titleRef}
                      placeholder={t("goals.goalTitlePlaceholder")}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      required
                      disabled={saving}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="goal-description">{t("goals.description")}</Label>
                    <Textarea
                      id="goal-description"
                      placeholder={t("goals.descriptionPlaceholder")}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={3}
                      disabled={saving}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t("goals.timeframe")}</Label>
                    <DateRangePicker dateRange={dateRange} onDateRangeChange={setDateRange} />
                  </div>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => {
                        resetForm();
                        setFormOpen(false);
                      }}
                      disabled={saving}
                    >
                      {t("common.cancel")}
                    </Button>
                    <Button type="submit" className="min-h-11" disabled={saving || !title.trim()}>
                      {saving ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                          {editingId ? t("goals.updating") : t("goals.creating")}
                        </>
                      ) : editingId ? (
                        t("goals.saveChanges")
                      ) : (
                        t("goals.saveGoal")
                      )}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button className="min-h-11" onClick={openForm}>
                    <Plus className="mr-2 h-4 w-4" aria-hidden />
                    {t("goals.showForm")}
                  </Button>
                  <Button variant="outline" className="min-h-11" onClick={() => setAiSuggestOpen(true)}>
                    <Sparkles className="mr-2 h-4 w-4 text-brand" aria-hidden />
                    {t("goals.aiSuggestLong")}
                  </Button>
                </div>
              )}
            </Section>
          </div>

          {completed.length > 0 && (
            <div>
              <Section title={t("goals.completed")} description={t("goals.completedHint")}>
                <div className="space-y-3">
                  {showCompleted && (
                    <ul id="completed-goals" className="divide-y">
                      {completed.map((goal) => (
                        <li key={goal.id} className="flex items-start gap-3 py-3 first:pt-0">
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground">
                            <Check className="h-4 w-4" aria-hidden />
                          </span>
                          <div className="min-w-0 flex-1">
                            <h3 className="break-words text-sm font-medium">{goal.title}</h3>
                            {/* The done toast closes after a few seconds; sharing stays here (#185). */}
                            <div className="flex flex-wrap gap-x-4">
                              <Button variant="link" size="sm" className="h-auto px-0 py-1.5 text-xs" onClick={() => setDone(goal, false)}>
                                <RotateCcw className="mr-1 h-3 w-3" aria-hidden />
                                {t("goals.reopen")}
                              </Button>
                              <Button variant="link" size="sm" className="h-auto px-0 py-1.5 text-xs" onClick={() => setSharing(goal.title)}>
                                <Share2 className="mr-1 h-3 w-3" aria-hidden />
                                {t("goals.shareToCommunity")}
                              </Button>
                            </div>
                          </div>
                          {goalActions(goal)}
                        </li>
                      ))}
                    </ul>
                  )}
                  <Button
                    variant="outline"
                    className="min-h-11 w-full"
                    aria-expanded={showCompleted}
                    aria-controls="completed-goals"
                    onClick={() => setShowCompleted(!showCompleted)}
                  >
                    {showCompleted ? t("goals.hideCompleted") : fill(t("goals.showCompleted"), { count: completed.length })}
                    <ChevronDown className={cn("ml-1 h-4 w-4 transition-transform", showCompleted && "rotate-180")} aria-hidden />
                  </Button>
                </div>
              </Section>
            </div>
          )}
        </div>
      </div>
      <ShareMilestoneDialog
        open={sharing !== null}
        onClose={() => setSharing(null)}
        goal={sharing ?? undefined}
        defaultAnonymous={shareAnonymously}
      />
    </div>
  );
};

export default Goals;
