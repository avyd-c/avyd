// components/ui/badge.tsx

import { cn } from "@/libs/utils";
import type { ReactNode } from "react";
import { badgeToneClasses, type DsTone } from "@/libs/ds";

interface BadgeProps {
  children: ReactNode;
  className?: string;
  tone?: DsTone;
}

export function Badge({ children, className = "", tone = "neutral" }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
        badgeToneClasses[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
