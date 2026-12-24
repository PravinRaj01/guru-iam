// The AI routes under /ai: the small features (AI_PLAN.md §8) and the coach (§6). Each
// function returns the shape the Edge Function did, so the components read the
// same fields. On failure they throw ApiError with the server's message: 429
// when the hourly limit is reached, 503 when no model could answer.
import { apiClient } from "./client";
import type { ChatMessage } from "./chatService";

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

/**
 * A recording saved on a phone. The app's fetch (`expo/fetch`, the default
 * since SDK 58) reads a form part through `bytes()` and refuses React Native's
 * `{ uri }` parts, so the app hands over the file's bytes.
 */
export interface RecordedFile {
  name: string;
  /** One the server accepts: audio/mp4 for an .m4a recording. */
  type: string;
  bytes: () => Promise<Uint8Array>;
}

/** Speech to text for the app: the same route and limits as `transcribeAudio`. */
export const transcribeFile = (file: RecordedFile) => {
  const form = new FormData();
  // `expo/fetch` takes the part's name and type from the object itself; the
  // DOM types only know Blob.
  form.append("file", file as unknown as Blob, file.name);
  return apiClient.post<{ text: string }>("/ai/transcribe", form);
};

// --- the coach (AI_PLAN.md §6) ----------------------------------------------

export interface CoachMetrics {
  autonomy_score: number;
  tool_iterations: number;
  read_tools: number;
  write_tools: number;
  crisis_detected: boolean;
  router_category: string;
  model_used: string;
  router_latency_ms: number;
  language: string;
}

export interface CoachReply {
  response: string;
  tools_used: string[];
  response_time_ms: number;
  agent_metrics: CoachMetrics;
  /** Both turns as the server saved them. */
  user_message: ChatMessage;
  message: ChatMessage;
}

/**
 * One message to the coach. The server reads the conversation's history itself
 * and saves both turns: callers don't save messages. Fails with 404 when the
 * conversation isn't the user's, 429 at the chat limit and 503 when the server
 * has no AI set up; nothing is saved then.
 */
export const chatWithCoach = (conversationId: string, message: string) =>
  apiClient.post<CoachReply>("/ai/chat", { conversation_id: conversationId, message });

// --- the proactive check (AI_PLAN.md §8) ---

export type InterventionAction =
  | "talk_to_coach"
  | "try_coping_tool"
  | "try_meditation"
  | "do_check_in"
  | "write_journal";

export interface Intervention {
  id: string;
  trigger_type: string;
  risk_score: number | null;
  message: string;
  suggested_actions: InterventionAction[];
  was_acknowledged: boolean | null;
  acknowledged_at: string | null;
  action_taken: string | null;
  was_helpful: boolean | null;
  created_at: string;
}

export interface ProactiveCheck {
  needs_intervention: boolean;
  intervention?: Intervention;
  /** Set when the check-in was made earlier and hasn't been answered. */
  is_existing?: boolean;
  risk_score?: number;
}

/**
 * Whether the coach should check in: the user's unanswered check-in, a new one
 * when their data shows enough risk, or `needs_intervention: false`. The server
 * keeps a cooldown, so calling it every few minutes is fine.
 */
export const proactiveCheck = () => apiClient.post<ProactiveCheck>("/ai/proactive-check");

/** Records what the user did with a check-in and marks it answered. */
export const answerIntervention = (
  id: string,
  answer: { action_taken?: InterventionAction | "dismissed" | "feedback_only"; was_helpful?: boolean },
) => apiClient.patch<Intervention>(`/ai/interventions/${id}`, answer);

// --- the user's own model (AI_PLAN.md §6a) ---------------------------------

export interface OwnModelCheck {
  key: string;
  label: string;
  required: boolean;
  ok: boolean;
  detail: string;
}

export interface AiModelSettings {
  mode: "shared" | "own";
  /** False when the server has no AI_KEYS_SECRET: own models can't be used. */
  available: boolean;
  base_url?: string;
  /** The key's last four characters; the key itself is never sent back. */
  key_hint?: string;
  chat_model?: string;
  transcribe_model?: string;
  checked_at?: string;
  test_report?: OwnModelCheck[];
}

export interface OwnModelIn {
  base_url: string;
  /** Leave out to keep the stored key (only for the same address). */
  api_key?: string;
  chat_model: string;
  transcribe_model?: string;
}

export interface OwnModelTest {
  passed: boolean;
  checks: OwnModelCheck[];
}

/** Which models answer this user's AI. */
export const getAiModel = () => apiClient.get<AiModelSettings>("/ai/model");

/** Tries an endpoint with a few small calls. Saves nothing. 10 tests an hour. */
export const testAiModel = (body: OwnModelIn) => apiClient.post<OwnModelTest>("/ai/model/test", body);

/** Tests again on the server, then sends all of the user's AI to that endpoint. */
export const saveOwnAiModel = (body: OwnModelIn) => apiClient.put<AiModelSettings>("/ai/model", body);

/** Back to the shared models; the stored key is deleted. */
export const switchToSharedModels = () => apiClient.delete<AiModelSettings>("/ai/model");
