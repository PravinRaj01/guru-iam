import { useRef, useState, memo, type PointerEvent } from "react";
import { MessageCircle, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useChatHead } from "@/contexts/ChatHeadContext";

/** Space the phone dock takes under the page (its height, padding and gap). */
const DOCK = 76;

/**
 * Keeps the 56 px head between the top bar and, on phones, the dock, with
 * 16 px to spare, so a position saved on a bigger screen can't hide it.
 */
const clampY = (y: number) => {
  const bottomReserve = window.innerWidth < 768 ? 56 + DOCK + 16 : 56 + 16;
  return Math.max(72, Math.min(window.innerHeight - bottomReserve, y));
};

/** A press that moves less than this is a tap, not a drag. */
const DRAG_THRESHOLD = 5;

/**
 * The AI coach's floating button (#154). It starts in the bottom corner, above
 * the phone dock, and can be dragged anywhere with touch, mouse or pen; it
 * snaps to the nearer side and remembers where it was left.
 */
const FloatingChatHead = memo(() => {
  const { isEnabled, isOpen, unreadCount, position, openChat, setPosition } = useChatHead();
  const [drag, setDrag] = useState<{ y: number; side: "left" | "right" } | null>(null);
  const start = useRef<{ x: number; y: number; offsetY: number } | null>(null);
  const latest = useRef<{ y: number; side: "left" | "right" } | null>(null);
  const moved = useRef(false);

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    start.current = { x: e.clientX, y: e.clientY, offsetY: e.clientY - rect.top };
    moved.current = false;
    // Keeps the moves coming if the pointer outruns the button. Can throw for a
    // pointer the browser no longer tracks; the drag works without it.
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* no capture */
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const s = start.current;
    if (!s) return;
    if (!moved.current && Math.abs(e.clientX - s.x) <= DRAG_THRESHOLD && Math.abs(e.clientY - s.y) <= DRAG_THRESHOLD) return;
    moved.current = true;
    latest.current = { y: clampY(e.clientY - s.offsetY), side: e.clientX < window.innerWidth / 2 ? "left" : "right" };
    setDrag(latest.current);
  };

  const onPointerUp = () => {
    start.current = null;
    if (moved.current && latest.current) setPosition({ x: 0, ...latest.current });
    latest.current = null;
    setDrag(null);
  };

  // Taps and keyboard presses open the chat; the click that ends a drag doesn't.
  const onClick = () => {
    if (moved.current) {
      moved.current = false;
      return;
    }
    openChat();
  };

  if (!isEnabled || isOpen) return null;

  const y = drag?.y ?? position.y;
  const side = drag?.side ?? position.side;

  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={onClick}
      className={cn(
        "fixed z-50 flex h-14 w-14 touch-none select-none items-center justify-center rounded-full",
        "bg-gradient-primary shadow-raised hover:scale-110",
        drag ? "scale-110 cursor-grabbing opacity-90" : "cursor-grab",
        side === "right" ? "right-4" : "left-4",
        // Not dragged yet: the usual corner, above the phone dock.
        y === null && "bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] md:bottom-6",
      )}
      style={{
        top: y === null ? undefined : `${clampY(y)}px`,
        transition: drag ? "none" : "top 0.2s ease-out, transform 0.2s ease-out",
      }}
      aria-label="Open AI Coach chat"
    >
      {unreadCount > 0 ? (
        <Sparkles className="h-6 w-6 animate-pulse text-primary-foreground" aria-hidden />
      ) : (
        <MessageCircle className="h-6 w-6 text-primary-foreground" aria-hidden />
      )}

      {unreadCount > 0 && (
        <Badge className="absolute -right-1 -top-1 flex h-5 min-w-5 animate-pulse items-center justify-center rounded-full bg-destructive p-0 text-xs">
          {unreadCount > 9 ? "9+" : unreadCount}
        </Badge>
      )}
    </button>
  );
});

FloatingChatHead.displayName = "FloatingChatHead";

export default FloatingChatHead;
