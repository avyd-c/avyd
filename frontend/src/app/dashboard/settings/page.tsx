"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAppSelector } from "@/store/hooks";
import { isEmployeeRole } from "@/store/user/role";

export default function SettingsPage() {
  const router = useRouter();
  const role = useAppSelector((state) => state.user.user?.role);

  useEffect(() => {
    // Wait for the role instead of defaulting a loading session to the
    // profile page: Auth already gates this tree until the user is loaded,
    // so the empty render below stays the no-flash state until then.
    if (!role) return;
    router.replace(
      role === "admin"
        ? "/dashboard/settings/profile"
        : isEmployeeRole(role)
          ? "/dashboard/pos"
          : "/dashboard"
    );
  }, [router, role]);

  return <div></div>;
}
