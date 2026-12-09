// components/ui/card.tsx

import { cn } from "@/libs/utils";
import { ReactNode } from "react";

interface CardProps {
  children: ReactNode;
  className?: string;
  /**
   * `false` drops the default `p-6` so a caller can supply its own padding
   * without two same-property utilities fighting in the stylesheet (`cn` is a
   * plain join, not a Tailwind merge).
   */
  padded?: boolean;
}

export function Card({ children, className, padded = true }: CardProps) {
  return (
    <div
      className={cn(
        "rounded-2xl bg-cream-50 dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm",
        padded ? "p-6" : "p-0",
        className
      )}
    >
      {children}
    </div>
  );
}

export function CardContent({ children, className }: CardProps) {
  return <div className={cn("p-4", className)}>{children}</div>;
}
