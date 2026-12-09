"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAppSelector } from "@/store/hooks";
import { authCtaTarget } from "@/features/auth/cta";

interface AuthCtaLinkProps {
  /** Label used while signed out, e.g. «شروع رایگان». */
  label: string;
  className?: string;
  /** Trailing icon or decoration rendered after the label. */
  children?: ReactNode;
}

/**
 * A public marketing CTA. Signed out it keeps the caller's copy and points at
 * `/login`; signed in the same pill becomes a single «داشبورد من» link to
 * `/dashboard`, so an authenticated owner is never offered a login form again.
 * Session state comes from Redux (`state.auth`), never a local flag or cookie.
 */
export default function AuthCtaLink({
  label,
  className,
  children,
}: AuthCtaLinkProps) {
  const isAuthenticated = useAppSelector((state) => state.auth.isAuthenticated);
  const target = authCtaTarget(isAuthenticated);

  return (
    <Link href={target.href} className={className}>
      {isAuthenticated ? target.label : label}
      {children}
    </Link>
  );
}
