// The small AI features (AI_PLAN.md §8), served by the API under /ai. Each
// function returns the shape the Edge Function did, so the components read the
// same fields. On failure they throw ApiError with the server's message: 429
// when the hourly limit is reached, 503 when no model could answer.
import { apiClient } from "@/services/apiClient";

export interface Sentiment {
  label: "positive" | "negative" | "neutral";
  score: number;
}

export interface MoodPatterns {
  pattern: string;
  insight: string;
  trend: "positive" | "stable" | "challenging" | "neutral";
  avgUrge?: string;
  totalCheckIns?: number;
}

export interface TriggerResult {
  trigger: string | null;
  confidence: number;
  copingStrategies: string[];
  allLabels: string[];
  allScores: number[];
}

export interface CopingStrategy {
  title: string;
  description: string;
  actionSteps: string[];
}

export interface GoalSuggestion {
  title: string;
  description: string;
  target_days: number;
}

export interface BiometricsAnalysis {
  insights: { title: string; description: string; severity: "info" | "low" | "medium" | "high" }[];
  recommendations: string[];
  correlations: { factor1: string; factor2: string; relationship: string }[];
  risk_level: "low" | "medium" | "high";
}

// `from_ai` is false when every model failed and a fixed answer stood in.

/** Rates one of the user's journal entries and saves the result on it. */
export const analyzeJournalSentiment = (entryId: string) =>
  apiClient.post<{ sentiment: Sentiment }>("/ai/journal-sentiment", { entry_id: entryId });

/** The last 7 days of check-ins, summarised. No model involved. */
export const getMoodPatterns = () => apiClient.get<MoodPatterns>("/ai/mood-patterns");

/** The main emotional trigger in a journal draft. */
export const detectTriggers = (text: string) =>
  apiClient.post<TriggerResult>("/ai/triggers", { text });

/** A short message for the dashboard. Never fails on the server's side. */
export const getMotivation = () =>
  apiClient.get<{ message: string; from_ai: boolean }>("/ai/motivation");

/** A guided meditation script; `duration` is in seconds. */
export const generateMeditation = (body: { title: string; description: string; duration: number }) =>
  apiClient.post<{ script: string }>("/ai/meditation", body);

export const suggestCopingStrategies = (situation: string) =>
  apiClient.post<{ strategies: CopingStrategy[]; from_ai: boolean }>("/ai/coping-strategies", {
    situation,
  });

export const suggestRecoveryGoals = (userPrompt: string) =>
  apiClient.post<{ suggestions: GoalSuggestion[]; from_ai: boolean }>("/ai/recovery-goals", {
    user_prompt: userPrompt,
  });

/** Analyses one of the user's readings (the latest when `logId` is left out). */
export const analyzeBiometrics = (logId?: string) =>
  apiClient.post<{ analysis: BiometricsAnalysis; historical_count: number; from_ai: boolean }>(
    "/ai/biometrics-analysis",
    logId ? { log_id: logId } : {},
  );

/** Speech to text. The recording goes to Groq Whisper; at most 4 MB. */
export const transcribeAudio = (recording: Blob) => {
  const form = new FormData();
  const extension = recording.type.includes("ogg") ? "ogg" : recording.type.includes("mp4") ? "m4a" : "webm";
  form.append("file", recording, `voice.${extension}`);
  return apiClient.post<{ text: string }>("/ai/transcribe", form);
};
