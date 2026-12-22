import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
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
} from "@/services/wearablesService";

const READINGS: { key: HealthReading; label: string; icon: LucideIcon }[] = [
  { key: "heart_rate", label: "Resting heart rate", icon: Heart },
  { key: "hrv", label: "HRV", icon: TrendingUp },
  { key: "blood_oxygen", label: "Blood oxygen", icon: Droplets },
  { key: "steps", label: "Steps", icon: Footprints },
  { key: "sleep_hours", label: "Sleep", icon: Moon },
];

const labelOf = (key: HealthReading) => READINGS.find((r) => r.key === key)?.label ?? key;

const BIOMETRIC_KEYS = [["biometric-logs"], ["health-status-biometrics"], ["biometric-trends"]];

function describeSync(result: HealthSync): string {
  const r = result.reading;
  if (!r) return "Google has nothing for today yet. Wear your device and sync again later.";
  const parts: string[] = [];
  if (r.steps != null) parts.push(`${r.steps.toLocaleString()} steps`);
  if (r.sleep_hours != null) parts.push(`${r.sleep_hours}h sleep`);
  if (r.heart_rate != null) parts.push(`${r.heart_rate} bpm resting`);
  if (r.hrv != null) parts.push(`HRV ${r.hrv} ms`);
  if (r.blood_oxygen != null) parts.push(`SpO₂ ${r.blood_oxygen}%`);
  return `Today: ${parts.join(", ")}.`;
}

/**
 * The Google Health connection (Fitbit and Pixel Watch data). Google sends the
 * browser back to /wearables with `code` and `state`; this card finishes the
 * connection from those, then clears them from the address bar.
 */
export function GoogleHealthCard() {
  const { toast } = useToast();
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
      toast({ title: "Google Health connected", description: "Now sync today's readings." });
    },
    onError: (error: Error) =>
      toast({ title: "Couldn't connect Google Health", description: error.message, variant: "destructive" }),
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
        title: "Google Health not connected",
        description:
          error === "access_denied" ? "You cancelled on Google's screen. Connect again whenever you like." : error,
      });
      return;
    }
    if (code && state) finish.mutate({ code, state });
  }, [finish, toast]);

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
        title: "Couldn't open Google",
        description: error instanceof Error ? error.message : "Try again in a minute.",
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
        title: consent ? "The AI can use your readings" : "The AI no longer uses your readings",
        description: consent
          ? "Your coach and insights can now take them into account."
          : "Your readings stay here and in your history, but no AI model receives them.",
      });
    },
    onError: (error: Error) =>
      toast({ title: "It couldn't be changed", description: error.message, variant: "destructive" }),
  });

  const sync = useMutation({
    mutationFn: syncGoogleHealth,
    onSuccess: (result) => {
      BIOMETRIC_KEYS.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
      refreshConnection();
      const shared = connection?.readings ?? [];
      const refused = result.skipped.filter((key) => shared.includes(key));
      toast({
        title: "Synced",
        description:
          describeSync(result) +
          (refused.length ? ` Google didn't allow: ${refused.map(labelOf).join(", ")}.` : ""),
      });
    },
    onError: (error: Error) => {
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) refreshConnection();
      toast({ title: "Sync didn't finish", description: error.message, variant: "destructive" });
    },
  });

  const disconnect = useMutation({
    mutationFn: disconnectGoogleHealth,
    onSuccess: () => {
      refreshConnection();
      toast({
        title: "Google Health disconnected",
        description: "Readings you already synced stay in your history.",
      });
    },
    onError: (error: Error) =>
      toast({ title: "Couldn't disconnect", description: error.message, variant: "destructive" }),
  });

  const connected = connection?.connected === true;
  const needsReconnect = connection?.status === "needs_reconnect";
  const available = connection?.available !== false;
  const shared = connection?.readings ?? [];
  const notShared = READINGS.filter((r) => !shared.includes(r.key));
  const busy = redirecting || finish.isPending;

  // Goal-gradient: connect, choose on Google, sync.
  const steps = [
    { label: "Connect with Google", done: connected },
    { label: "Choose what to share on Google's screen", done: connected && shared.length > 0 },
    { label: "Sync today's readings", done: connected && !!connection?.last_synced_at },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const setUp = doneCount === steps.length && !needsReconnect;

  const statusBadge = needsReconnect ? (
    <Badge variant="outline" className="border-warning text-warning-strong">Connect again</Badge>
  ) : connected ? (
    <Badge variant="secondary" className="bg-success/15 text-success">Connected</Badge>
  ) : (
    <Badge variant="outline">Not connected</Badge>
  );

  return (
    <Card className="border-primary/30 bg-linear-to-br from-primary/5 to-transparent">
      <CardHeader className="space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <Watch className="h-5 w-5 text-primary" />
            Google Health
          </CardTitle>
          {!isLoading && statusBadge}
        </div>
        <CardDescription>
          Brings in resting heart rate, HRV, blood oxygen, steps and sleep from a Fitbit or Pixel Watch.
          Used Fitbit here before? Connect again through Google: Fitbit's data now lives there.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking your connection...
          </div>
        ) : !available ? (
          <p className="text-sm text-muted-foreground">
            Wearable connections aren't set up on this server yet. You can still log readings by hand below.
          </p>
        ) : (
          <>
            {!setUp && !needsReconnect && (
              <div className="space-y-3" aria-label="Setup progress">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">
                    {finish.isPending ? "Finishing the connection..." : `Step ${Math.min(doneCount + 1, 3)} of 3`}
                  </span>
                  <span className="text-muted-foreground">{doneCount} of 3 done</span>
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
                <p>
                  Google stopped this connection, for example after a password change or when access was
                  removed in your Google account. Connect again to keep syncing.
                </p>
              </div>
            )}

            {connected && shared.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Sharing with Guru</p>
                <div className="flex flex-wrap gap-2">
                  {READINGS.filter((r) => shared.includes(r.key)).map(({ key, label, icon: Icon }) => (
                    <span
                      key={key}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/60 px-2.5 py-1 text-xs"
                    >
                      <Icon className="h-3.5 w-3.5 text-primary" />
                      {label}
                    </span>
                  ))}
                </div>
                {notShared.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Not shared: {notShared.map((r) => r.label).join(", ")}. To add them, connect again and tick
                    them on Google's screen.
                  </p>
                )}
                {connection?.last_synced_at && (
                  <p className="text-xs text-muted-foreground">
                    Last synced {formatDistanceToNow(new Date(connection.last_synced_at), { addSuffix: true })}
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
                      {connection.ai_consent_at
                        ? "Shared AI models may receive these readings"
                        : connection.ai_uses_readings
                          ? "Only your own AI model receives these readings"
                          : "The AI doesn't use these readings"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {connection.ai_consent_at
                        ? "Groq, Google Gemini and SEA-LION, on their free tiers, as you agreed. You can stop it at any time."
                        : connection.ai_uses_readings
                          ? "They go to your model and nowhere else."
                          : "Your coach and insights leave them out. Allow it, or use your own AI model."}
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
                    Stop sharing with AI
                  </Button>
                ) : (
                  !connection.ai_uses_readings && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={() => setConsentFor("allow")}
                    >
                      Allow the AI to use them
                    </Button>
                  )
                )}
              </section>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              {!connected || needsReconnect ? (
                <Button onClick={connect} disabled={busy} className="sm:w-auto">
                  {busy ? (
                    <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Opening Google...</>
                  ) : needsReconnect ? (
                    "Connect Google Health again"
                  ) : (
                    "Connect Google Health"
                  )}
                </Button>
              ) : (
                <Button onClick={() => sync.mutate()} disabled={sync.isPending} className="sm:w-auto">
                  {sync.isPending ? (
                    <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Syncing...</>
                  ) : (
                    <><RefreshCw className="mr-2 h-4 w-4" /> Sync today's readings</>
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
                    <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Disconnecting...</>
                  ) : (
                    "Disconnect"
                  )}
                </Button>
              )}
            </div>
            {!connected && (
              <p className="text-xs text-muted-foreground">
                {ownModel
                  ? "Google opens next. Choose what to share there, then you come back here."
                  : "First choose where your readings may go. Then Google opens: choose what to share there, and you come back here."}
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
        <p className="border-t border-border/60 pt-3 text-xs text-muted-foreground">Apple Health: coming soon.</p>
      </CardContent>
    </Card>
  );
}
