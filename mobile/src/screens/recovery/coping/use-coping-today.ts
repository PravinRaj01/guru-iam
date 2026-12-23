// Today's finished coping exercises (#148), as the web's useCopingToday: the
// coping screen marks what's done, and Today's plan ticks its coping step.
// The key is Today's, so both read one copy.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { startOfDay } from "date-fns";
import { Alert } from "react-native";

import { listCopingUses, recordCopingUse, type CopingTool, type CopingUse } from "@guru/shared/api/recoveryService";
import { dayKey } from "@guru/shared/logic/dates";

import { tapSaved } from "@/lib/haptics";
import { problemText } from "@/lib/problem";
import { useLanguage } from "@/providers/language-provider";

import { TODAY_KEYS } from "../../today/use-today";

export function useCopingToday(now = new Date()) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const key = [...TODAY_KEYS.coping, dayKey(now)];
  const today = useQuery({ queryKey: key, queryFn: () => listCopingUses({ since: startOfDay(now).toISOString() }) });
  const uses: CopingUse[] = today.data ?? [];

  const record = useMutation({
    mutationFn: recordCopingUse,
    onSuccess: (use) => {
      queryClient.setQueryData<CopingUse[]>(key, (old = []) => [use, ...old]);
      void queryClient.invalidateQueries({ queryKey: TODAY_KEYS.coping });
      tapSaved();
    },
    onError: (error) => Alert.alert(t("coping.recordFailed"), problemText(error, t, "auth.somethingWrong")),
  });

  return {
    /** Whether `tool` (and `name`, when given) was finished today. */
    doneToday: (tool: CopingTool, name?: string) =>
      uses.some((u) => u.tool === tool && (name === undefined || u.name === name)),
    /** Records a finished exercise. */
    markDone: (tool: CopingTool, name?: string) => record.mutate({ tool, name }),
    recording: record.isPending,
  };
}
