import { CheckCircle2 } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";

/** "Done today", on a coping tool the member finished today (#148). */
export function DoneToday() {
  const { t } = useLanguage();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-xs font-medium text-success">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
      {t("coping.doneToday")}
    </span>
  );
}
