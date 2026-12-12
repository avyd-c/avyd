"use client";
import { LogOut, Save } from "lucide-react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";

interface DraftSaveBarProps {
  /**
   * Unsaved edits exist. The page owns the decision (it also feeds the
   * leave guard), so the bar never recomputes it from a second subscription.
   */
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  /** Save the draft, then leave the editor. */
  onSaveAndExit: () => void;
  /** Ask before discarding: the bar never throws edits away on one click. */
  onRequestDiscard: () => void;
}

/**
 * The page's one save control, plus the unsaved-changes note beside it.
 *
 * The whole menu — header, categories, items — leaves in the single action
 * this button starts, so it is the only one on the page: there is nothing for
 * a second save button to do that this one does not already do. «ذخیره و خروج»
 * is the exception because it is a different intent: write, then leave.
 */
export default function DraftSaveBar({
  dirty,
  saving,
  onSave,
  onSaveAndExit,
  onRequestDiscard,
}: DraftSaveBarProps) {
  return (
    <Card className="sticky top-3 z-20 flex flex-wrap items-center gap-3 p-4">
      {dirty && !saving && (
        <>
          <Badge tone="neutral">تغییرات ذخیره‌نشده دارید</Badge>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRequestDiscard}
            disabled={saving}
          >
            لغو تغییرات
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSaveAndExit}
            disabled={saving}
            className="gap-2"
          >
            <LogOut size={16} />
            ذخیره و خروج
          </Button>
        </>
      )}
      <Button
        type="button"
        size="sm"
        onClick={onSave}
        disabled={saving || !dirty}
        className="me-auto gap-2"
      >
        <Save size={16} />
        {saving ? "لطفا صبر کنید..." : "ذخیره"}
      </Button>
    </Card>
  );
}
