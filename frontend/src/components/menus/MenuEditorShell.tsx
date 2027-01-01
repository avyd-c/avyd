"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight } from "lucide-react";

interface MenuEditorShellProps {
  title: string;
  /** Small context line under the title (e.g. the item's category). */
  breadcrumb?: string;
  /** Back button label. Defaults to «بازگشت». */
  backLabel?: string;
  /** Back request; the owner decides whether dirty edits need a confirm. */
  onBack: () => void;
  /** Sticky footer rendered under the scrollable body (save bar slot). */
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Full-page editor surface for one menu row (item / recipe), portalled to
 * `<body>` like `Modal` so the dashboard's stacked scroll column cannot clip
 * it. The shell owns only chrome — header, scroll body, optional footer and
 * the Escape key — while the embedded form owns dirty state and asks before
 * it lets `onBack` through.
 *
 * No entrance animation on purpose: this replaces a modal the owner already
 * knows, and motion here would only delay the first field.
 */
export function MenuEditorShell({
  title,
  breadcrumb,
  backLabel = "بازگشت",
  onBack,
  footer,
  children,
}: MenuEditorShellProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A stacked `Modal` (ConfirmDialog, gallery picker) owns keys while
      // it is open — this shell is the only other `aria-modal` surface, so a
      // second one on screen means the dialog above is in charge (its own
      // trap + Escape), and the shell must stay out of both.
      if (document.querySelectorAll('[aria-modal="true"]').length > 1) return;
      if (event.key === "Tab") {
        // aria-modal promises focus stays inside; the dashboard behind the
        // overlay is one Tab away without the trap (Modal.tsx pattern).
        const root = dialogRef.current;
        if (!root) return;
        const focusable = Array.from(
          root.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !root.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !root.contains(active))) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.key !== "Escape") return;
      onBackRef.current();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-40 flex flex-col bg-sand-50 dark:bg-night-900"
    >
      <header className="shrink-0 border-b border-stone-200 bg-cream-50 dark:border-white/10 dark:bg-night-800">
        <div className="mx-auto w-full max-w-2xl px-4 py-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-2 text-sm font-medium text-stone-700 transition hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:text-stone-200 dark:hover:bg-white/10"
            >
              <ArrowRight size={16} aria-hidden="true" />
              {backLabel}
            </button>
            <h2
              ref={titleRef}
              tabIndex={-1}
              className="min-w-0 flex-1 truncate text-base font-bold text-stone-900 focus:outline-none dark:text-stone-100"
            >
              {title}
            </h2>
          </div>
          {breadcrumb && (
            <p className="truncate ps-2 text-xs text-stone-500 dark:text-stone-400">
              {breadcrumb}
            </p>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-4 py-4">{children}</div>
      </div>

      {footer && (
        <footer className="shrink-0 border-t border-stone-200 bg-cream-50 dark:border-white/10 dark:bg-night-800">
          <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        </footer>
      )}
    </div>,
    document.body
  );
}
