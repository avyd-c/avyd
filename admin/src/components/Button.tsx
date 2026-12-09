import { cn } from "@/libs/utils";
import { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonVariant = "default" | "outline" | "destructive";
type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  className?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/** DS v3-foundation Button — Ember brand actions, Ink/stone neutrals. */
export function Button({
  children,
  className = "",
  variant = "default",
  size = "md",
  ...props
}: ButtonProps) {
  const baseClasses =
    "inline-flex items-center justify-center rounded-xl font-medium transition-all active:scale-[0.97] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 disabled:opacity-50 cursor-pointer";

  const variantClasses: Record<ButtonVariant, string> = {
    default: "bg-ember-500 hover:bg-ember-600 text-white shadow-sm",
    outline:
      "border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-800 dark:text-stone-100 hover:border-ember-500",
    destructive: "bg-red-600 hover:bg-red-700 text-white",
  };

  const sizeClasses: Record<ButtonSize, string> = {
    sm: "px-4 py-1.5 text-sm",
    md: "px-5 py-2 text-base",
    lg: "px-6 py-3 text-lg",
  };

  return (
    <button
      className={cn(
        baseClasses,
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
