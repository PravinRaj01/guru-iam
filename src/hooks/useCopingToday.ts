// Today's finished coping exercises (#148): the coping page marks what's done,
// and the Dashboard's plan ticks its coping step.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { startOfDay } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@guru/shared/logic/errors";
import { dayKey } from "@guru/shared/logic/dates";
import { listCopingUses, recordCopingUse, type CopingTool, type CopingUse } from "@guru/shared/api/recoveryService";

export const copingTodayKey = (userId: string | undefined, now = new Date()) =>
  ["coping-uses", userId, dayKey(now)] as const;

export function useCopingToday(now = new Date()) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const key = copingTodayKey(user?.id, now);
  const today = useQuery({
    queryKey: key,
    queryFn: () => listCopingUses({ since: startOfDay(now).toISOString() }),
    enabled: !!user,
  });
  const uses: CopingUse[] = today.data ?? [];

  const record = useMutation({
    mutationFn: recordCopingUse,
    onSuccess: (use) => {
      queryClient.setQueryData<CopingUse[]>(key, (old = []) => [use, ...old]);
      queryClient.invalidateQueries({ queryKey: ["coping-uses"] });
      toast({ title: t("coping.recorded"), description: t("coping.recordedDesc") });
    },
    onError: (error) =>
      toast({ title: t("coping.recordFailed"), description: errorMessage(error), variant: "destructive" }),
  });

  return {
    uses,
    loaded: today.isSuccess,
    /** Whether `tool` (and `name`, when given) was finished today. */
    doneToday: (tool: CopingTool, name?: string) =>
      uses.some((u) => u.tool === tool && (name === undefined || u.name === name)),
    /** Records a finished exercise; the toast says it's ticked off. */
    markDone: (tool: CopingTool, name?: string) => record.mutate({ tool, name }),
    recording: record.isPending,
  };
}
