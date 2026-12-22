// A loading line that changes every couple of seconds (#157), so a wait reads
// like someone thinking rather than a machine working. Screen readers hear one
// steady status instead of every change.
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface RotatingStatusProps {
  /** The lines to cycle through, in order. */
  lines: readonly string[];
  /** What a screen reader hears, once. */
  label: string;
  intervalMs?: number;
  className?: string;
}

export function RotatingStatus({ lines, label, intervalMs = 2200, className }: RotatingStatusProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (lines.length < 2) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % lines.length), intervalMs);
    return () => window.clearInterval(timer);
  }, [lines.length, intervalMs]);

  return (
    <span role="status" className={className}>
      <span className="sr-only">{label}</span>
      {/* key restarts the fade for each new line; no fade with reduced motion. */}
      <span key={index} aria-hidden className={cn("inline-block animate-fade-in motion-reduce:animate-none")}>
        {lines[index]}
      </span>
    </span>
  );
}
