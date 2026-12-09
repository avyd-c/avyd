import { cn } from "@/libs/utils";
import { badgeToneClasses, type DsTone } from "@/libs/ds";
import type { ReactNode } from "react";

interface BadgeProps {
  children: ReactNode;
  tone?: DsTone;
  className?: string;
}

/** DS v3-foundation Badge — tone comes from `badgeToneClasses` (single source). */
export function Badge({ children, tone = "neutral", className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
        badgeToneClasses[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
