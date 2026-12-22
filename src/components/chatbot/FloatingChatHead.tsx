import { useEffect, useRef, useState, memo, type PointerEvent } from "react";
import { MessageCircle, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useChatHead } from "@/contexts/ChatHeadContext";

/** The head's size and its gap from the screen edge. */
const SIZE = 56;
const EDGE = 16;
/** Space the phone dock takes under the page (its height, padding and gap). */
const DOCK = 76;

/** The visible width, without a desktop scrollbar. */
const viewWidth = () => document.documentElement.clientWidth || window.innerWidth;

/**
 * Keeps the resting head between the top bar and, on phones, the dock, with
 * 16 px to spare, so a position saved on a bigger screen can't hide it.
 */
const clampY = (y: number) => {
  const bottomReserve = window.innerWidth < 768 ? SIZE + DOCK + EDGE : SIZE + EDGE;
  return Math.max(72, Math.min(window.innerHeight - bottomReserve, y));
};

/** While dragging, anywhere on screen with a small margin. */
const clampDrag = (x: number, y: number) => ({
  x: Math.max(8, Math.min(viewWidth() - SIZE - 8, x)),
  y: Math.max(8, Math.min(window.innerHeight - SIZE - 8, y)),
});

/** Where the head rests against a side. */
const restX = (side: "left" | "right") => (side === "right" ? viewWidth() - SIZE - EDGE : EDGE);

/** A press that moves less than this is a tap, not a drag. */
const DRAG_THRESHOLD = 5;

/**
 * The AI coach's floating button (#154, #158). It starts in the bottom corner,
 * above the phone dock. Dragged with touch, mouse or pen, it follows the
 * pointer anywhere; let go, it glides to the nearer side and remembers the
 * height it was left at.
 */
const FloatingChatHead = memo(() => {
  const { isEnabled, isOpen, unreadCount, position, openChat, setPosition } = useChatHead();
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const latest = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  // The resting spot depends on the screen width, so follow resizes.
  const [, setViewport] = useState(0);
  useEffect(() => {
    const onResize = () => setViewport((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    start.current = { x: e.clientX, y: e.clientY, offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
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
    latest.current = clampDrag(e.clientX - s.offsetX, e.clientY - s.offsetY);
    setDrag(latest.current);
  };

  const onPointerUp = () => {
    start.current = null;
    const last = latest.current;
    if (moved.current && last) {
      const side = last.x + SIZE / 2 < viewWidth() / 2 ? "left" : "right";
      setPosition({ x: 0, y: clampY(last.y), side });
    }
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

  // Never moved: the usual corner, set with CSS so it sits above the phone dock
  // and the safe area. Otherwise the `translate` property, so moving it is
  // smooth. Not `transform`: the hover `scale` is applied on top of a transform
  // and would scale the offset too, throwing the head sideways (#162).
  const inCorner = !drag && position.y === null;
  const at = drag ?? (position.y === null ? null : { x: restX(position.side), y: clampY(position.y) });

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
        "bg-gradient-primary shadow-raised will-change-[translate]",
        inCorner
          ? cn(position.side === "right" ? "right-4" : "left-4", "bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] md:bottom-6")
          : "left-0 top-0",
        drag
          ? "cursor-grabbing transition-[box-shadow,scale] duration-150"
          : // The glide back to a side: quick, with a soft settle; instant for reduced motion.
            "cursor-grab transition-[translate,scale] duration-500 ease-[cubic-bezier(0.22,1.2,0.36,1)] hover:scale-110 motion-reduce:transition-none",
        drag && "scale-110 shadow-2xl",
      )}
      style={at ? { translate: `${at.x}px ${at.y}px` } : undefined}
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
