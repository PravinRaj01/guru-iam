import { useLanguage } from "@/contexts/LanguageContext";
import { useState } from "react";
import { createBiometricLog, listBiometricLogs, type BiometricReading } from "@/services/wearablesService";
import { analyzeBiometrics, type BiometricsAnalysis } from "@/services/aiService";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/hooks/use-toast";
import { Heart, Moon, Footprints, Brain, Activity, TrendingUp, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/layout/PageHeader";
import { GoogleHealthCard } from "@/components/wearables/GoogleHealthCard";

export default function WearableData() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [formData, setFormData] = useState({
    heart_rate: "",
    sleep_hours: "",
    steps: "",
    stress_level: [5],
    hrv: "",
    blood_oxygen: "",
    notes: "",
  });

  const [analysis, setAnalysis] = useState<BiometricsAnalysis | null>(null);
  // One click saves the reading, then asks for its analysis.
  const [stage, setStage] = useState<"saving" | "analyzing" | null>(null);

  const { data: recentLogs } = useQuery({
    queryKey: ["biometric-logs"],
    queryFn: async () => {
      return listBiometricLogs({ limit: 7 }).catch(() => []);
    },
  });

  const submitMutation = useMutation({
    // Saves the reading, then analyses it against the week. A failed analysis
    // doesn't undo the save: the reading is kept and the toast says why.
    mutationFn: async (reading: BiometricReading) => {
      setStage("saving");
      setAnalysis(null); // an earlier reading's analysis no longer applies
      const log = await createBiometricLog(reading);
      queryClient.invalidateQueries({ queryKey: ["biometric-logs"] });
      queryClient.invalidateQueries({ queryKey: ["health-status-biometrics"] });
      queryClient.invalidateQueries({ queryKey: ["biometric-trends"] });
      setStage("analyzing");
      try {
        const result = await analyzeBiometrics(log.id);
        return { analysis: result.analysis, analysisError: null as string | null };
      } catch (error) {
        return {
          analysis: null,
          analysisError: error instanceof Error ? error.message : "Analysis failed.",
        };
      }
    },
    onSettled: () => setStage(null),
    onSuccess: ({ analysis: result, analysisError }) => {
      setAnalysis(result);
      toast(
        analysisError
          ? { title: "Reading saved, analysis unavailable", description: analysisError }
          : { title: "Reading saved and analysed", description: "Your insights are below." },
      );
      setFormData({
        heart_rate: "",
        sleep_hours: "",
        steps: "",
        stress_level: [5],
        hrv: "",
        blood_oxygen: "",
        notes: "",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Couldn't save the reading",
        description: error.message || "Failed to save biometric data.",
        variant: "destructive",
      });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitMutation.mutate({
      heart_rate: formData.heart_rate ? parseInt(formData.heart_rate) : null,
      sleep_hours: formData.sleep_hours ? parseFloat(formData.sleep_hours) : null,
      steps: formData.steps ? parseInt(formData.steps) : null,
      stress_level: formData.stress_level[0],
      hrv: formData.hrv ? parseInt(formData.hrv) : null,
      blood_oxygen: formData.blood_oxygen ? parseFloat(formData.blood_oxygen) : null,
      notes: formData.notes || null,
    });
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case "high": return "bg-destructive text-destructive-foreground";
      case "medium": return "bg-warning text-warning-foreground";
      default: return "bg-success text-success-foreground";
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-full">
      <PageHeader title={t("nav.wearables")} subtitle={t("hint.wearables")} />

      <main className="flex-1 p-4 lg:p-6 overflow-auto">
        <div className="max-w-6xl mx-auto space-y-6">
          <GoogleHealthCard />

          <Tabs defaultValue="manual" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="manual">Manual Entry</TabsTrigger>
              <TabsTrigger value="history">History</TabsTrigger>
            </TabsList>

            <TabsContent value="manual" className="mt-6">
              <div className="grid grid-cols-1 gap-6">
                {/* Input Form */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Activity className="h-5 w-5" />
                      Log Health Metrics
                    </CardTitle>
                    <CardDescription>
                      Enter today's measurements. Saving adds them to your history, then AI
                      compares them with your last 7 days.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleSubmit} className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label htmlFor="heart_rate" className="flex items-center gap-2">
                            <Heart className="h-4 w-4 text-red-500" /> Heart Rate (bpm)
                          </Label>
                          <Input
                            id="heart_rate"
                            type="number"
                            placeholder="72"
                            value={formData.heart_rate}
                            onChange={(e) => setFormData({ ...formData, heart_rate: e.target.value })}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="sleep_hours" className="flex items-center gap-2">
                            <Moon className="h-4 w-4 text-indigo-500" /> Sleep (hours)
                          </Label>
                          <Input
                            id="sleep_hours"
                            type="number"
                            step="0.5"
                            placeholder="7.5"
                            value={formData.sleep_hours}
                            onChange={(e) => setFormData({ ...formData, sleep_hours: e.target.value })}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="steps" className="flex items-center gap-2">
                            <Footprints className="h-4 w-4 text-green-500" /> Steps
                          </Label>
                          <Input
                            id="steps"
                            type="number"
                            placeholder="8000"
                            value={formData.steps}
                            onChange={(e) => setFormData({ ...formData, steps: e.target.value })}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="hrv" className="flex items-center gap-2">
                            <TrendingUp className="h-4 w-4 text-blue-500" /> HRV (ms)
                          </Label>
                          <Input
                            id="hrv"
                            type="number"
                            placeholder="45"
                            value={formData.hrv}
                            onChange={(e) => setFormData({ ...formData, hrv: e.target.value })}
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label className="flex items-center gap-2">
                          <Brain className="h-4 w-4 text-purple-500" /> 
                          Stress Level: {formData.stress_level[0]}/10
                        </Label>
                        <Slider
                          value={formData.stress_level}
                          onValueChange={(value) => setFormData({ ...formData, stress_level: value })}
                          max={10}
                          min={1}
                          step={1}
                        />
                      </div>

                      <Button type="submit" className="w-full" disabled={submitMutation.isPending}>
                        {stage === "saving"
                          ? "Saving reading..."
                          : stage === "analyzing"
                            ? "Analyzing..."
                            : "Log & Analyze"}
                      </Button>
                    </form>
                  </CardContent>
                </Card>

                {/* AI Analysis */}
                {analysis && (
                  <Card className="border-primary/30">
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <Brain className="h-5 w-5 text-primary" />
                        AI Health Insights
                      </CardTitle>
                      <CardDescription>
                        Based on this reading and your last 7 days. Not medical advice.
                      </CardDescription>
                      <Badge className={getSeverityColor(analysis.risk_level || "low")}>
                        Risk Level: {analysis.risk_level || "low"}
                      </Badge>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {analysis.insights?.map((insight, i) => (
                        <div key={i} className="p-3 rounded-lg bg-muted/50">
                          <div className="flex items-start gap-2">
                            {insight.severity === "high" ? (
                              <AlertTriangle className="h-4 w-4 text-destructive mt-0.5" />
                            ) : (
                              <Activity className="h-4 w-4 text-primary mt-0.5" />
                            )}
                            <div>
                              <p className="font-medium">{insight.title}</p>
                              <p className="text-sm text-muted-foreground">{insight.description}</p>
                            </div>
                          </div>
                        </div>
                      ))}

                      {analysis.recommendations?.length > 0 && (
                        <div className="pt-2">
                          <p className="font-medium mb-2">Recommendations:</p>
                          <ul className="text-sm space-y-1">
                            {analysis.recommendations.map((rec: string, i: number) => (
                              <li key={i} className="flex items-start gap-2">
                                <span className="text-primary">•</span>
                                {rec}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            </TabsContent>

            <TabsContent value="history" className="mt-6">
              {/* Recent Logs */}
              <Card>
                <CardHeader>
                  <CardTitle>Recent Health Logs</CardTitle>
                  <CardDescription>Your biometric data from the past week</CardDescription>
                </CardHeader>
                <CardContent>
                  {recentLogs?.length === 0 ? (
                    <p className="text-muted-foreground text-center py-8">
                      No health data logged yet. Start tracking above!
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
                      {recentLogs?.map((log) => (
                        <div key={log.id} className="p-3 rounded-lg bg-muted/30 text-center space-y-1">
                          <p className="text-xs text-muted-foreground font-medium">
                            {new Date(log.logged_at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                          </p>
                          <Badge variant="outline" className="text-xs">
                            {log.source === 'google_health' ? '⌚ Google Health' : log.source === 'fitbit' ? '⌚ Fitbit' : '✍️ Manual'}
                          </Badge>
                          {log.sleep_hours && (
                            <p className="text-sm">😴 {log.sleep_hours}h</p>
                          )}
                          {log.steps && (
                            <p className="text-sm">👟 {log.steps.toLocaleString()}</p>
                          )}
                          {log.heart_rate && (
                            <p className="text-sm">❤️ {log.heart_rate} bpm</p>
                          )}
                          {log.stress_level && (
                            <p className="text-sm">😰 {log.stress_level}/10</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
}