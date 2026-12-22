// The logo and "guru." name, the same in the app's top bar and on the pages
// outside it (sign-in, onboarding, install, privacy, terms).
import { Link } from "react-router";
import { cn } from "@/lib/utils";

export function Wordmark({ to = "/", className }: { to?: string; className?: string }) {
  return (
    <Link
      to={to}
      className={cn(
        "flex shrink-0 items-center gap-1.5 rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <img src="/logos/logo.webp" alt="" className="h-8 w-auto" decoding="async" />
      <span className="font-alfa-slab text-xl text-brand">guru.</span>
    </Link>
  );
}
