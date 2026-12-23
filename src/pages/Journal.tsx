// The journal in three regions (#127): Write (the editor, inline), Entries
// (search, sentiment, edit and delete) and Insights (tone of analysed
// entries, collapsed until asked).
import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ChevronDown, Loader2, Pencil, Search, Sparkles, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/blocks/EmptyState";
import { ErrorState } from "@/components/blocks/ErrorState";
import { ListSkeleton } from "@/components/blocks/PageLoading";
import { ProgressBar } from "@/components/blocks/ProgressBar";
import { Section } from "@/components/blocks/Section";
import SentimentBadge from "@/components/journal/SentimentBadge";
import TriggerDetector from "@/components/journal/TriggerDetector";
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
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { dateLocales, fill } from "@guru/shared/i18n";
import { dayKey } from "@guru/shared/logic/dates";
import { errorMessage } from "@guru/shared/logic/errors";
import { moodFor } from "@guru/shared/logic/mood";
import { EARNINGS_KEYS } from "@/lib/refreshAfterSave";
import { TONE_KEYS, TONES, toneOf, type Tone } from "@guru/shared/logic/sentiment";
import { cn } from "@/lib/utils";
import { analyzeJournalSentiment } from "@guru/shared/api/aiService";
import { getMyProfile } from "@guru/shared/api/profileService";
import { listCheckIns } from "@guru/shared/api/recoveryService";
import {
  createJournalEntry,
  deleteJournalEntry,
  listJournalEntries,
  updateJournalEntry,
  type JournalEntry,
} from "@guru/shared/api/journalService";

/** Entries shown at a time; "Show older entries" adds this many more. */
const PAGE = 6;
/** Longer entries are cut to a few lines until "Read all". */
const LONG = 280;

const TONE_FILL: Record<Tone, string> = {
  positive: "bg-success",
  neutral: "bg-muted-foreground",
  negative: "bg-destructive",
};

function Insights({ entries }: { entries: JournalEntry[] }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const analysed = entries.filter((e) => e.sentiment?.label);
  const counts = TONES.map((tone) => ({
    tone,
    count: analysed.filter((e) => toneOf(String(e.sentiment?.label)) === tone).length,
  }));
  const summary = fill(t("journal.analysedCount"), { count: analysed.length, total: entries.length });

  return (
    <Section title={t("journal.insightsTitle")} description={t("journal.insightsHint")}>
      <div id="journal-insights" className="space-y-3">
        <p className="text-sm text-muted-foreground">{summary}</p>
        {open &&
          (analysed.length === 0 ? (
            <p className="text-sm">{t("journal.insightsEmpty")}</p>
          ) : (
            <ul className="space-y-3">
              {counts.map(({ tone, count }) => (
                <li key={tone} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span>{t(TONE_KEYS[tone])}</span>
                    <span className="tabular-nums text-muted-foreground">{count}</span>
                  </div>
                  <ProgressBar
                    value={count}
                    max={analysed.length}
                    label={`${t(TONE_KEYS[tone])}: ${count}`}
                    fillClassName={TONE_FILL[tone]}
                  />
                </li>
              ))}
            </ul>
          ))}
        {/* In the body, not beside the title: long labels (Tamil) would squeeze the heading. */}
        <Button variant="outline" className="min-h-11 w-full" aria-expanded={open} aria-controls="journal-insights" onClick={() => setOpen(!open)}>
          {open ? t("journal.hideInsights") : t("journal.showInsights")}
          <ChevronDown className={cn("ml-1 h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
        </Button>
      </div>
    </Section>
  );
}

const Journal = () => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [analysingId, setAnalysingId] = useState<string | null>(null);
  const writeRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);

  const profile = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: getMyProfile,
    enabled: !!user,
  });
  const entriesQuery = useQuery({
    queryKey: ["journal-entries", user?.id],
    queryFn: () => listJournalEntries(),
    enabled: !!user,
    // The AI coach can write entries too: poll while the page is visible
    // (React Query pauses this in background tabs).
    refetchInterval: 15_000,
  });
  const entries = entriesQuery.data ?? [];
  // Each entry shows that day's check-in mood (#13), from the oldest entry on.
  const oldest = entries.at(-1)?.created_at;
  const oldestDay = oldest ? dayKey(new Date(oldest)) : undefined;
  const checkIns = useQuery({
    queryKey: ["check-ins", user?.id, "journal", oldestDay],
    queryFn: () => listCheckIns({ since: new Date(`${oldestDay}T00:00:00`).toISOString(), limit: 1000 }),
    enabled: !!user && !!oldestDay,
  });
  // Newest first, so the first one seen for a day is that day's latest.
  const moodByDay = new Map<string, string>();
  for (const c of checkIns.data ?? []) {
    const key = dayKey(new Date(c.created_at));
    if (!moodByDay.has(key)) moodByDay.set(key, c.mood);
  }
  const query = searchQuery.trim().toLowerCase();
  const filtered = query
    ? entries.filter((e) => e.title?.toLowerCase().includes(query) || e.content.toLowerCase().includes(query))
    : entries;
  const visible = filtered.slice(0, shown);

  const dateFormat = new Intl.DateTimeFormat(dateLocales[language], {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const titleOf = (entry: JournalEntry) => entry.title || t("journal.untitled");

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["journal-entries"] }),
      // Today's activity feed lists entries.
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      // An entry can earn an achievement and XP on the server.
      ...EARNINGS_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    ]);

  const resetEditor = () => {
    setTitle("");
    setContent("");
    setEditingId(null);
  };

  const focusEditor = () => {
    writeRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    contentRef.current?.focus({ preventScroll: true });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim() || saving) return;
    setSaving(true);
    try {
      const changes = { title: title.trim() || null, content: content.trim() };
      if (editingId) {
        await updateJournalEntry(editingId, changes);
        toast({ title: t("journal.toastUpdated") });
      } else {
        await createJournalEntry(changes);
        toast({ title: t("journal.toastSaved") });
      }
      resetEditor();
      await refresh();
    } catch (error) {
      toast({ title: t("journal.saveFailed"), description: errorMessage(error), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (entry: JournalEntry) => {
    setEditingId(entry.id);
    setTitle(entry.title || "");
    setContent(entry.content);
    focusEditor();
  };

  const handleDelete = async (entry: JournalEntry) => {
    try {
      await deleteJournalEntry(entry.id);
      if (editingId === entry.id) resetEditor();
      toast({ title: t("journal.toastDeleted") });
      await refresh();
    } catch (error) {
      toast({ title: t("journal.deleteFailed"), description: errorMessage(error), variant: "destructive" });
    }
  };

  const handleAnalyse = async (entry: JournalEntry) => {
    setAnalysingId(entry.id);
    try {
      // The server reads the entry itself; on failure its message says why.
      const data = await analyzeJournalSentiment(entry.id);
      toast({
        title: fill(t("journal.toastTone"), { tone: t(TONE_KEYS[toneOf(String(data.sentiment.label ?? ""))]) }),
      });
      await queryClient.invalidateQueries({ queryKey: ["journal-entries"] });
    } catch (error) {
      toast({ title: t("journal.analyseFailed"), description: errorMessage(error), variant: "destructive" });
    } finally {
      setAnalysingId(null);
    }
  };

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  let list;
  if (entriesQuery.isPending) {
    list = <ListSkeleton rows={3} />;
  } else if (entriesQuery.isError) {
    list = <ErrorState onRetry={() => entriesQuery.refetch()} retrying={entriesQuery.isFetching} />;
  } else if (entries.length === 0) {
    list = (
      <EmptyState
        icon={BookOpen}
        title={t("journal.noEntries")}
        description={t("journal.emptyHint")}
        action={{ label: t("journal.writeFirst"), onClick: focusEditor }}
      />
    );
  } else {
    list = (
      <div className="space-y-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label={t("journal.search")}
            placeholder={t("journal.search")}
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShown(PAGE);
            }}
            className="pl-9"
          />
        </div>

        {filtered.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{fill(t("journal.noMatches"), { query: searchQuery.trim() })}</p>
        ) : (
          <ul className="divide-y">
            {visible.map((entry) => {
              const long = entry.content.length > LONG;
              const open = expanded.has(entry.id);
              const name = titleOf(entry);
              const mood = moodFor(moodByDay.get(dayKey(new Date(entry.created_at))));
              return (
                <li key={entry.id} className="space-y-2 py-4 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="min-w-0 break-words font-medium">{name}</h3>
                        <SentimentBadge sentiment={entry.sentiment?.label} isAnalyzing={analysingId === entry.id} />
                      </div>
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <time dateTime={entry.created_at}>{dateFormat.format(new Date(entry.created_at))}</time>
                        {mood && (
                          <span className="inline-flex items-center gap-1">
                            <span className={cn("h-2 w-2 rounded-full", mood.dotClass)} aria-hidden />
                            {fill(t("journal.dayMood"), { mood: `${mood.emoji} ${t(mood.labelKey)}` })}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="-my-1 flex shrink-0 gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9"
                        aria-label={fill(t("journal.editAria"), { title: name })}
                        onClick={() => handleEdit(entry)}
                      >
                        <Pencil className="h-4 w-4" aria-hidden />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9"
                            aria-label={fill(t("journal.deleteAria"), { title: name })}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{t("journal.deleteTitle")}</AlertDialogTitle>
                            <AlertDialogDescription>{t("journal.deleteDescription")}</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{t("journal.cancel")}</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleDelete(entry)}
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                              {t("journal.delete")}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>

                  <p className={cn("whitespace-pre-wrap break-words text-sm", long && !open && "line-clamp-4")}>{entry.content}</p>

                  <div className="flex flex-wrap items-center gap-2">
                    {long && (
                      <Button variant="link" size="sm" className="h-auto px-0" aria-expanded={open} onClick={() => toggleExpanded(entry.id)}>
                        {open ? t("journal.showLess") : t("journal.readAll")}
                      </Button>
                    )}
                    {!entry.sentiment?.label && analysingId !== entry.id && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-9"
                        title={t("journal.analyseHint")}
                        onClick={() => handleAnalyse(entry)}
                        disabled={analysingId !== null}
                      >
                        <Sparkles className="mr-1.5 h-4 w-4 text-brand" aria-hidden />
                        {t("journal.analyse")}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {filtered.length > shown && (
          <Button variant="outline" className="min-h-11 w-full" onClick={() => setShown(shown + PAGE)}>
            {t("journal.showOlder")}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader title={t("journal.title")} subtitle={t("hint.journal")} />

      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-start gap-4 px-4 pb-6 pt-4 sm:gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div ref={writeRef} className="scroll-mt-4 lg:col-start-1 lg:row-start-1">
          <Section
            title={editingId ? t("journal.editTitle") : t("journal.writeTitle")}
            description={editingId ? t("journal.editHint") : t("journal.writeHint")}
          >
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="journal-title">{t("journal.titleLabel")}</Label>
                <Input
                  id="journal-title"
                  placeholder={t("journal.titlePlaceholder")}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={saving}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="journal-content">{t("journal.contentLabel")}</Label>
                <Textarea
                  id="journal-content"
                  ref={contentRef}
                  placeholder={t("journal.contentPlaceholder")}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  rows={8}
                  required
                  disabled={saving}
                />
                <p className="text-xs text-muted-foreground">{t("journal.triggerNote")}</p>
              </div>
              {content.length > 50 && <TriggerDetector content={content} addictionType={profile.data?.addiction_type ?? null} />}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                {editingId && (
                  <Button type="button" variant="outline" className="min-h-11" onClick={resetEditor} disabled={saving}>
                    {t("journal.cancelEdit")}
                  </Button>
                )}
                <Button type="submit" className="min-h-11" disabled={saving || !content.trim()}>
                  {saving ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                      {editingId ? t("journal.updating") : t("journal.saving")}
                    </>
                  ) : editingId ? (
                    t("journal.saveChanges")
                  ) : (
                    t("journal.save")
                  )}
                </Button>
              </div>
            </form>
          </Section>
        </div>

        <Section
          title={t("journal.entriesTitle")}
          description={t("journal.entriesHint")}
          className="lg:col-start-2 lg:row-span-2 lg:row-start-1"
        >
          {list}
        </Section>

        {entries.length > 0 && (
          <div className="lg:col-start-1 lg:row-start-2">
            <Insights entries={entries} />
          </div>
        )}
      </div>
    </div>
  );
};

export default Journal;
