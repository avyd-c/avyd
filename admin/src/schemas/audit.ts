import { z } from "zod";

/**
 * Filter form of the audit viewer (#207). The three fields map one-to-one to
 * the only filters `ListAuditLogsDto` declares: `action`, `actorId`, `ownerId`.
 * Nothing else is sent — the backend is `forbidNonWhitelisted`.
 */

/** Same UUID shape the backend's `@IsUUID('all')` accepts; empty = no filter. */
const UUID = z.uuid();

const uuidOrEmpty = (label: string) =>
  z
    .string()
    .trim()
    .refine(
      (value) => value === "" || UUID.safeParse(value).success,
      `${label} باید یک UUID معتبر باشد`,
    );

export const auditFilterSchema = z.object({
  action: z.string(),
  actorId: uuidOrEmpty("شناسه عامل"),
  ownerId: uuidOrEmpty("شناسه کسب‌وکار"),
});

export type AuditFilterValues = z.infer<typeof auditFilterSchema>;
export type AuditFilterInput = z.input<typeof auditFilterSchema>;
