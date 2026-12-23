// Settings → AI model (AI_PLAN.md §6a): the shared models, or the user's own
// OpenAI-compatible endpoint, set up in three steps (where it runs → which models
// → test and switch). Ported from Synapsed's AiModelsCard, per user. Every
// line is translated (#165); the test's error details stay as the server sends them.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, KeyRound, Loader2, ShieldCheck, XCircle } from "lucide-react";
import { Section } from "@/components/blocks/Section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { relativeTime } from "@guru/shared/logic/relativeTime";
import { useToast } from "@/hooks/use-toast";
import { aiModelKey, useAiModel } from "@/hooks/useAiModel";
import {
  saveOwnAiModel,
  switchToSharedModels,
  testAiModel,
  type AiModelSettings,
  type OwnModelCheck,
  type OwnModelIn,
  type OwnModelTest,
} from "@guru/shared/api/aiService";

interface Preset {
  id: string;
  name: string;
  baseUrl: string;
  chat?: string;
  transcribe?: string;
  models?: string;
  note?: TranslationKey;
}

// Base URLs of each provider's OpenAI-compatible API. Model examples only where
// the app's own config uses them (backend/app/core/config.py).
const PRESETS: Preset[] = [
  {
    id: "groq",
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    chat: "openai/gpt-oss-120b",
    transcribe: "whisper-large-v3-turbo",
    models: "https://console.groq.com/docs/models",
  },
  {
    id: "gemini",
    name: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    chat: "gemini-3.5-flash-lite",
    models: "https://ai.google.dev/gemini-api/docs/models",
    note: "aiModel.geminiNote",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    models: "https://openrouter.ai/models",
  },
  {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    models: "https://platform.openai.com/docs/models",
  },
  { id: "other", name: "Other", baseUrl: "" },
];

type Form = { preset: string; base_url: string; api_key: string; chat_model: string; transcribe_model: string };

const EMPTY: Form = { preset: "", base_url: "", api_key: "", chat_model: "", transcribe_model: "" };

/** As the server stores it: no trailing slash, no pasted endpoint path. */
const normalizeUrl = (url: string) =>
  url
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(chat\/completions|audio\/transcriptions)$/, "");

const presetFor = (url: string) => PRESETS.find((p) => p.baseUrl && p.baseUrl === normalizeUrl(url));

const fromSettings = (s: AiModelSettings): Form => ({
  preset: presetFor(s.base_url ?? "")?.id ?? "other",
  base_url: s.base_url ?? "",
  api_key: "",
  chat_model: s.chat_model ?? "",
  transcribe_model: s.transcribe_model ?? "",
});

const toBody = (f: Form): OwnModelIn => ({
  base_url: normalizeUrl(f.base_url),
  api_key: f.api_key.trim() || undefined,
  chat_model: f.chat_model.trim(),
  transcribe_model: f.transcribe_model.trim() || undefined,
});

const message = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback;

const STEPS: { title: TranslationKey; instruction: TranslationKey }[] = [
  { title: "aiModel.step1", instruction: "aiModel.step1Do" },
  { title: "aiModel.step2", instruction: "aiModel.step2Do" },
  { title: "aiModel.step3", instruction: "aiModel.step3Do" },
];

// The server's check keys (own_model_setup.py); an unknown one shows the server's label.
const CHECKS: Record<string, TranslationKey> = {
  address: "aiModel.check.address",
  chat: "aiModel.check.chat",
  json: "aiModel.check.json",
  tools: "aiModel.check.tools",
  transcription: "aiModel.check.transcription",
};

function Results({ test }: { test: OwnModelTest }) {
  const { t } = useLanguage();
  const passed = test.checks.filter((c) => c.ok).length;
  return (
    <div className="space-y-2" aria-label={t("aiModel.results")}>
      <p className={`text-sm font-medium ${test.passed ? "text-success" : "text-destructive"}`}>
        {fill(t("aiModel.passedCount"), { passed, total: test.checks.length })}{" "}
        {test.passed ? t("aiModel.ready") : t("aiModel.fix")}
      </p>
      <ul className="space-y-2">
        {test.checks.map((c: OwnModelCheck) => (
          <li key={c.key} className="flex items-start gap-2 text-sm">
            {c.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label={t("aiModel.passed")} />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-label={t("aiModel.failed")} />
            )}
            <span>
              <span className="text-foreground">{CHECKS[c.key] ? t(CHECKS[c.key]) : c.label}</span>
              {c.detail && <span className="block text-xs text-muted-foreground wrap-break-word">{c.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-foreground/80">
        {label}
      </Label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/** The three steps. Opened from the status block; closed after a switch. */
function Setup({ settings, onClose }: { settings: AiModelSettings; onClose: () => void }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const own = settings.mode === "own";
  const [form, setForm] = useState<Form>(() => (own ? fromSettings(settings) : EMPTY));
  const [step, setStep] = useState(1);
  const [result, setResult] = useState<{ for: string; test: OwnModelTest } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const preset = PRESETS.find((p) => p.id === form.preset);
  const url = normalizeUrl(form.base_url);
  const keepsKey = own && url === settings.base_url; // the server reuses a key only for its own address
  const urlOk = /^https:\/\/[^\s/]+/i.test(url);
  const stepOneDone = urlOk && (!!form.api_key.trim() || keepsKey);
  const stepTwoDone = !!form.chat_model.trim();
  const signature = JSON.stringify(toBody(form));
  const test = result?.for === signature ? result.test : null; // a result counts only for what was tested
  const busy = testing || saving;

  const pickPreset = (p: Preset) => {
    setForm((f) => ({
      ...f,
      preset: p.id,
      base_url: p.baseUrl || (presetFor(f.base_url) ? "" : f.base_url),
    }));
  };

  const runTest = async () => {
    setError(null);
    setTesting(true);
    try {
      setResult({ for: signature, test: await testAiModel(toBody(form)) });
    } catch (e) {
      setError(message(e, t("aiModel.testFailed")));
    } finally {
      setTesting(false);
    }
  };

  const doSwitch = async () => {
    setError(null);
    setSaving(true);
    try {
      const saved = await saveOwnAiModel(toBody(form));
      queryClient.setQueryData(aiModelKey(user?.id), saved);
      toast({ title: t("aiModel.switchedTitle"), description: t("aiModel.switchedDesc") });
      onClose();
    } catch (e) {
      setError(message(e, t("aiModel.switchFailed")));
    } finally {
      setSaving(false);
    }
  };

  const { title, instruction } = STEPS[step - 1];
  const stepText = fill(t("blocks.stepOf"), { current: step, total: 3 });

  return (
    <section
      aria-labelledby="own-model-setup"
      className="space-y-4 rounded-lg border border-border/60 bg-background/40 p-4"
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 id="own-model-setup" className="text-sm font-semibold">
            {own ? t("aiModel.setupChange") : t("aiModel.setupUse")}
          </h3>
          <span className="text-xs text-muted-foreground whitespace-nowrap">{stepText}</span>
        </div>
        <Progress value={(step / 3) * 100} className="h-1.5" aria-label={stepText} />
      </div>

      <div className="space-y-1">
        <p className="text-sm font-medium">{t(title)}</p>
        <p className="text-sm text-muted-foreground">{t(instruction)}</p>
      </div>

      {step === 1 && (
        <div className="space-y-4">
          <div role="group" aria-label={t("aiModel.provider")} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {PRESETS.map((p) => (
              <Button
                key={p.id}
                type="button"
                size="sm"
                variant={form.preset === p.id ? "default" : "outline"}
                aria-pressed={form.preset === p.id}
                onClick={() => pickPreset(p)}
              >
                {p.id === "other" ? t("aiModel.other") : p.name}
              </Button>
            ))}
          </div>
          {preset?.note && (
            <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground/80">
              {t(preset.note)}
            </p>
          )}
          <Field
            id="own-model-url"
            label={t("aiModel.address")}
            hint={form.base_url && !urlOk ? t("aiModel.urlHttps") : t("aiModel.urlHint")}
          >
            <Input
              id="own-model-url"
              value={form.base_url}
              onChange={(e) => set("base_url", e.target.value)}
              placeholder="https://llm.example.com/v1"
              inputMode="url"
              autoComplete="off"
              aria-describedby="own-model-url-hint"
            />
          </Field>
          <Field
            id="own-model-key"
            label={t("aiModel.apiKey")}
            hint={keepsKey ? t("aiModel.keyKeep") : t("aiModel.keyStored")}
          >
            <div className="relative">
              <KeyRound
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                id="own-model-key"
                type="password"
                className="pl-9"
                value={form.api_key}
                onChange={(e) => set("api_key", e.target.value)}
                placeholder={keepsKey && settings.key_hint ? `•••• ${settings.key_hint}` : t("aiModel.keyPlaceholder")}
                autoComplete="new-password"
                aria-describedby="own-model-key-hint"
              />
            </div>
          </Field>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <Field
            id="own-model-chat"
            label={t("aiModel.chatModel")}
            hint={
              preset?.models ? (
                <a
                  href={preset.models}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
                >
                  {fill(t("aiModel.modelIds"), { provider: preset.name })} <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              ) : (
                t("aiModel.modelIdHint")
              )
            }
          >
            <Input
              id="own-model-chat"
              value={form.chat_model}
              onChange={(e) => set("chat_model", e.target.value)}
              placeholder={preset?.chat ?? t("aiModel.modelIdPlaceholder")}
              autoComplete="off"
              aria-describedby="own-model-chat-hint"
            />
          </Field>
          <Field
            id="own-model-transcribe"
            label={t("aiModel.transcribe")}
            hint={t("aiModel.transcribeHint")}
          >
            <Input
              id="own-model-transcribe"
              value={form.transcribe_model}
              onChange={(e) => set("transcribe_model", e.target.value)}
              placeholder={preset?.transcribe ?? t("aiModel.transcribePlaceholder")}
              autoComplete="off"
              aria-describedby="own-model-transcribe-hint"
            />
          </Field>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t("aiModel.address")}</dt>
            <dd className="break-all">{url}</dd>
            <dt className="text-muted-foreground">{t("aiModel.chatModel")}</dt>
            <dd className="break-all">{form.chat_model.trim()}</dd>
            <dt className="text-muted-foreground">{t("aiModel.voiceNotes")}</dt>
            <dd className="break-all">{form.transcribe_model.trim() || t("aiModel.off")}</dd>
          </dl>
          {testing && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("aiModel.testing")}
            </p>
          )}
          {saving && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("aiModel.switching")}
            </p>
          )}
          {test && !busy && <Results test={test} />}
        </div>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => (step === 1 ? onClose() : (setError(null), setStep(step - 1)))}
        >
          {step === 1 ? t("common.cancel") : t("common.back")}
        </Button>
        <div className="flex flex-col gap-2 sm:flex-row">
          {step === 1 && (
            <Button type="button" disabled={!stepOneDone} onClick={() => setStep(2)}>
              {t("aiModel.next1")}
            </Button>
          )}
          {step === 2 && (
            <Button type="button" disabled={!stepTwoDone} onClick={() => setStep(3)}>
              {t("aiModel.next2")}
            </Button>
          )}
          {step === 3 && (
            <>
              <Button type="button" variant={test?.passed ? "outline" : "default"} disabled={busy} onClick={runTest}>
                {test ? t("aiModel.testAgain") : t("aiModel.testConnection")}
              </Button>
              <Button type="button" disabled={!test?.passed || busy} onClick={doSwitch}>
                {t("aiModel.switch")}
              </Button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** Which models answer today, and the way to change it. */
function Status({ settings, onSetup }: { settings: AiModelSettings; onSetup: () => void }) {
  const { t, language } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const own = settings.mode === "own";

  const goShared = async () => {
    setLeaving(true);
    try {
      queryClient.setQueryData(aiModelKey(user?.id), await switchToSharedModels());
      setConfirming(false);
      toast({ title: t("aiModel.backTitle"), description: t("aiModel.backDesc") });
    } catch (e) {
      toast({ title: t("aiModel.changeFailed"), description: message(e, t("aiModel.tryAgain")), variant: "destructive" });
    } finally {
      setLeaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={own ? "default" : "secondary"}>{own ? t("aiModel.badgeOwn") : t("aiModel.badgeShared")}</Badge>
        {own && settings.checked_at && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-success" aria-hidden />
            {fill(t("aiModel.testPassed"), { when: relativeTime(settings.checked_at, dateLocales[language]) })}
          </span>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {own ? t("aiModel.ownText") : t("aiModel.sharedText")}
      </p>
      {own && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t("aiModel.address")}</dt>
          <dd className="break-all">{settings.base_url}</dd>
          <dt className="text-muted-foreground">{t("aiModel.chatModel")}</dt>
          <dd className="break-all">{settings.chat_model}</dd>
          <dt className="text-muted-foreground">{t("aiModel.key")}</dt>
          <dd>{settings.key_hint ? `•••• ${settings.key_hint}` : t("aiModel.keySaved")}</dd>
          <dt className="text-muted-foreground">{t("aiModel.voiceNotes")}</dt>
          <dd className="break-all">
            {settings.transcribe_model
              ? fill(t("aiModel.transcribedBy"), { model: settings.transcribe_model })
              : t("aiModel.off")}
          </dd>
        </dl>
      )}
      {own && !settings.available && (
        // The server lost AI_KEYS_SECRET after this was saved: the AI can't run
        // until the user goes back, so the way back stays.
        <Alert variant="destructive">
          <AlertDescription>{t("aiModel.turnedOff")}</AlertDescription>
        </Alert>
      )}
      {!own && !settings.available ? (
        <p className="text-sm text-muted-foreground">{t("aiModel.notSetUp")}</p>
      ) : confirming ? (
        <div className="space-y-2 rounded-lg border border-border/60 p-3">
          <p className="text-sm">{t("aiModel.confirmBack")}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" variant="secondary" disabled={leaving} onClick={goShared}>
              {leaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              {t("aiModel.yesShared")}
            </Button>
            <Button type="button" variant="ghost" disabled={leaving} onClick={() => setConfirming(false)}>
              {t("aiModel.keepMine")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          {settings.available && (
            <Button type="button" variant={own ? "outline" : "default"} onClick={onSetup}>
              {own ? t("aiModel.changeMine") : t("aiModel.useOwn")}
            </Button>
          )}
          {own && (
            <Button type="button" variant="ghost" onClick={() => setConfirming(true)}>
              {t("aiModel.goBack")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function AiModelCard() {
  const { t } = useLanguage();
  const model = useAiModel();
  const [settingUp, setSettingUp] = useState(false);

  return (
    // Other pages link to /settings#ai-model (the Google Health consent, #106,
    // and the coach's model chip); Settings opens this section and scrolls here.
    <Section
      id="ai-model"
      title={t("aiModel.title")}
      description={t("aiModel.desc")}
    >
      <div className="space-y-4">
        {model.isLoading ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("common.loading")}
          </p>
        ) : model.isError || !model.data ? (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center gap-2">
              {message(model.error, t("aiModel.loadError"))}
              <Button type="button" size="sm" variant="outline" onClick={() => model.refetch()}>
                {t("blocks.retry")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {!settingUp && <Status settings={model.data} onSetup={() => setSettingUp(true)} />}
            {settingUp && (
              <Setup
                key={`${model.data.mode}-${model.data.base_url ?? ""}`}
                settings={model.data}
                onClose={() => setSettingUp(false)}
              />
            )}
          </>
        )}
      </div>
    </Section>
  );
}
