import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, EyeOff, Flag, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { EmptyState } from "@/components/blocks/EmptyState";
import { ErrorState } from "@/components/blocks/ErrorState";
import { ListSkeleton } from "@/components/blocks/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@guru/shared/logic/errors";
import {
  listReported,
  moderateItem,
  removeReported,
  type ReportedItem,
  type ReportReason,
} from "@guru/shared/api/communityService";

/**
 * Community reports (#289): posts and comments members reported, most reported
 * first. Three members' reports hide one until someone here restores or
 * removes it. Every action closes its open reports. Anonymous writers stay
 * anonymous here too.
 */

const QUEUE_KEY = ["admin-community-reports"] as const;

const REASON_LABELS: Record<ReportReason, string> = {
  harassment: "Harassment",
  unsafe: "Unsafe or harmful",
  spam: "Spam",
  other: "Other",
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

type Action = "hide" | "restore" | "remove";

export default function CommunityReports() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState<ReportedItem | null>(null);
  const queue = useQuery({ queryKey: QUEUE_KEY, queryFn: listReported });

  const act = useMutation({
    mutationFn: ({ item, action }: { item: ReportedItem; action: Action }) =>
      action === "remove" ? removeReported(item) : moderateItem(item, action),
    onSuccess: (_, { action }) => {
      const done = { hide: "Hidden from members", restore: "Shown again", remove: "Removed for good" }[action];
      toast({ title: done, description: "Its reports are closed." });
      queryClient.invalidateQueries({ queryKey: QUEUE_KEY });
    },
    onError: (error) => toast({ title: "Couldn't do that", description: errorMessage(error), variant: "destructive" }),
  });

  const busy = (item: ReportedItem, action: Action) =>
    act.isPending && act.variables?.item.id === item.id && act.variables.action === action;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-6">
      <AdminPageHeader
        icon={Flag}
        title="Community reports"
        description="Posts and comments members reported, most reported first. Hide or remove what breaks the rules; restore what doesn't. Each action closes its reports."
        live={false}
      />

      {queue.isPending ? (
        <ListSkeleton rows={3} />
      ) : queue.isError ? (
        <ErrorState onRetry={() => queue.refetch()} retrying={queue.isFetching} />
      ) : queue.data.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="No open reports"
          description="When members report a post or comment, it shows up here."
        />
      ) : (
        <ul className="space-y-4">
          {queue.data.map((item) => (
            <li key={`${item.kind}-${item.id}`} className="rounded-lg border bg-card p-4 shadow-soft sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{item.kind === "post" ? "Post" : "Comment"}</Badge>
                <Badge variant={item.hidden_at ? "destructive" : "secondary"}>
                  {item.hidden_at ? "Hidden from members" : "Visible"}
                </Badge>
                <span className="text-sm font-medium">
                  {item.report_count === 1 ? "1 report" : `${item.report_count} reports`}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">
                  First reported {when(item.first_reported_at)}
                </span>
              </div>

              <blockquote className="mt-3 border-l-4 border-primary/40 bg-muted/40 px-3 py-2 text-sm wrap-break-word">
                {item.text || <span className="italic text-muted-foreground">No text</span>}
              </blockquote>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {item.anonymous ? "Anonymous" : `By ${item.author ?? "a member"}`}
                {item.created_at && ` · ${when(item.created_at)}`}
              </p>

              <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Reasons">
                {Object.entries(item.reasons).map(([reason, count]) => (
                  <Badge key={reason} variant="secondary" className="font-normal">
                    {REASON_LABELS[reason as ReportReason] ?? reason}
                    {count && count > 1 ? ` ×${count}` : ""}
                  </Badge>
                ))}
              </div>

              {item.details.length > 0 && (
                <div className="mt-3">
                  <p className="text-xs font-medium text-muted-foreground">Notes from members</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
                    {item.details.map((note, i) => (
                      <li key={i} className="wrap-break-word">
                        {note}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-4 flex flex-wrap justify-end gap-2 border-t pt-3">
                {item.hidden_at ? (
                  <Button variant="outline" size="sm" onClick={() => act.mutate({ item, action: "restore" })} disabled={act.isPending}>
                    {busy(item, "restore") ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />}
                    Restore and close reports
                  </Button>
                ) : (
                  <>
                    <Button variant="outline" size="sm" onClick={() => act.mutate({ item, action: "restore" })} disabled={act.isPending}>
                      {busy(item, "restore") ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                      Keep and close reports
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => act.mutate({ item, action: "hide" })} disabled={act.isPending}>
                      {busy(item, "hide") ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <EyeOff className="mr-2 h-4 w-4" />}
                      Hide
                    </Button>
                  </>
                )}
                <Button variant="destructive" size="sm" onClick={() => setRemoving(item)} disabled={act.isPending}>
                  {busy(item, "remove") ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this {removing?.kind ?? "post"} for good?</AlertDialogTitle>
            <AlertDialogDescription>
              It's deleted for everyone, its author included, with its {removing?.kind === "post" ? "comments, loves and " : ""}
              reports. This can't be undone. To keep it from members but let the author see it, use Hide instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => removing && act.mutate({ item: removing, action: "remove" })}
            >
              Remove for good
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
