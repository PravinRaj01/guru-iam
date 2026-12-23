// A notification's title and line in the member's language, from its type and
// numbers (#143). The server writes push text in the same words for Malay and
// Tamil (backend/app/services/push_text.py, #197).
import { fill, type TranslationKey } from "@/i18n";
import type { AppNotification } from "@/services/notificationService";

type T = (key: TranslationKey) => string;

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

export function notificationText(n: Pick<AppNotification, "type" | "data">, t: T): { title: string; body: string } {
  const d = n.data ?? {};
  switch (n.type) {
    case "daily_reminder": {
      const streak = count(d.streak);
      return {
        title: t("notifications.daily.title"),
        body: streak === 0 ? t("notifications.daily.bodyStart") : fill(t("notifications.daily.body"), { day: streak + 1 }),
      };
    }
    case "weekly_report": {
      const stats = fill(t("notifications.weekly.body"), {
        checkIns: count(d.check_ins),
        entries: count(d.journal_entries),
        streak: count(d.streak),
      });
      const mood = d.mood === "great" || d.mood === "balanced" || d.mood === "hard" ? d.mood : null;
      return {
        title: t("notifications.weekly.title"),
        body: mood ? `${stats}. ${t(`notifications.weekly.${mood}`)}` : stats,
      };
    }
    case "milestone_alert": {
      const days = count(d.days);
      return {
        title: days === 1 ? t("notifications.milestone.titleOne") : fill(t("notifications.milestone.title"), { days }),
        body: t("notifications.milestone.body"),
      };
    }
    case "coach_check_in":
      return { title: t("notifications.coach.title"), body: t("notifications.coach.body") };
  }
}
