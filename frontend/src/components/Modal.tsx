"use client";

import { useEffect, useRef, useId } from "react";
import type { MouseEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/libs/utils";
import { isTopModal, pushModal, removeModal } from "@/components/modal-stack";

/**
 * Open modals, oldest first. Module scope on purpose: every instance shares
 * one order, so only the topmost dialog owns Escape/backdrop (issue #109).
 */
let modalStack: string[] = [];

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  maxWidth?: "max-w-md" | "max-w-lg" | "max-w-xl" | "max-w-2xl";
  closeOnOverlayClick?: boolean;
  labelledBy?: string;
  /**
   * On a phone, draw the dialog as a bottom sheet: anchored to the bottom edge,
   * full width, taller, with a grab handle. Desktop keeps the centered card.
   * Used by the menu item/category forms, where a 90vh centered card puts the
   * keyboard over the fields.
   */
  mobileSheet?: boolean;
  /**
   * On a phone, fill the whole viewport (100dvh, square corners, safe-area
   * padding at the bottom) instead of a bottom sheet; from `sm` up it is the
   * usual centered card. Used by flows that are whole screens on mobile
   * (POS review/payment, order detail).
   */
  mobileFullPage?: boolean;
}

/**
 * Accessible, responsive modal rendered in a portal.
 * - `role="dialog"` + `aria-modal` + labelled title
 * - ESC closes, overlay click closes (opt-out via prop) — only for the
 *   topmost modal when several are stacked
 * - Locks body scroll while open, restores focus to the trigger on close
 * - Bounded height (`max-h-[90vh]`) with internal scroll — no page overflow
 * - Stacks above sidebar/headers: fixed inset-0 z-50
 */
export default function Modal({
  isOpen,
  onClose,
  title,
  children,
  maxWidth = "max-w-md",
  closeOnOverlayClick = true,
  labelledBy,
  mobileSheet = false,
  mobileFullPage = false,
}: ModalProps) {
  const autoId = useId();
  const titleId = labelledBy ?? autoId;
  const containerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const id = autoId;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    modalStack = pushModal(modalStack, id);
    const onKey = (e: KeyboardEvent) => {
      // A second Escape must close the dialog underneath, not both at once:
      // only the topmost instance reacts to the keyboard.
      if (!isTopModal(modalStack, id)) return;
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea, input:not([type="hidden"]), select, [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      const wasTop = isTopModal(modalStack, id);
      modalStack = removeModal(modalStack, id);
      document.body.style.overflow = prevOverflow;
      // Only the dialog that owned focus returns it to its trigger; closing
      // an underlying modal must not steal focus from the one above.
      if (wasTop) previousFocusRef.current?.focus?.();
    };
  }, [isOpen, autoId]);

  if (!isOpen) return null;
  if (typeof document === "undefined") return null;

  const onOverlayClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!closeOnOverlayClick || e.target !== e.currentTarget) return;
    if (!isTopModal(modalStack, autoId)) return;
    onClose();
  };

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex justify-center",
        mobileSheet || mobileFullPage
          ? "items-end sm:items-center p-0 sm:p-4"
          : "items-center p-4"
      )}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onOverlayClick}
    >
      <div
        ref={containerRef}
        className={cn(
          "relative w-full bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-xl overflow-y-auto",
          mobileFullPage
            ? "rounded-none sm:rounded-2xl max-h-[100dvh] sm:max-h-[90vh] h-[100dvh] sm:h-auto p-4 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6"
            : mobileSheet
              ? "rounded-t-2xl sm:rounded-2xl max-h-[92dvh] sm:max-h-[90vh] p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6"
              : "rounded-2xl max-h-[90vh] p-6",
          maxWidth
        )}
      >
        {mobileSheet && (
          <span
            aria-hidden="true"
            className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-stone-300 dark:bg-white/20 sm:hidden"
          />
        )}
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="بستن"
          className="absolute end-3 top-3 w-9 h-9 grid place-items-center rounded-lg text-stone-400 hover:text-stone-600 dark:text-stone-400 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer shrink-0"
        >
          <X size={18} />
        </button>
        <h3
          id={titleId}
          className="text-lg font-semibold text-stone-900 dark:text-stone-100 pe-12 mb-4"
        >
          {title}
        </h3>
        {children}
      </div>
    </div>,
    document.body
  );
}
