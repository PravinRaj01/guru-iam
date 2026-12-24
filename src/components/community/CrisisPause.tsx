// #288: a post, edit or comment that sounds like a suicide or self-harm crisis
// isn't refused and isn't posted straight away: the server answers 409, and this
// shows the helplines first. "Post anyway" sends it again with crisisOk.
import { useState } from "react";
import { LifeBuoy } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CrisisLines } from "@/components/chatbot/CrisisHelp";
import { useLanguage } from "@/contexts/LanguageContext";
import { isCrisisPause } from "@guru/shared/api/communityService";

/**
 * `pause(error, again)` is true when `error` is the crisis pause: the dialog
 * opens, and `again` runs if the writer still wants to post. Render `dialog`
 * inside the dialog that posts, so it stacks above it.
 */
export function useCrisisPause() {
  const { t } = useLanguage();
  const [again, setAgain] = useState<(() => void) | null>(null);

  const pause = (error: unknown, retry: () => void): boolean => {
    if (!isCrisisPause(error)) return false;
    setAgain(() => retry);
    return true;
  };

  const dialog = (
    <AlertDialog open={again !== null} onOpenChange={(open) => !open && setAgain(null)}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-destructive" aria-hidden />
            {t("crisis.pause.title")}
          </AlertDialogTitle>
          <AlertDialogDescription>{t("crisis.pause.description")}</AlertDialogDescription>
        </AlertDialogHeader>
        <CrisisLines />
        <AlertDialogFooter>
          <AlertDialogCancel>{t("crisis.pause.back")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              const retry = again;
              setAgain(null);
              retry?.();
            }}
          >
            {t("crisis.pause.post")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { pause, dialog };
}
