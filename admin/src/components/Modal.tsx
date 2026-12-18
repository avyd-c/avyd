import { useEffect, useRef, useId, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { FOCUSABLE_SELECTOR, trapTabIndex } from "@/libs/focus-trap";
import { cn } from "@/libs/utils";

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  maxWidth?: "max-w-md" | "max-w-lg" | "max-w-xl" | "max-w-2xl";
  closeOnOverlayClick?: boolean;
  /**
   * When false the dialog cannot be dismissed by Escape, the overlay or the
   * close button, e.g. while a destructive request is still in flight.
   */
  canClose?: boolean;
  labelledBy?: string;
}

/**
 * DS v3-foundation Modal — accessible dialog in a portal. ESC closes the
 * innermost layer (an inner widget that already handled the key wins),
 * overlay click closes (opt-out via prop), body scroll locked while open.
 * Focus is trapped inside the visible dialog and restored to the previously
 * focused element on close; `canClose={false}` locks every dismissal path.
 */
export default function Modal({
  isOpen,
  onClose,
  title,
  children,
  maxWidth = "max-w-md",
  closeOnOverlayClick = true,
  canClose = true,
  labelledBy,
}: ModalProps) {
  const autoId = useId();
  const titleId = labelledBy ?? autoId;
  const containerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const canCloseRef = useRef(canClose);
  canCloseRef.current = canClose;

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // An inner widget (e.g. the MultiSelect dropdown) may have already
        // handled Escape; only the innermost layer closes.
        if (!e.defaultPrevented && canCloseRef.current) onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.getClientRects().length > 0);
      const next = trapTabIndex({
        count: focusable.length,
        activeIndex: focusable.indexOf(document.activeElement as HTMLElement),
        shiftKey: e.shiftKey,
      });
      if (next === null) {
        // Every control is locked: keep Tab on the dialog itself.
        if (focusable.length === 0) {
          e.preventDefault();
          container.focus();
        }
        return;
      }
      e.preventDefault();
      focusable[next]?.focus();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (closeRef.current && !closeRef.current.disabled)
      closeRef.current.focus();
    else containerRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus?.();
    };
  }, [isOpen]);

  if (!isOpen) return null;
  if (typeof document === "undefined") return null;

  const onOverlayClick = (e: MouseEvent<HTMLDivElement>) => {
    if (canClose && closeOnOverlayClick && e.target === e.currentTarget)
      onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onOverlayClick}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        className={cn(
          "relative w-full rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-xl p-6 focus:outline-none",
          "max-h-[90vh] overflow-y-auto",
          maxWidth,
        )}
      >
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          disabled={!canClose}
          aria-label="بستن"
          className="absolute end-3 top-3 p-1 rounded-lg text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          <X size={18} />
        </button>
        <h3
          id={titleId}
          className="mb-4 text-lg font-semibold text-stone-900 dark:text-stone-100 pe-8"
        >
          {title}
        </h3>
        {children}
      </div>
    </div>,
    document.body,
  );
}
