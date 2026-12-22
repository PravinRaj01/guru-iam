// Goals, their daily completions, and achievements of the signed-in user.
// Rows keep the table's column names, as the old queries returned them.
import { apiClient } from "@/services/apiClient";

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  target_days: number | null;
  completed: boolean | null;
  created_at: string;
  start_date: string | null;
  end_date: string | null;
  progress: number | null;
}

export interface GoalCompletion {
  id: string;
  goal_id: string;
  user_id: string;
  completion_date: string; // YYYY-MM-DD
  created_at: string | null;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  category: string;
  requirements: Record<string, unknown>;
  xp_reward: number;
  created_at: string | null;
  earned_at: string | null; // set once the user has earned it
}

/** The user's totals for each achievement rule (#128). */
export interface AchievementProgress {
  check_ins: number;
  completed_goals: number;
  journal_entries: number;
  days_sober: number;
  streak: number;
}

type GoalFields = {
  title: string;
  description?: string | null;
  target_days?: number | null;
  start_date?: string | null;
  end_date?: string | null;
};

/** Newest first. */
export const listGoals = (): Promise<Goal[]> => apiClient.get<Goal[]>("/goals");

export const createGoal = (goal: GoalFields): Promise<Goal> => apiClient.post<Goal>("/goals", goal);

/** Changes only the fields given. Completing a goal can earn an achievement. */
export const updateGoal = (
  goalId: string,
  changes: Partial<GoalFields> & { completed?: boolean; progress?: number | null },
): Promise<Goal> => apiClient.patch<Goal>(`/goals/${goalId}`, changes);

export const deleteGoal = (goalId: string): Promise<void> =>
  apiClient.delete<void>(`/goals/${goalId}`);

export const listGoalCompletions = (): Promise<GoalCompletion[]> =>
  apiClient.get<GoalCompletion[]>("/goal-completions");

export const completeGoalDay = (goalId: string, completionDate: string): Promise<GoalCompletion> =>
  apiClient.post<GoalCompletion>(`/goals/${goalId}/completions`, {
    completion_date: completionDate,
  });

export const undoGoalDay = (goalId: string, completionDate: string): Promise<void> =>
  apiClient.delete<void>(`/goals/${goalId}/completions/${completionDate}`);

/** The whole catalogue, lowest reward first, with `earned_at` for earned ones. */
export const listAchievements = (): Promise<Achievement[]> =>
  apiClient.get<Achievement[]>("/achievements");

/** Awards anything earned that no write has triggered yet (days sober). */
export const getAchievementProgress = (): Promise<AchievementProgress> =>
  apiClient.get<AchievementProgress>("/achievements/progress");

export const evaluateAchievements = (): Promise<string[]> =>
  apiClient.post<string[]>("/achievements/evaluate");
