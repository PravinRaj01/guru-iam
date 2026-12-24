// The Health page of the Progress tab (#249, MOBILE_PLAN.md §7 "/wearables"):
// Health Connect on this phone, and the Google Health connection the website
// makes. Two regions, each with its state, what to do next and the outcome.
//
// Connecting asks where the readings may go first (#106, as the web does for
// Google), then Health Connect's own sheet, then brings in two weeks.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Linking, StyleSheet, Switch, View } from "react-native";

import { getAiModel } from "@guru/shared/api/aiService";
import { ApiError } from "@guru/shared/api/client";
import {
  connectPhoneHealth,
  disconnectPhoneHealth,
  getHealthConnection,
  syncGoogleHealth,
  type BiometricLog,
  type HealthReading,
  type PhoneHealthLink,
  type PhoneSync,
} from "@guru/shared/api/wearablesService";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { relativeTime } from "@guru/shared/logic/relativeTime";

import { AppText } from "@/components/app-text";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { ErrorState, LoadingState } from "@/components/states";
import { Stepper } from "@/components/stepper";
import { dialog } from "@/components/dialog";
import {
  askForAccess,
  dayKey,
  HEALTH_CONNECT_STORE_URL,
  openHealthConnect,
  READ_TYPES,
  type ReadType,
} from "@/lib/health-connect";
import { openOnWeb } from "@/lib/web";
import { useLanguage } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { AI_MODEL_KEY } from "@/screens/coach/use-coach";
import { radius, spacing } from "@/theme";

import {
  HEALTH_DEVICE_KEY,
  PHONE_HEALTH_KEY,
  syncHealthConnect,
  useHealthDevice,
  usePhoneHealth,
} from "./use-phone-health";

type T = (key: TranslationKey) => string;

export const GOOGLE_HEALTH_KEY = ["health-connection"] as const;

const READING_LABELS: Record<HealthReading, TranslationKey> = {
  heart_rate: "health.reading.heartRate",
  hrv: "health.reading.hrv",
  blood_oxygen: "health.reading.bloodOxygen",
  steps: "wearables.steps",
  sleep_hours: "wearables.sleep",
};

const ALL_TYPES = Object.keys(READ_TYPES) as ReadType[];
const typeLabel = (type: ReadType, t: T) => t(READING_LABELS[READ_TYPES[type]]);

/** "Today: 5,300 steps, 7.5 h sleep." as the web says it, or null without values. */
function todayParts(row: BiometricLog | null | undefined, t: T, locale: string): string | null {
  if (!row) return null;
  const parts: string[] = [];
  if (row.steps != null) parts.push(fill(t("health.sync.steps"), { count: row.steps.toLocaleString(locale) }));
  if (row.sleep_hours != null) parts.push(fill(t("health.sync.sleep"), { hours: row.sleep_hours }));
  if (row.heart_rate != null) parts.push(fill(t("health.sync.heartRate"), { bpm: row.heart_rate }));
  if (row.hrv != null) parts.push(fill(t("health.sync.hrv"), { ms: row.hrv }));
  if (row.blood_oxygen != null) parts.push(fill(t("health.sync.bloodOxygen"), { percent: row.blood_oxygen }));
  return parts.length ? fill(t("health.sync.today"), { parts: parts.join(", ") }) : null;
}

function describePhoneSync(result: PhoneSync, t: T, locale: string): string {
  if (!result.saved.length) return t("mobile.health.syncNothing");
  const today = result.saved.find((row) => row.logged_at && dayKey(new Date(row.logged_at)) === dayKey(new Date()));
  const count = result.saved.length;
  const saved = count === 1 ? t("mobile.health.syncedOne") : fill(t("mobile.health.synced"), { count });
  const parts = todayParts(today, t, locale);
  return parts ? `${saved} ${parts}` : saved;
}

/** The server's words for a refusal; ours for anything else (no signal, Health Connect). */
const problemOf = (error: unknown, fallback: TranslationKey, t: T) =>
  error instanceof ApiError && error.message ? error.message : t(fallback);

const NOT_LINKED: PhoneHealthLink = {
  connected: false,
  connected_at: null,
  last_synced_at: null,
  ai_consent_at: null,
  ai_uses_readings: false,
};

export function Health() {
  return (
    <View style={styles.page}>
      <PhoneHealthCard />
      <GoogleHealthCard />
    </View>
  );
}

function Badge({ label, tone }: { label: string; tone: "success" | "warning" | "muted" }) {
  const { colors } = useTheme();
  const color =
    tone === "success" ? colors.success : tone === "warning" ? colors["warning-strong"] : colors["muted-foreground"];
  return (
    <View style={[styles.badge, { borderColor: color }]}>
      <AppText variant="caption" weight="600" style={{ color }}>
        {label}
      </AppText>
    </View>
  );
}

function Divider() {
  const { colors } = useTheme();
  return <View style={[styles.divider, { backgroundColor: colors.border }]} />;
}

function PhoneHealthCard() {
  const { t, language } = useLanguage();
  const locale = dateLocales[language];
  const queryClient = useQueryClient();
  const device = useHealthDevice();
  const link = usePhoneHealth();
  const model = useQuery({ queryKey: AI_MODEL_KEY, queryFn: getAiModel, staleTime: 5 * 60_000 });
  const ownModel = model.data?.mode === "own";
  const [consent, setConsent] = useState<"connect" | "allow" | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState<"connect" | "sync" | "ai" | "access" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // Back from Health Connect or Google Play: read the phone's state again.
  const refetchDevice = device.refetch;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refetchDevice();
    });
    return () => subscription.remove();
  }, [refetchDevice]);

  const start = (work: typeof busy) => {
    setBusy(work);
    setNote(null);
    setProblem(null);
  };

  const ask = async (): Promise<ReadType[]> => {
    const types = await askForAccess();
    queryClient.setQueryData(HEALTH_DEVICE_KEY, { status: "ready" as const, types });
    return types;
  };

  /** Health Connect's sheet, then the link on the server: what it allows, or null if it didn't connect. */
  const linkPhone = async (aiConsent: boolean): Promise<ReadType[] | null> => {
    try {
      const types = await ask();
      if (!types.length) {
        setProblem(t("mobile.health.noneAllowed"));
        return null;
      }
      queryClient.setQueryData(PHONE_HEALTH_KEY, await connectPhoneHealth("health_connect", aiConsent));
      setConsent(null);
      return types;
    } catch (error) {
      setProblem(problemOf(error, "mobile.health.connectFailed", t));
      return null;
    }
  };

  const connect = async (aiConsent: boolean) => {
    start("connect");
    setStep(2);
    const types = await linkPhone(aiConsent);
    if (types) {
      setStep(3);
      // Connected; a first sync that fails leaves the Sync button to try again.
      try {
        setNote(describePhoneSync(await syncHealthConnect(queryClient, types, null), t, locale));
      } catch (error) {
        setProblem(problemOf(error, "health.toast.syncFailed", t));
      }
    }
    setBusy(null);
    setStep(1);
  };

  const sync = async (types: ReadType[]) => {
    start("sync");
    try {
      const result = await syncHealthConnect(queryClient, types, link.data?.last_synced_at ?? null);
      setNote(describePhoneSync(result, t, locale));
    } catch (error) {
      setProblem(problemOf(error, "health.toast.syncFailed", t));
    } finally {
      setBusy(null);
    }
  };

  const allowAgain = async () => {
    start("access");
    try {
      const types = await ask();
      if (!types.length) setProblem(t("mobile.health.noneAllowed"));
    } catch {
      setProblem(t("mobile.health.connectFailed"));
    } finally {
      setBusy(null);
    }
  };

  const setAi = async (agree: boolean) => {
    start("ai");
    try {
      queryClient.setQueryData(PHONE_HEALTH_KEY, await connectPhoneHealth("health_connect", agree));
      setConsent(null);
      setNote(
        `${t(agree ? "health.toast.aiOn" : "health.toast.aiOff")}. ${t(agree ? "health.toast.aiOnDesc" : "health.toast.aiOffDesc")}`,
      );
    } catch (error) {
      setProblem(problemOf(error, "health.toast.changeFailed", t));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = () =>
    dialog.alert(t("mobile.health.disconnectTitle"), t("mobile.health.disconnectBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("health.disconnect"),
        style: "destructive",
        onPress: () => {
          start(null);
          disconnectPhoneHealth("health_connect").then(
            () => {
              queryClient.setQueryData(PHONE_HEALTH_KEY, NOT_LINKED);
              setNote(`${t("mobile.health.disconnected")}. ${t("health.toast.disconnectedDesc")}`);
            },
            (error: unknown) => setProblem(problemOf(error, "health.toast.disconnectFailed", t)),
          );
        },
      },
    ]);

  const openStore = () =>
    Linking.openURL(HEALTH_CONNECT_STORE_URL).catch(() => setProblem(t("mobile.health.storeFailed")));

  const outcome = (
    <>
      {note ? <AppText accessibilityLiveRegion="polite">{note}</AppText> : null}
      {problem ? <FormAlert text={problem} /> : null}
    </>
  );

  const body = () => {
    if (device.isPending) return <AppText tone="muted">{t("health.checking")}</AppText>;
    const status = device.data?.status ?? "missing";
    if (status === "unsupported") return <AppText tone="muted">{t("health.apple")}</AppText>;
    if (status === "missing" || status === "update") {
      const missing = status === "missing";
      return (
        <>
          <AppText>{t(missing ? "mobile.health.missing" : "mobile.health.update")}</AppText>
          <Button
            label={t(missing ? "mobile.health.getApp" : "mobile.health.updateApp")}
            onPress={() => void openStore()}
          />
          {outcome}
        </>
      );
    }
    if (link.isPending) return <LoadingState compact />;
    if (link.isError && !link.data)
      return <ErrorState onRetry={() => void link.refetch()} retrying={link.isFetching} />;
    const current = link.data ?? NOT_LINKED;
    const types = device.data?.types ?? [];

    if (!current.connected) {
      return (
        <>
          <Stepper current={step} total={3} label={t(`mobile.health.step${step}` as TranslationKey)} />
          <AppText tone="muted">{t(ownModel ? "mobile.health.nextOwn" : "mobile.health.nextShared")}</AppText>
          {consent === "connect" ? (
            <ConsentPanel
              mode="connect"
              busy={busy === "connect"}
              onAgree={() => void connect(true)}
              onCancel={() => setConsent(null)}
            />
          ) : (
            <Button
              label={t("mobile.health.connect")}
              loading={busy === "connect"}
              onPress={() => (ownModel ? void connect(false) : setConsent("connect"))}
            />
          )}
          {outcome}
        </>
      );
    }

    const missing = ALL_TYPES.filter((type) => !types.includes(type));
    const aiState = current.ai_consent_at ? "shared" : current.ai_uses_readings ? "own" : "none";
    return (
      <>
        <Badge label={t("health.badge.connected")} tone="success" />
        {types.length === 0 ? (
          <>
            <AppText>{t("mobile.health.nothingAllowed")}</AppText>
            <Button
              label={t("mobile.health.allowAgain")}
              loading={busy === "access"}
              onPress={() => void allowAgain()}
            />
          </>
        ) : (
          <>
            <AppText>
              <AppText weight="600">{`${t("health.sharing")}: `}</AppText>
              {types.map((type) => typeLabel(type, t)).join(", ")}
            </AppText>
            {missing.length ? (
              <AppText variant="caption" tone="muted">
                {fill(t("mobile.health.notShared"), { readings: missing.map((type) => typeLabel(type, t)).join(", ") })}
              </AppText>
            ) : null}
            <AppText variant="caption" tone="muted">
              {current.last_synced_at
                ? fill(t("health.lastSynced"), { when: relativeTime(current.last_synced_at, locale) })
                : t("mobile.health.neverSynced")}
            </AppText>
            <Button
              label={t(busy === "sync" ? "health.syncing" : "mobile.health.syncNow")}
              loading={busy === "sync"}
              onPress={() => void sync(types)}
            />
          </>
        )}
        {outcome}
        <Divider />
        <AppText weight="600">{t(`health.ai.${aiState}` as TranslationKey)}</AppText>
        <AppText variant="caption" tone="muted">
          {t(`health.ai.${aiState}Desc` as TranslationKey)}
        </AppText>
        {consent === "allow" ? (
          <ConsentPanel
            mode="allow"
            busy={busy === "ai"}
            onAgree={() => void setAi(true)}
            onCancel={() => setConsent(null)}
          />
        ) : aiState === "shared" ? (
          <Button
            variant="outline"
            label={t("health.ai.stop")}
            loading={busy === "ai"}
            onPress={() => void setAi(false)}
          />
        ) : aiState === "none" ? (
          <Button variant="outline" label={t("health.ai.allow")} onPress={() => setConsent("allow")} />
        ) : null}
        <Divider />
        <View style={styles.row}>
          <Button variant="outline" label={t("mobile.health.open")} onPress={openHealthConnect} style={styles.grow} />
          <Button variant="ghost" label={t("health.disconnect")} onPress={disconnect} style={styles.grow} />
        </View>
      </>
    );
  };

  return (
    <Card title={t("mobile.health.hcTitle")} hint={t("mobile.health.hcHint")}>
      {body()}
    </Card>
  );
}

/** Where the readings may go, before they can reach the shared models (#106). */
function ConsentPanel({
  mode,
  busy,
  onAgree,
  onCancel,
}: {
  mode: "connect" | "allow";
  busy: boolean;
  onAgree: () => void;
  onCancel: () => void;
}) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const [agreed, setAgreed] = useState(false);
  const connect = mode === "connect";
  return (
    <View style={styles.panel}>
      <AppText variant="heading" weight="600" accessibilityRole="header">
        {t(connect ? "mobile.health.consentTitle" : "healthConsent.titleAllow")}
      </AppText>
      <AppText tone="muted">
        {connect ? t("healthConsent.choose") : `${t("healthConsent.choose")} ${t("healthConsent.afterAllow")}`}
      </AppText>
      <View style={[styles.region, { borderColor: colors["warning-strong"], backgroundColor: `${colors.warning}1a` }]}>
        <AppText weight="600">{t("healthConsent.sharedTitle")}</AppText>
        {(["healthConsent.shared1", "healthConsent.shared2", "healthConsent.shared3"] as const).map((key) => (
          <AppText key={key} variant="caption">{`•  ${t(key)}`}</AppText>
        ))}
      </View>
      <View style={[styles.region, { borderColor: colors.border }]}>
        <AppText weight="600">{t("healthConsent.ownTitle")}</AppText>
        <AppText variant="caption" tone="muted">
          {t("healthConsent.ownText")}
        </AppText>
        <Button
          variant="outline"
          label={t("healthConsent.ownButton")}
          disabled={busy}
          onPress={() => {
            onCancel();
            router.push({ pathname: "/settings/[section]", params: { section: "ai" } });
          }}
        />
      </View>
      <View style={[styles.agree, { backgroundColor: colors.muted }]}>
        <AppText style={styles.grow}>{t("mobile.health.agree")}</AppText>
        <Switch
          accessibilityLabel={t("mobile.health.agree")}
          value={agreed}
          onValueChange={setAgreed}
          disabled={busy}
          trackColor={{ true: colors.primary }}
        />
      </View>
      <Button
        label={t(connect ? "mobile.health.agreeConnect" : "healthConsent.agreeAllow")}
        disabled={!agreed}
        loading={busy}
        onPress={onAgree}
      />
      <Button variant="ghost" label={t("common.cancel")} disabled={busy} onPress={onCancel} />
    </View>
  );
}

function GoogleHealthCard() {
  const { t, language } = useLanguage();
  const locale = dateLocales[language];
  const queryClient = useQueryClient();
  const connection = useQuery({ queryKey: GOOGLE_HEALTH_KEY, queryFn: getHealthConnection });
  const [syncing, setSyncing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  if (connection.isPending) return null; // the phone's card says it's checking
  if (connection.isError && !connection.data) {
    return (
      <Card title={t("mobile.health.googleTitle")} hint={t("mobile.health.googleHint")}>
        <ErrorState onRetry={() => void connection.refetch()} retrying={connection.isFetching} />
      </Card>
    );
  }
  const current = connection.data;
  if (!current?.available) return null; // not set up on this server

  const sync = async () => {
    setSyncing(true);
    setNote(null);
    setProblem(null);
    try {
      const result = await syncGoogleHealth();
      queryClient.setQueryData(GOOGLE_HEALTH_KEY, { ...current, last_synced_at: result.last_synced_at });
      void queryClient.invalidateQueries({ queryKey: ["biometric-logs"] });
      setNote(todayParts(result.reading, t, locale) ?? t("health.sync.nothing"));
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) void connection.refetch(); // Google stopped it
      setProblem(problemOf(error, "health.toast.syncFailed", t));
    } finally {
      setSyncing(false);
    }
  };

  const web = (label: TranslationKey, variant: "primary" | "outline" | "ghost" = "outline") => (
    <Button
      variant={variant}
      label={t(label)}
      accessibilityHint={t("mobile.opensWebsite")}
      onPress={() => openOnWeb("/wearables")}
    />
  );

  const aiState = current.ai_uses_readings ? (current.ai_consent_at ? "shared" : "own") : "none";
  return (
    <Card title={t("mobile.health.googleTitle")} hint={t("mobile.health.googleHint")}>
      {!current.connected ? (
        <>
          <Badge label={t("health.badge.notConnected")} tone="muted" />
          <AppText>{t("mobile.health.googleOnWeb")}</AppText>
          {web("mobile.health.openWeb")}
        </>
      ) : current.status === "needs_reconnect" ? (
        <>
          <Badge label={t("health.badge.reconnect")} tone="warning" />
          <AppText>{t("health.stopped")}</AppText>
          {web("mobile.health.reconnectWeb", "primary")}
        </>
      ) : (
        <>
          <Badge label={t("health.badge.connected")} tone="success" />
          {current.readings.length ? (
            <AppText>
              <AppText weight="600">{`${t("health.sharing")}: `}</AppText>
              {current.readings.map((key) => t(READING_LABELS[key])).join(", ")}
            </AppText>
          ) : null}
          <AppText variant="caption" tone="muted">
            {current.last_synced_at
              ? fill(t("health.lastSynced"), { when: relativeTime(current.last_synced_at, locale) })
              : t("mobile.health.neverSynced")}
          </AppText>
          <AppText variant="caption" tone="muted">
            {t(`health.ai.${aiState}` as TranslationKey)}
          </AppText>
          <Button
            label={t(syncing ? "health.syncing" : "mobile.health.syncNow")}
            loading={syncing}
            onPress={() => void sync()}
          />
          {note ? <AppText accessibilityLiveRegion="polite">{note}</AppText> : null}
          {problem ? <FormAlert text={problem} /> : null}
          {web("mobile.health.manageOnWeb", "ghost")}
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.lg },
  badge: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: spacing.xs },
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  grow: { flexGrow: 1, flexShrink: 1 },
  panel: { gap: spacing.sm },
  region: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  agree: { flexDirection: "row", alignItems: "center", gap: spacing.md, borderRadius: radius.md, padding: spacing.md },
});
