import { Routes, Route, Navigate } from "react-router-dom";
import { FileText, LayoutDashboard, Settings } from "lucide-react";
import ToastContainer from "@/components/ToastContainer";
import RequireAuth from "@/components/RequireAuth";
import AdminLayout from "@/components/admin/AdminLayout";
import UsersPage from "./pages/UsersPage";
import EditUserPage from "./pages/EditUserPage";
import PlansPage from "./pages/PlansPage";
import CouponsPage from "./pages/CouponsPage";
import SubscriptionsPage from "./pages/SubscriptionsPage";
import LoginPage from "./pages/LoginPage";
import PlaceholderPage from "./pages/PlaceholderPage";
import AnalyticsPage from "./pages/AnalyticsPage";
import AuditPage from "./pages/AuditPage";
import AssistantMetricsPage from "./pages/AssistantMetricsPage";

/**
 * Routes mirror frontend/src/app/dashboard/admin/* so migration is 1:1.
 * users/plans/subscriptions/coupons/analytics/audit are wired; dashboard is an
 * overview of links, content/settings stay clean placeholders until a
 * backend scope lands (see docs/TODO.md phase 2). /login is public;
 * every other route sits behind the admin role guard.
 */
export default function App() {
  return (
    <>
      <ToastContainer />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <RequireAuth>
              <AdminLayout />
            </RequireAuth>
          }
        >
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route
            path="/dashboard"
            element={
              <PlaceholderPage
                title="داشبورد"
                description="نمای کلی پنل مدیریت آوید. آمار زنده در بخش گزارش‌ها است؛ از این‌جا به هر بخش بروید."
                icon={LayoutDashboard}
              />
            }
          />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/users/:id" element={<EditUserPage />} />
          <Route path="/subscriptions" element={<SubscriptionsPage />} />
          <Route path="/plans" element={<PlansPage />} />
          <Route path="/coupons" element={<CouponsPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/assistant-metrics" element={<AssistantMetricsPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route
            path="/content"
            element={
              <PlaceholderPage
                title="مدیریت محتوا"
                description="بک‌اند مستقلی برای محتوای سراسری وجود ندارد؛ مدیای فعلی فروشنده‌محور است. وقتی اسکاپ محتوا مشخص شد، این بخش با فرم واقعی ساخته می‌شود — بدون ماک و عدد نمایشی."
                icon={FileText}
              />
            }
          />
          <Route
            path="/settings"
            element={
              <PlaceholderPage
                title="تنظیمات سیستم"
                description="تنظیمات سراسری هنوز API ندارد. وقتی contract بک‌اند مشخص شد، این بخش با فرم واقعی و ذخیره‌سازی واقعی ساخته می‌شود — بدون ذخیره فیک."
                icon={Settings}
              />
            }
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </>
  );
}
