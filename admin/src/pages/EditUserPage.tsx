import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { EditUserForm } from "@/components/EditUserForm";

/**
 * DS v3 edit-user shell: a header Card (title + stone back link) and the
 * form itself, which renders its own profile / role-status / subscription
 * section Cards. Wire lives in `EditUserForm` — this page adds no API.
 */
export default function EditUserPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
            ویرایش کاربر
          </h2>
          <Link
            to="/users"
            className="inline-flex items-center gap-1 text-sm text-stone-500 dark:text-stone-400 hover:text-ember-600 dark:hover:text-ember-100 transition-colors motion-reduce:transition-none"
          >
            <ArrowRight size={18} />
            بازگشت
          </Link>
        </div>
      </div>
      <EditUserForm />
    </div>
  );
}
