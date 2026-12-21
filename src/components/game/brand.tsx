import { Link } from "@tanstack/react-router";

import { cn } from "@/lib/utils";

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 52 32" fill="none" className={cn("h-5 w-auto", className)} aria-hidden="true">
      <circle cx="16" cy="16" r="14" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="36" cy="16" r="14" stroke="currentColor" strokeWidth="1.5" opacity="0.55" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn("inline-flex items-center gap-3", className)}>
      <Mark />
      <span className="eyebrow">The Art of Knowing</span>
    </Link>
  );
}
