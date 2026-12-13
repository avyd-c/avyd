import type { ReactNode } from "react";
import Modal from "@/components/Modal";
import {
  actionLabel,
  formatAuditDate,
  prettyDetails,
  targetLabel,
  type AuditLog,
} from "@/libs/audit";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-stone-100 py-2 last:border-0 dark:border-white/5">
      <span className="text-xs text-stone-500 dark:text-stone-400">
        {label}
      </span>
      <div className="break-all text-sm text-stone-900 dark:text-stone-100">
        {children}
      </div>
    </div>
  );
}

/** Opaque ids/codes read left-to-right even inside the RTL panel. */
function Mono({ children }: { children: ReactNode }) {
  return (
    <code
      dir="ltr"
      className="block font-mono text-xs text-stone-600 dark:text-stone-300"
    >
      {children}
    </code>
  );
}

interface AuditDetailModalProps {
  /** The row to inspect; `null` keeps the modal closed. */
  log: AuditLog | null;
  onClose: () => void;
}

/**
 * Read-only detail of one audit row. Fields the backend stores but does not
 * return yet (`source`, `requestId`, `conversationId`) render «—» instead of a
 * guessed value.
 */
export default function AuditDetailModal({
  log,
  onClose,
}: AuditDetailModalProps) {
  return (
    <Modal
      isOpen={!!log}
      onClose={onClose}
      title="جزئیات رویداد حسابرسی"
      maxWidth="max-w-2xl"
    >
      {log && (
        <div className="-mt-2">
          <Field label="اقدام">
            <span>{actionLabel(log.action)}</span>
            <Mono>{log.action}</Mono>
          </Field>

          <Field label="هدف">
            <span>{targetLabel(log.targetType)}</span>
            <Mono>
              {log.targetType} · {log.targetId}
            </Mono>
          </Field>

          <Field label="عامل (ادمین)">
            <Mono>{log.actorId || "—"}</Mono>
          </Field>

          <Field label="کسب‌وکار">
            <Mono>{log.ownerId || "—"}</Mono>
          </Field>

          <Field label="منبع">
            <Mono>{log.source || "—"}</Mono>
          </Field>

          <Field label="شناسه درخواست">
            <Mono>{log.requestId || "—"}</Mono>
          </Field>

          <Field label="شناسه گفتگو">
            <Mono>{log.conversationId || "—"}</Mono>
          </Field>

          <Field label="شناسه رویداد">
            <Mono>{log.id}</Mono>
          </Field>

          <Field label="زمان ثبت">
            <span>{formatAuditDate(log.createdAt)}</span>
          </Field>

          <Field label="جزئیات">
            <pre
              dir="ltr"
              className="overflow-x-auto rounded-lg bg-stone-100 p-3 font-mono text-xs text-stone-700 dark:bg-night-900 dark:text-stone-300"
            >
              {prettyDetails(log.details)}
            </pre>
          </Field>
        </div>
      )}
    </Modal>
  );
}
