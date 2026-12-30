"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAppSelector } from "@/store/hooks";
import { isEmployeeRole } from "@/store/user/role";

/**
 * Owner/admin settings pages (profile, security, billing, loyalty) are not
 * for employee sessions: send them to the employee-accessible appearance page
 * instead of rendering owner-only content.
 */
export default function OwnerOnlySettings({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const role = useAppSelector((state) => state.user.user?.role);
  const isEmployee = isEmployeeRole(role);

  useEffect(() => {
    if (isEmployee) router.replace("/dashboard/settings/appearance");
  }, [isEmployee, router]);

  if (isEmployee) return null;
  return <>{children}</>;
}
