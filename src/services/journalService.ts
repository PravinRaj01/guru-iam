// Journal entries of the signed-in user. Rows keep the table's column names,
// as the Supabase queries returned them.
import { apiClient } from "@/services/apiClient";

export interface JournalEntry {
  id: string;
  user_id: string;
  title: string | null;
  content: string;
  created_at: string;
  updated_at: string;
  sentiment: { label?: string; [key: string]: unknown } | null;
}

/** Newest first unless `order` is "asc". `since` and `until` are inclusive ISO times. */
export const listJournalEntries = (
  options: { since?: string; until?: string; order?: "asc" | "desc"; limit?: number } = {},
): Promise<JournalEntry[]> => apiClient.get<JournalEntry[]>("/journal-entries", { params: options });

/** Writing an entry can earn a journal achievement. */
export const createJournalEntry = (entry: {
  title?: string | null;
  content: string;
}): Promise<JournalEntry> => apiClient.post<JournalEntry>("/journal-entries", entry);

/** Changes only the fields given. */
export const updateJournalEntry = (
  entryId: string,
  changes: { title?: string | null; content?: string },
): Promise<JournalEntry> => apiClient.patch<JournalEntry>(`/journal-entries/${entryId}`, changes);

export const deleteJournalEntry = (entryId: string): Promise<void> =>
  apiClient.delete<void>(`/journal-entries/${entryId}`);
