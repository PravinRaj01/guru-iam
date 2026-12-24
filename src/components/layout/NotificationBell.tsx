// The bell in the top bar (#143): reminders, weekly reports, milestones,
// coach check-ins and comments and loves on your posts (#292), newest first. A popover on desktop, a bottom sheet on
// phones. Each item opens its page and is marked read; its menu marks it read
// or unread or removes it. The header menu marks all read, clears all (after
// asking) or opens the reminder settings.
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import {
  BarChart3,
  Bell,
  BellOff,
  CalendarCheck,
  CheckCheck,
  Heart,
  Mail,
  MailOpen,
  MessageCircle,
  MessageCircleHeart,
  MoreHorizontal,
  Settings,
  Trash2,
  Trophy,
  X,
  type LucideIcon,
} from "lucide-react";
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
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { useLanguage } from "@/contexts/LanguageContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNotifications } from "@/hooks/useNotifications";
import { dateLocales, fill } from "@guru/shared/i18n";
import { notificationText } from "@guru/shared/logic/notificationText";
import { relativeTime } from "@guru/shared/logic/relativeTime";
import { cn } from "@/lib/utils";
import type { AppNotification, NotificationType } from "@guru/shared/api/notificationService";

const ICONS: Record<NotificationType, { icon: LucideIcon; chip: string }> = {
  daily_reminder: { icon: CalendarCheck, chip: "bg-primary/15 text-primary" },
  weekly_report: { icon: BarChart3, chip: "bg-chart-3/15 text-chart-3" },
  milestone_alert: { icon: Trophy, chip: "bg-warning/20 text-warning-strong" },
  coach_check_in: { icon: MessageCircleHeart, chip: "bg-chart-5/15 text-chart-5" },
  community_comment: { icon: MessageCircle, chip: "bg-chart-2/15 text-chart-2" },
  community_love: { icon: Heart, chip: "bg-destructive/10 text-destructive" },
};

// Miller's law: at most seven in each group.
const PER_GROUP = 7;
const iconButton = "h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground";

type Bell = ReturnType<typeof useNotifications>;

export function NotificationBell() {
  const { t } = useLanguage();
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const bell = useNotifications();
  const label = bell.unread > 0 ? fill(t("notifications.openUnread"), { count: bell.unread }) : t("notifications.open");

  const trigger = (
    <button
      type="button"
      aria-label={label}
      className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-full border bg-card text-brand">
        <Bell className="h-5 w-5" aria-hidden />
      </span>
      {bell.unread > 0 && (
        <span
          aria-hidden
          className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-semibold leading-none text-destructive-foreground ring-2 ring-background"
        >
          {bell.unread > 9 ? "9+" : bell.unread}
        </span>
      )}
    </button>
  );

  const panel = <Panel bell={bell} onClose={() => setOpen(false)} />;
  // Focus the panel, not its first button: a ring on a button read as if it
  // were chosen. Tab still moves through everything from here.
  const focusPanel = (event: Event) => {
    event.preventDefault();
    (event.currentTarget as HTMLElement | null)?.focus();
  };

  if (isMobile) {
    return (
      // A bottom sheet (#198): swipe it down to close; the list scrolls first.
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <DrawerContent onOpenAutoFocus={focusPanel} className="max-h-[85dvh] pb-[env(safe-area-inset-bottom)]">
          <div className="min-h-0 overflow-y-auto">{panel}</div>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="end"
        onOpenAutoFocus={focusPanel}
        className="max-h-[min(36rem,80vh)] w-[24rem] overflow-y-auto p-0 outline-hidden"
      >
        {panel}
      </PopoverContent>
    </Popover>
  );
}

function Panel({ bell, onClose }: { bell: Bell; onClose: () => void }) {
  const { t } = useLanguage();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [confirmClear, setConfirmClear] = useState(false);
  const fresh = bell.items.filter((n) => !n.read_at).slice(0, PER_GROUP);
  const earlier = bell.items.filter((n) => n.read_at).slice(0, PER_GROUP);
  const Title = isMobile ? DrawerTitle : "h2";
  const Hint = isMobile ? DrawerDescription : "p";

  const open = (n: AppNotification) => {
    if (!n.read_at) bell.markRead([n.id]);
    onClose();
  };

  return (
    <div>
      <div className="flex items-start gap-2 border-b p-4 pr-2">
        <div className="min-w-0 flex-1">
          <Title className="text-base font-semibold text-foreground">{t("notifications.title")}</Title>
          <Hint className="mt-0.5 text-sm text-muted-foreground">{t("notifications.hint")}</Hint>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" className={iconButton} aria-label={t("notifications.options")}>
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem disabled={bell.unread === 0} onSelect={() => bell.markRead()}>
              <CheckCheck className="mr-2 h-4 w-4" aria-hidden />
              {t("notifications.markAll")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={bell.items.length === 0}
              onSelect={() => setConfirmClear(true)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="mr-2 h-4 w-4" aria-hidden />
              {t("notifications.clearAll")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                onClose();
                navigate("/settings#reminders");
              }}
            >
              <Settings className="mr-2 h-4 w-4" aria-hidden />
              {t("notifications.settings")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button size="icon" variant="ghost" className={iconButton} aria-label={t("notifications.close")} onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      {bell.isLoading ? (
        <ul className="space-y-1 p-2" aria-busy>
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex gap-3 p-2">
              <Skeleton className="h-9 w-9 rounded-lg" />
              <span className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-full" />
              </span>
            </li>
          ))}
        </ul>
      ) : bell.isError ? (
        <div className="space-y-3 p-6 text-center">
          <p className="text-sm text-muted-foreground">{t("notifications.error")}</p>
          <Button size="sm" variant="outline" onClick={() => bell.refetch()}>
            {t("notifications.retry")}
          </Button>
        </div>
      ) : bell.items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 p-6 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <BellOff className="h-5 w-5" aria-hidden />
          </span>
          <p className="font-medium">{t("notifications.empty")}</p>
          <p className="text-sm text-muted-foreground">{t("notifications.emptyHint")}</p>
          <Button asChild size="sm">
            <Link to="/settings#reminders" onClick={onClose}>
              {t("notifications.emptyAction")}
            </Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-1 p-2">
          <Group
            title={t("notifications.new")}
            items={fresh}
            bell={bell}
            onOpen={open}
            action={
              <Button size="sm" variant="ghost" className="h-7 px-2 text-primary" onClick={() => bell.markRead()}>
                {t("notifications.markAll")}
              </Button>
            }
          />
          <Group title={t("notifications.earlier")} items={earlier} bell={bell} onOpen={open} />
        </div>
      )}

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("notifications.clearTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("notifications.clearDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={() => bell.clearAll()}>
              {t("notifications.clearConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Group({
  title,
  items,
  bell,
  onOpen,
  action,
}: {
  title: string;
  items: AppNotification[];
  bell: Bell;
  onOpen: (n: AppNotification) => void;
  action?: ReactNode;
}) {
  const { t, language } = useLanguage();
  if (items.length === 0) return null;
  return (
    <section aria-label={title}>
      <div className="flex min-h-9 items-center justify-between gap-2 px-2 pt-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        {action}
      </div>
      <ul>
        {items.map((n) => {
          const { icon: Icon, chip } = ICONS[n.type] ?? ICONS.daily_reminder;
          const { title: heading, body } = notificationText(n, t);
          return (
            <li key={n.id} className="flex items-start gap-1 rounded-lg transition-colors hover:bg-muted/60">
              <Link
                to={n.url}
                onClick={() => onOpen(n)}
                className="flex min-w-0 flex-1 items-start gap-3 rounded-lg p-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", chip)}>
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-start gap-2">
                    <span className={cn("min-w-0 flex-1 text-sm", !n.read_at && "font-semibold")}>{heading}</span>
                    {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">{body}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {relativeTime(n.created_at, dateLocales[language])}
                  </span>
                </span>
              </Link>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className={cn(iconButton, "mr-1 mt-2")}
                    aria-label={fill(t("notifications.itemOptions"), { title: heading })}
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {n.read_at ? (
                    <DropdownMenuItem onSelect={() => bell.markUnread([n.id])}>
                      <Mail className="mr-2 h-4 w-4" aria-hidden />
                      {t("notifications.markUnread")}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onSelect={() => bell.markRead([n.id])}>
                      <MailOpen className="mr-2 h-4 w-4" aria-hidden />
                      {t("notifications.markRead")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => bell.remove(n.id)} className="text-destructive focus:text-destructive">
                    <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                    {t("notifications.remove")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
