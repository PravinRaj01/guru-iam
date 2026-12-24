// Settings → Sharing: the members this person blocked in the community (#289),
// each with an Unblock button. A block made from an anonymous post shows no name.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Loader2, UserX } from "lucide-react";
import { Section } from "@/components/blocks/Section";
import { ErrorState } from "@/components/blocks/ErrorState";
import { ListSkeleton } from "@/components/blocks/PageLoading";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/contexts/LanguageContext";
import { dateLocales, fill } from "@guru/shared/i18n";
import { errorMessage } from "@guru/shared/logic/errors";
import { listBlocks, unblock } from "@guru/shared/api/communityService";

const BLOCKS_KEY = ["community-blocks"] as const;

export function BlockedMembers() {
  const { t, language } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const blocks = useQuery({ queryKey: BLOCKS_KEY, queryFn: listBlocks });

  const lift = useMutation({
    mutationFn: (blockId: string) => unblock(blockId),
    onSuccess: () => {
      toast({ title: t("settings.blocked.unblocked"), description: t("settings.blocked.unblockedDesc") });
      queryClient.invalidateQueries({ queryKey: BLOCKS_KEY });
      queryClient.invalidateQueries({ queryKey: ["community-interactions"] });
    },
    onError: (error) => toast({ title: t("common.error"), description: errorMessage(error), variant: "destructive" }),
  });

  const day = new Intl.DateTimeFormat(dateLocales[language], { day: "numeric", month: "short", year: "numeric" });

  return (
    <Section id="blocked" title={t("settings.blocked.title")} description={t("settings.blocked.desc")}>
      {blocks.isPending ? (
        <ListSkeleton rows={2} />
      ) : blocks.isError ? (
        <ErrorState onRetry={() => blocks.refetch()} retrying={blocks.isFetching} />
      ) : blocks.data.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <UserX className="h-4 w-4 shrink-0" aria-hidden />
          {t("settings.blocked.empty")}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {blocks.data.map((block) => {
            const name = block.pseudonym ?? t("settings.blocked.anonymous");
            const busy = lift.isPending && lift.variables === block.id;
            return (
              <li key={block.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted">
                    <Ban className="h-4 w-4 text-muted-foreground" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className={`truncate text-sm font-medium ${block.pseudonym ? "" : "italic"}`}>{name}</p>
                    <p className="text-xs text-muted-foreground">
                      {fill(t("settings.blocked.since"), { date: day.format(new Date(block.created_at)) })}
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => lift.mutate(block.id)}
                  disabled={busy}
                  aria-label={fill(t("settings.blocked.unblockName"), { name })}
                >
                  {busy && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden />}
                  {t("settings.blocked.unblock")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
