"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { isInternalHref, resolveLeaveChoice } from "./unsaved-guard";
import type { LeaveIntent } from "./unsaved-guard";

interface UseUnsavedGuardOptions {
  /** Are there edits the server does not hold yet? */
  dirty: boolean;
  /** Throw the unsaved edits away in place (the page re-baselines). */
  onDiscard: () => void;
}

export interface UnsavedGuard {
  /** The leave the owner asked for and has not answered yet. */
  intent: LeaveIntent | null;
  /** Guarded push: asks first when there is unsaved work. */
  requestLeave: (href: string) => void;
  /** Guarded «لغو تغییرات»: asks before discarding. */
  requestDiscard: () => void;
  stay: () => void;
  discard: () => void;
}

/**
 * Warn before unsaved edits are lost (issue #116).
 *
 * Three exits have to be covered, and each needs a different hook:
 *
 * - tab close / reload / external navigation → `beforeunload`;
 * - internal links → the App Router has no navigation event, so a
 *   capture-phase click on `a[href]` is the hook. Next's `Link` checks
 *   `defaultPrevented`, so preventing the click stops the navigation and the
 *   confirmed dialog pushes the same `href` instead;
 * - browser back/forward → `popstate` cannot be cancelled, so it is caught in
 *   the capture phase, the current entry is restored and the dialog asks.
 *
 * The decisions themselves live in `unsaved-guard.ts`; this hook only wires
 * them to the browser and holds the pending intent.
 */
export function useUnsavedGuard({
  dirty,
  onDiscard,
}: UseUnsavedGuardOptions): UnsavedGuard {
  const router = useRouter();
  const pathname = usePathname();
  const [intent, setIntent] = useState<LeaveIntent | null>(null);

  // Hard leaves (reload, tab close, external navigation).
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Chrome still requires returnValue to be set to show its prompt.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // In-app route changes through a link.
  useEffect(() => {
    if (!dirty) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!isInternalHref(href, pathname)) return;
      event.preventDefault();
      setIntent({ kind: "navigate", href });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty, pathname]);

  // Browser back/forward.
  useEffect(() => {
    if (!dirty) return;
    const restoreTo =
      window.location.pathname +
      window.location.search +
      window.location.hash;
    const savedState = window.history.state;
    const onPopState = (event: PopStateEvent) => {
      const target =
        window.location.pathname +
        window.location.search +
        window.location.hash;
      if (target === restoreTo) return;
      event.stopImmediatePropagation();
      window.history.pushState(savedState, "", restoreTo);
      setIntent({ kind: "navigate", href: target });
    };
    window.addEventListener("popstate", onPopState, true);
    return () => window.removeEventListener("popstate", onPopState, true);
  }, [dirty]);

  const requestLeave = useCallback(
    (href: string) => {
      if (!dirty) {
        router.push(href);
        return;
      }
      setIntent({ kind: "navigate", href });
    },
    [dirty, router]
  );

  const requestDiscard = useCallback(() => {
    if (!dirty) {
      onDiscard();
      return;
    }
    setIntent({ kind: "discard" });
  }, [dirty, onDiscard]);

  const stay = useCallback(() => setIntent(null), []);

  const discard = useCallback(() => {
    const action = resolveLeaveChoice(intent, "discard");
    setIntent(null);
    if (action.kind === "navigate") router.push(action.href);
    else if (action.kind === "discard") onDiscard();
  }, [intent, onDiscard, router]);

  return { intent, requestLeave, requestDiscard, stay, discard };
}
