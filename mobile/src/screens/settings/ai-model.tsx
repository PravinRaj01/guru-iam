// Settings → AI model (AI_PLAN.md §6a, as the web's AiModelCard): the shared
// models, or the member's own OpenAI-compatible endpoint, set up in three
// steps (where it runs → which models → test and switch). The key goes to the
// server once and never comes back; the test's details stay as the server sends them.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  getAiModel,
  saveOwnAiModel,
  switchToSharedModels,
  testAiModel,
  type AiModelSettings,
  type OwnModelIn,
  type OwnModelTest,
} from "@guru/shared/api/aiService";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { relativeTime } from "@guru/shared/logic/relativeTime";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { ErrorState, LoadingState } from "@/components/states";
import { Stepper } from "@/components/stepper";
import { TextField } from "@/components/text-field";
import { dialog } from "@/components/dialog";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { AI_MODEL_KEY } from "@/screens/coach/use-coach";
import { radius, spacing } from "@/theme";

interface Preset {
  id: string;
  name: string;
  baseUrl: string;
  chat?: string;
  transcribe?: string;
  models?: string;
  note?: TranslationKey;
}

// The web's presets: each provider's OpenAI-compatible base URL.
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
export const normalizeUrl = (url: string) =>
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
  const { colors } = useTheme();
  const passed = test.checks.filter((c) => c.ok).length;
  return (
    <View style={styles.gap} accessibilityLabel={t("aiModel.results")}>
      <AppText weight="600" style={{ color: test.passed ? colors.success : colors.destructive }}>
        {`${fill(t("aiModel.passedCount"), { passed, total: test.checks.length })} ${test.passed ? t("aiModel.ready") : t("aiModel.fix")}`}
      </AppText>
      {test.checks.map((c) => (
        <View key={c.key} style={styles.check}>
          <SymbolView
            name={
              c.ok
                ? { ios: "checkmark.circle.fill", android: "check_circle", web: "check_circle" }
                : { ios: "xmark.circle.fill", android: "cancel", web: "cancel" }
            }
            size={18}
            tintColor={c.ok ? colors.success : colors.destructive}
            accessibilityLabel={c.ok ? t("aiModel.passed") : t("aiModel.failed")}
          />
          <View style={styles.flex}>
            <AppText>{CHECKS[c.key] ? t(CHECKS[c.key]) : c.label}</AppText>
            {c.detail ? (
              <AppText variant="caption" tone="muted">
                {c.detail}
              </AppText>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** What the setup will use, as a short list of label and value. */
function Summary({ rows }: { rows: [string, string][] }) {
  return (
    <View style={styles.gap}>
      {rows.map(([label, value]) => (
        <View key={label}>
          <AppText variant="caption" tone="muted">
            {label}
          </AppText>
          <AppText selectable>{value}</AppText>
        </View>
      ))}
    </View>
  );
}

/** The three steps. Opened from the status; closed after a switch. */
function Setup({ settings, onClose }: { settings: AiModelSettings; onClose: () => void }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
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

  const pickPreset = (p: Preset) =>
    setForm((f) => ({ ...f, preset: p.id, base_url: p.baseUrl || (presetFor(f.base_url) ? "" : f.base_url) }));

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
      queryClient.setQueryData(AI_MODEL_KEY, await saveOwnAiModel(toBody(form)));
      dialog.alert(t("aiModel.switchedTitle"), t("aiModel.switchedDesc"), undefined, { tone: "success" });
      onClose();
    } catch (e) {
      setError(message(e, t("aiModel.switchFailed")));
    } finally {
      setSaving(false);
    }
  };

  const { title, instruction } = STEPS[step - 1];

  return (
    <View style={styles.setup}>
      <AppText weight="600" accessibilityRole="header">
        {own ? t("aiModel.setupChange") : t("aiModel.setupUse")}
      </AppText>
      <Stepper current={step} total={3} label={t(title)} />
      <AppText tone="muted">{t(instruction)}</AppText>

      {step === 1 ? (
        <>
          <View accessibilityLabel={t("aiModel.provider")} style={styles.presets}>
            {PRESETS.map((p) => (
              <Button
                key={p.id}
                variant={form.preset === p.id ? "primary" : "outline"}
                label={p.id === "other" ? t("aiModel.other") : p.name}
                onPress={() => pickPreset(p)}
                style={styles.preset}
              />
            ))}
          </View>
          {preset?.note ? (
            <View style={[styles.warn, { borderColor: `${colors.warning}66`, backgroundColor: `${colors.warning}1a` }]}>
              <AppText variant="caption">{t(preset.note)}</AppText>
            </View>
          ) : null}
          <TextField
            label={t("aiModel.address")}
            hint={form.base_url && !urlOk ? t("aiModel.urlHttps") : t("aiModel.urlHint")}
            value={form.base_url}
            onChangeText={(v) => set("base_url", v)}
            placeholder="https://llm.example.com/v1"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TextField
            label={t("aiModel.apiKey")}
            hint={keepsKey ? t("aiModel.keyKeep") : t("aiModel.keyStored")}
            value={form.api_key}
            onChangeText={(v) => set("api_key", v)}
            placeholder={keepsKey && settings.key_hint ? `•••• ${settings.key_hint}` : t("aiModel.keyPlaceholder")}
            password
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
          />
        </>
      ) : null}

      {step === 2 ? (
        <>
          <TextField
            label={t("aiModel.chatModel")}
            hint={preset?.models ? undefined : t("aiModel.modelIdHint")}
            value={form.chat_model}
            onChangeText={(v) => set("chat_model", v)}
            placeholder={preset?.chat ?? t("aiModel.modelIdPlaceholder")}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {preset?.models ? (
            <Button
              variant="ghost"
              label={fill(t("aiModel.modelIds"), { provider: preset.name })}
              onPress={() => void WebBrowser.openBrowserAsync(preset.models ?? "")}
              style={styles.start}
            />
          ) : null}
          <TextField
            label={t("aiModel.transcribe")}
            hint={t("aiModel.transcribeHint")}
            value={form.transcribe_model}
            onChangeText={(v) => set("transcribe_model", v)}
            placeholder={preset?.transcribe ?? t("aiModel.transcribePlaceholder")}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Summary
            rows={[
              [t("aiModel.address"), url],
              [t("aiModel.chatModel"), form.chat_model.trim()],
              [t("aiModel.voiceNotes"), form.transcribe_model.trim() || t("aiModel.off")],
            ]}
          />
          {testing ? <AppText tone="muted">{t("aiModel.testing")}</AppText> : null}
          {saving ? <AppText tone="muted">{t("aiModel.switching")}</AppText> : null}
          {test && !busy ? <Results test={test} /> : null}
        </>
      ) : null}

      {error ? <FormAlert text={error} /> : null}

      <View style={styles.gap}>
        {step === 1 ? <Button label={t("aiModel.next1")} disabled={!stepOneDone} onPress={() => setStep(2)} /> : null}
        {step === 2 ? <Button label={t("aiModel.next2")} disabled={!stepTwoDone} onPress={() => setStep(3)} /> : null}
        {step === 3 ? (
          <>
            <Button
              variant={test?.passed ? "outline" : "primary"}
              label={test ? t("aiModel.testAgain") : t("aiModel.testConnection")}
              loading={testing}
              disabled={saving}
              onPress={() => void runTest()}
            />
            <Button
              label={t("aiModel.switch")}
              loading={saving}
              disabled={!test?.passed || testing}
              onPress={() => void doSwitch()}
            />
          </>
        ) : null}
        <Button
          variant="ghost"
          label={step === 1 ? t("common.cancel") : t("common.back")}
          disabled={busy}
          onPress={() => {
            setError(null);
            if (step === 1) onClose();
            else setStep(step - 1);
          }}
        />
      </View>
    </View>
  );
}

/** Which models answer today, and the way to change it. */
function Status({ settings, onSetup }: { settings: AiModelSettings; onSetup: () => void }) {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [leaving, setLeaving] = useState(false);
  const own = settings.mode === "own";

  const goShared = () =>
    dialog.alert(t("aiModel.goBack"), t("aiModel.confirmBack"), [
      { text: t("aiModel.keepMine"), style: "cancel" },
      {
        text: t("aiModel.yesShared"),
        onPress: async () => {
          setLeaving(true);
          try {
            queryClient.setQueryData(AI_MODEL_KEY, await switchToSharedModels());
            dialog.alert(t("aiModel.backTitle"), t("aiModel.backDesc"), undefined, { tone: "success" });
          } catch (e) {
            dialog.alert(t("aiModel.changeFailed"), message(e, t("aiModel.tryAgain")), undefined, { tone: "error" });
          } finally {
            setLeaving(false);
          }
        },
      },
    ]);

  return (
    <View style={styles.gap}>
      <View style={styles.badges}>
        <View
          style={[
            styles.badge,
            own ? { backgroundColor: colors.primary } : { backgroundColor: colors.muted, borderColor: colors.border },
          ]}
        >
          <AppText
            variant="caption"
            weight="600"
            style={{ color: own ? colors["primary-foreground"] : colors.foreground }}
          >
            {own ? t("aiModel.badgeOwn") : t("aiModel.badgeShared")}
          </AppText>
        </View>
        {own && settings.checked_at ? (
          <AppText variant="caption" tone="muted">
            {fill(t("aiModel.testPassed"), { when: relativeTime(settings.checked_at, dateLocales[language]) })}
          </AppText>
        ) : null}
      </View>
      <AppText tone="muted">{own ? t("aiModel.ownText") : t("aiModel.sharedText")}</AppText>
      {own ? (
        <Summary
          rows={[
            [t("aiModel.address"), settings.base_url ?? ""],
            [t("aiModel.chatModel"), settings.chat_model ?? ""],
            [t("aiModel.key"), settings.key_hint ? `•••• ${settings.key_hint}` : t("aiModel.keySaved")],
            [
              t("aiModel.voiceNotes"),
              settings.transcribe_model
                ? fill(t("aiModel.transcribedBy"), { model: settings.transcribe_model })
                : t("aiModel.off"),
            ],
          ]}
        />
      ) : null}
      {/* The server lost its key secret after this was saved: the way back stays. */}
      {own && !settings.available ? <FormAlert text={t("aiModel.turnedOff")} /> : null}
      {!own && !settings.available ? <AppText tone="muted">{t("aiModel.notSetUp")}</AppText> : null}
      {settings.available ? (
        <Button
          variant={own ? "outline" : "primary"}
          label={own ? t("aiModel.changeMine") : t("aiModel.useOwn")}
          onPress={onSetup}
        />
      ) : null}
      {own ? <Button variant="ghost" label={t("aiModel.goBack")} loading={leaving} onPress={goShared} /> : null}
    </View>
  );
}

export function AiModel() {
  const { t } = useLanguage();
  const model = useQuery({ queryKey: AI_MODEL_KEY, queryFn: getAiModel, staleTime: 5 * 60_000 });
  const [settingUp, setSettingUp] = useState(false);

  let body;
  if (model.isPending) body = <LoadingState compact />;
  else if (model.isError || !model.data)
    body = <ErrorState onRetry={() => void model.refetch()} retrying={model.isFetching} />;
  else if (settingUp)
    body = (
      <Setup
        key={`${model.data.mode}-${model.data.base_url ?? ""}`}
        settings={model.data}
        onClose={() => setSettingUp(false)}
      />
    );
  else body = <Status settings={model.data} onSetup={() => setSettingUp(true)} />;

  return (
    <Card title={t("aiModel.title")} hint={t("aiModel.desc")}>
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: spacing.sm },
  start: { alignSelf: "flex-start" },
  setup: { gap: spacing.md },
  presets: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  preset: { flexGrow: 1, minWidth: "30%" },
  warn: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm },
  check: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  badges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  badge: {
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
  },
});
