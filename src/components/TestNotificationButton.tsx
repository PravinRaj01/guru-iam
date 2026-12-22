import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Bell, Loader2, CheckCircle2, XCircle, Timer } from "lucide-react";
import { apiClient } from "@/services/apiClient";
import { useToast } from "@/hooks/use-toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";

type Status = "idle" | "sending" | "waiting" | "sent" | "error";

// The server waits this long before sending, so the notification can arrive
// while the app is in the background. Longer waits don't fit in one request.
const DELAY_SECONDS = 30;

export const TestNotificationButton = () => {
  const [status, setStatus] = useState<Status>("idle");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const countdown = useRef<number | undefined>(undefined);
  const reset = useRef<number | undefined>(undefined);
  const { toast } = useToast();

  useEffect(
    () => () => {
      window.clearInterval(countdown.current);
      window.clearTimeout(reset.current);
    },
    [],
  );

  const backToIdleIn = (ms: number) => {
    window.clearTimeout(reset.current);
    reset.current = window.setTimeout(() => setStatus("idle"), ms);
  };

  const sendTest = async (delaySeconds: 0 | typeof DELAY_SECONDS) => {
    window.clearTimeout(reset.current);
    if (delaySeconds) {
      // Shown from the start: the request only comes back once it's sent.
      setSecondsLeft(delaySeconds);
      setStatus("waiting");
      countdown.current = window.setInterval(
        () => setSecondsLeft((s) => Math.max(s - 1, 0)),
        1000,
      );
    } else {
      setStatus("sending");
    }
    try {
      await apiClient.post("/push/test", { delay_seconds: delaySeconds });
      setStatus("sent");
      toast({
        title: "Test sent",
        description: "It should show up in your notifications in a few seconds.",
      });
      backToIdleIn(5000);
    } catch (err) {
      console.error("[TestNotification]", err);
      setStatus("error");
      toast({
        title: "Couldn't send the test",
        description: err instanceof Error ? err.message : "Something went wrong.",
        variant: "destructive",
      });
      backToIdleIn(4000);
    } finally {
      window.clearInterval(countdown.current);
    }
  };

  if (status === "sending") {
    return (
      <Button variant="outline" className="w-full" disabled>
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Sending…
      </Button>
    );
  }

  if (status === "waiting") {
    return (
      <div className="space-y-2">
        <Button variant="outline" className="w-full" disabled>
          <Timer className="mr-2 h-4 w-4 animate-pulse text-primary" />
          {secondsLeft > 0 ? `Sending in ${secondsLeft} s` : "Sending now…"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Lock your phone or switch apps to see it arrive in the background.
        </p>
      </div>
    );
  }

  if (status === "sent") {
    return (
      <Button variant="outline" className="w-full" disabled>
        <CheckCircle2 className="mr-2 h-4 w-4 text-primary" />
        Sent. Check your notifications
      </Button>
    );
  }

  if (status === "error") {
    return (
      <Button variant="outline" className="w-full" onClick={() => sendTest(0)}>
        <XCircle className="mr-2 h-4 w-4 text-destructive" />
        Didn't send. Tap to try again
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="w-full">
          <Bell className="mr-2 h-4 w-4" />
          Send Test Notification
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-64">
        <DropdownMenuLabel className="text-xs text-muted-foreground">
          Choose when to send
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => sendTest(0)}>
          <Bell className="mr-2 h-4 w-4" />
          Send now
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => sendTest(DELAY_SECONDS)} className="items-start">
          <Timer className="mr-2 mt-0.5 h-4 w-4" />
          <div>
            <p>Send in {DELAY_SECONDS} seconds</p>
            <p className="text-xs text-muted-foreground">
              Checks it arrives while the app is in the background
            </p>
          </div>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
