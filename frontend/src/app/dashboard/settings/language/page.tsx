"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAppSelector } from "@/store/hooks";
import { isEmployeeRole } from "@/store/user/role";

export default function LanguageSettingsPage() {
  const router = useRouter();
  const role = useAppSelector((state) => state.user.user?.role);

  useEffect(() => {
    router.replace(
      isEmployeeRole(role)
        ? "/dashboard/settings/appearance"
        : "/dashboard/settings/profile"
    );
  }, [router, role]);

  return <div></div>;
}
