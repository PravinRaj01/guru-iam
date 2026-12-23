import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Droplets,
  Footprints,
  Heart,
  Loader2,
  Moon,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Watch,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { aiModelKey, useAiModel } from "@/hooks/useAiModel";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales, fill, type TranslationKey } from "@guru/shared/i18n";
import { relativeTime } from "@guru/shared/logic/relativeTime";
import { ApiError } from "@/services/apiClient";
import { HealthAiConsentDialog } from "@/components/wearables/HealthAiConsentDialog";
import {
  disconnectGoogleHealth,
  finishGoogleHealthConnect,
  getHealthConnection,
  setHealthAiConsent,
  startGoogleHealthConnect,
  syncGoogleHealth,
  type HealthConnection,
  type HealthReading,
  type HealthSync,
} from "@guru/shared/api/wearablesService";

type T = (key: TranslationKey) => string;

const READINGS: { key: HealthReading; label: TranslationKey; icon: LucideIcon }[] = [
  { key: "heart_rate", label: "health.reading.heartRate", icon: Heart },
  { key: "hrv", label: "health.reading.hrv", icon: TrendingUp },
  { key: "blood_oxygen", label: "health.reading.bloodOxygen", icon: Droplets },
  { key: "steps", label: "wearables.steps", icon: Footprints },
  { key: "sleep_hours", label: "wearables.sleep", icon: Moon },
];

const labelOf = (key: HealthReading, t: T) => {
  const label = READINGS.find((r) => r.key === key)?.label;
  return label ? t(label) : key;
};

const BIOMETRIC_KEYS = [["biometric-logs"], ["health-status-biometrics"], ["biometric-trends"]];

function describeSync(result: HealthSync, t: T, locale: string): string {
  const r = result.reading;
  if (!r) return t("health.sync.nothing");
  const parts: string[] = [];
  if (r.steps != null) parts.push(fill(t("health.sync.steps"), { count: r.steps.toLocaleString(locale) }));
  if (r.sleep_hours != null) parts.push(fill(t("health.sync.sleep"), { hours: r.sleep_hours }));
  if (r.heart_rate != null) parts.push(fill(t("health.sync.heartRate"), { bpm: r.heart_rate }));
  if (r.hrv != null) parts.push(fill(t("health.sync.hrv"), { ms: r.hrv }));
  if (r.blood_oxygen != null) parts.push(fill(t("health.sync.bloodOxygen"), { percent: r.blood_oxygen }));
  return fill(t("health.sync.today"), { parts: parts.join(", ") });
}

/**
 * The Google Health connection (Fitbit and Pixel Watch data). Google sends the
 * browser back to /wearables with `code` and `state`; this card finishes the
 * connection from those, then clears them from the address bar.
 */
export function GoogleHealthCard() {
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const locale = dateLocales[language];
  const queryClient = useQueryClient();
  const [redirecting, setRedirecting] = useState(false);
  const handledReturn = useRef(false);

  const { data: connection, isLoading } = useQuery({
    queryKey: ["health-connection"],
    queryFn: getHealthConnection,
  });

  const setConnection = (value: HealthConnection) =>
    queryClient.setQueryData(["health-connection"], value);
  const refreshConnection = () => queryClient.invalidateQueries({ queryKey: ["health-connection"] });

  const finish = useMutation({
    mutationFn: ({ code, state }: { code: string; state: string }) =>
      finishGoogleHealthConnect(code, state),
    onSuccess: (value) => {
      setConnection(value);
      toast({ title: t("health.toast.connected"), description: t("health.toast.connectedDesc") });
    },
    onError: (error: Error) =>
      toast({ title: t("health.toast.connectFailed"), description: error.message, variant: "destructive" }),
  });

  // Back from Google's consent screen: finish once (StrictMode runs effects twice).
  useEffect(() => {
    if (handledReturn.current) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const error = params.get("error");
    if (!code && !error) return;
    handledReturn.current = true;
    window.history.replaceState({}, "", "/wearables");
    if (error) {
      toast({
        title: t("health.toast.notConnected"),
        description: error === "access_denied" ? t("health.toast.cancelled") : error,
      });
      return;
    }
    if (code && state) finish.mutate({ code, state });
  }, [finish, toast, t]);

  // Where the readings may go is asked first (#106), unless the user's own model answers.
  const { user } = useAuth();
  const { data: aiModel } = useAiModel();
  const ownModel = aiModel?.mode === "own";
  const [consentFor, setConsentFor] = useState<"connect" | "allow" | null>(null);

  const goToGoogle = async (aiConsent: boolean) => {
    setRedirecting(true);
    try {
      window.location.href = await startGoogleHealthConnect(aiConsent);
    } catch (error) {
      setRedirecting(false);
      // The server wants the agreement after all: the cached own-model setting was out of date
      // (the model was removed on another device, say). Ask here instead of showing an error.
      if (!aiConsent && error instanceof ApiError && error.status === 400) {
        queryClient.invalidateQueries({ queryKey: aiModelKey(user?.id) });
        setConsentFor("connect");
        return;
      }
      toast({
        title: t("health.toast.openFailed"),
        description: error instanceof Error ? error.message : t("health.toast.tryLater"),
        variant: "destructive",
      });
    }
  };

  const connect = () => (ownModel ? goToGoogle(false) : setConsentFor("connect"));

  const aiConsent = useMutation({
    mutationFn: setHealthAiConsent,
    onSuccess: (value, consent) => {
      setConnection(value);
      setConsentFor(null);
      toast({
        title: t(consent ? "health.toast.aiOn" : "health.toast.aiOff"),
        description: t(consent ? "health.toast.aiOnDesc" : "health.toast.aiOffDesc"),
      });
    },
    onError: (error: Error) =>
      toast({ title: t("health.toast.changeFailed"), description: error.message, variant: "destructive" }),
  });

  const sync = useMutation({
    mutationFn: syncGoogleHealth,
    onSuccess: (result) => {
      BIOMETRIC_KEYS.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
      refreshConnection();
      const shared = connection?.readings ?? [];
      const refused = result.skipped.filter((key) => shared.includes(key));
      toast({
        title: t("health.toast.synced"),
        description: [
          describeSync(result, t, locale),
          refused.length
            ? fill(t("health.sync.refused"), { readings: refused.map((key) => labelOf(key, t)).join(", ") })
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
    },
    onError: (error: Error) => {
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) refreshConnection();
      toast({ title: t("health.toast.syncFailed"), description: error.message, variant: "destructive" });
    },
  });

  const disconnect = useMutation({
    mutationFn: disconnectGoogleHealth,
    onSuccess: () => {
      refreshConnection();
      toast({
        title: t("health.toast.disconnected"),
        description: t("health.toast.disconnectedDesc"),
      });
    },
    onError: (error: Error) =>
      toast({ title: t("health.toast.disconnectFailed"), description: error.message, variant: "destructive" }),
  });

  const connected = connection?.connected === true;
  const needsReconnect = connection?.status === "needs_reconnect";
  const available = connection?.available !== false;
  const shared = connection?.readings ?? [];
  const notShared = READINGS.filter((r) => !shared.includes(r.key));
  const busy = redirecting || finish.isPending;

  // Goal-gradient: connect, choose on Google, sync.
  const steps = [
    { label: t("health.step1"), done: connected },
    { label: t("health.step2"), done: connected && shared.length > 0 },
    { label: t("health.step3"), done: connected && !!connection?.last_synced_at },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const setUp = doneCount === steps.length && !needsReconnect;

  const statusBadge = needsReconnect ? (
    <Badge variant="outline" className="border-warning text-warning-strong">{t("health.badge.reconnect")}</Badge>
  ) : connected ? (
    <Badge variant="secondary" className="bg-success/15 text-success">{t("health.badge.connected")}</Badge>
  ) : (
    <Badge variant="outline">{t("health.badge.notConnected")}</Badge>
  );

  return (
    <Card className="border-primary/30 bg-linear-to-br from-primary/5 to-transparent">
      <CardHeader className="space-y-1.5">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <CardTitle className="flex items-center gap-2 whitespace-nowrap">
            <Watch className="h-5 w-5 text-primary" />
            Google Health
          </CardTitle>
          {!isLoading && statusBadge}
        </div>
        <CardDescription>{t("health.desc")}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {t("health.checking")}
          </div>
        ) : !available ? (
          <p className="text-sm text-muted-foreground">{t("health.unavailable")}</p>
        ) : (
          <>
            {!setUp && !needsReconnect && (
              <div className="space-y-3" aria-label={t("health.setupProgress")}>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">
                    {finish.isPending
                      ? t("health.finishing")
                      : fill(t("blocks.stepOf"), { current: Math.min(doneCount + 1, steps.length), total: steps.length })}
                  </span>
                  <span className="text-muted-foreground">
                    {fill(t("health.doneOf"), { done: doneCount, total: steps.length })}
                  </span>
                </div>
                <Progress value={(doneCount / steps.length) * 100} className="h-2" />
                <ol className="space-y-1.5">
                  {steps.map((step) => (
                    <li key={step.label} className="flex items-center gap-2 text-sm">
                      {step.done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className={step.done ? "text-muted-foreground line-through" : ""}>{step.label}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {needsReconnect && (
              <div className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-strong" />
                <p>{t("health.stopped")}</p>
              </div>
            )}

            {connected && shared.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t("health.sharing")}</p>
                <div className="flex flex-wrap gap-2">
                  {READINGS.filter((r) => shared.includes(r.key)).map(({ key, label, icon: Icon }) => (
                    <span
                      key={key}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/60 px-2.5 py-1 text-xs"
                    >
                      <Icon className="h-3.5 w-3.5 text-primary" />
                      {t(label)}
                    </span>
                  ))}
                </div>
                {notShared.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {fill(t("health.notShared"), { readings: notShared.map((r) => t(r.label)).join(", ") })}
                  </p>
                )}
                {connection?.last_synced_at && (
                  <p className="text-xs text-muted-foreground">
                    {fill(t("health.lastSynced"), { when: relativeTime(connection.last_synced_at, locale) })}
                  </p>
                )}
              </div>
            )}

            {connected && connection && (
              <section
                aria-labelledby="health-ai-use"
                className="flex flex-col gap-3 rounded-lg border border-border bg-background/60 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex gap-3">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                  <div className="space-y-0.5">
                    <p id="health-ai-use" className="text-sm font-medium">
                      {t(
                        connection.ai_consent_at
                          ? "health.ai.shared"
                          : connection.ai_uses_readings
                            ? "health.ai.own"
                            : "health.ai.none",
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t(
                        connection.ai_consent_at
                          ? "health.ai.sharedDesc"
                          : connection.ai_uses_readings
                            ? "health.ai.ownDesc"
                            : "health.ai.noneDesc",
                      )}
                    </p>
                  </div>
                </div>
                {connection.ai_consent_at ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    disabled={aiConsent.isPending}
                    onClick={() => aiConsent.mutate(false)}
                  >
                    {aiConsent.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                    {t("health.ai.stop")}
                  </Button>
                ) : (
                  !connection.ai_uses_readings && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={() => setConsentFor("allow")}
                    >
                      {t("health.ai.allow")}
                    </Button>
                  )
                )}
              </section>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              {!connected || needsReconnect ? (
                <Button onClick={connect} disabled={busy} className="sm:w-auto">
                  {busy ? (
                    <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t("health.opening")}</>
                  ) : needsReconnect ? (
                    t("health.reconnect")
                  ) : (
                    t("health.connect")
                  )}
                </Button>
              ) : (
                <Button onClick={() => sync.mutate()} disabled={sync.isPending} className="sm:w-auto">
                  {sync.isPending ? (
                    <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t("health.syncing")}</>
                  ) : (
                    <><RefreshCw className="mr-2 h-4 w-4" /> {t("health.step3")}</>
                  )}
                </Button>
              )}
              {connected && (
                <Button
                  variant="ghost"
                  className="text-destructive hover:text-destructive sm:w-auto"
                  onClick={() => disconnect.mutate()}
                  disabled={disconnect.isPending}
                >
                  {disconnect.isPending ? (
                    <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t("health.disconnecting")}</>
                  ) : (
                    t("health.disconnect")
                  )}
                </Button>
              )}
            </div>
            {!connected && (
              <p className="text-xs text-muted-foreground">
                {t(ownModel ? "health.nextOwn" : "health.nextShared")}
              </p>
            )}
          </>
        )}
        <HealthAiConsentDialog
          open={consentFor !== null}
          onOpenChange={(open) => !open && setConsentFor(null)}
          mode={consentFor ?? "connect"}
          busy={redirecting || aiConsent.isPending}
          onAgree={() => (consentFor === "allow" ? aiConsent.mutate(true) : goToGoogle(true))}
        />
        <p className="border-t border-border/60 pt-3 text-xs text-muted-foreground">{t("health.apple")}</p>
      </CardContent>
    </Card>
  );
}
