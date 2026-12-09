"use client";
import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import {
  MenuDraft,
  isDraftDirty,
  isHeaderDirty,
} from "@/features/menu/editor-draft";

interface DraftSaveBarProps {
  /**
   * Subscribe to the header form's values. The page hands over its own
   * subscription rather than the form itself so this component needs no
   * react-hook-form types, and so a keystroke in the name box repaints only
   * the note and the button — never the category list, which does not depend
   * on a keystroke.
   *
   * Returns the unsubscribe.
   */
  subscribe: (onChange: (values: unknown) => void) => () => void;
  draft: MenuDraft | null;
  baseline: MenuDraft | null;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}

/**
 * The page's one save control, plus the unsaved-changes note beside it.
 *
 * The whole menu — header, categories, items — leaves in the single action
 * this button starts, so it is the only one on the page: there is nothing for
 * a second button to do that this one does not already do.
 */
export default function DraftSaveBar({
  subscribe,
  draft,
  baseline,
  saving,
  onSave,
  onDiscard,
}: DraftSaveBarProps) {
  const [header, setHeader] = useState<unknown>(null);

  useEffect(() => {
    const unsubscribe = subscribe((values) => setHeader(values));
    return unsubscribe;
  }, [subscribe]);

  const dirty =
    draft && baseline
      ? isDraftDirty(draft, baseline) || isHeaderDirty(header, draft)
      : false;

  return (
    <Card className="sticky top-3 z-20 flex flex-wrap items-center gap-3 p-4">
      {dirty && !saving && (
        <>
          <Badge tone="neutral">تغییرات ذخیره‌نشده دارید</Badge>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onDiscard}
            disabled={saving}
          >
            لغو تغییرات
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
