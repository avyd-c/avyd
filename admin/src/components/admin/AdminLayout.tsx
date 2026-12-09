import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import AdminHeader from "./AdminHeader";
import { ADMIN_LINKS } from "@/libs/admin-nav";

/**
 * DS v3 shell (admin): right sidebar column + header + scrolling content
 * column on the flat sand/night surface. Pages render through <Outlet/>;
 * the route guard lives in App.tsx (RequireAuth wraps this).
 */
export default function AdminLayout() {
  return (
    <div className="relative flex h-dvh overflow-hidden bg-sand-50 dark:bg-night-900">
      <div className="shrink-0 h-dvh z-30">
        <Sidebar links={ADMIN_LINKS} />
      </div>

      <div className="flex-1 min-w-0 flex flex-col min-h-0 h-dvh overflow-hidden relative z-10">
        <div className="shrink-0 z-20">
          <AdminHeader links={ADMIN_LINKS} />
        </div>
        <main className="flex-1 min-h-0 overflow-y-auto">
          <div className="p-3 sm:p-4 md:p-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
