import z from "zod";
import { EMPLOYEE_CAPABILITIES } from "./capabilities";

/**
 * Staff form contracts. Every bound is the server DTO's, so a value that
 * passes here cannot be rejected by
 * `backend/src/employee/dto/create-employee.dto.ts`:
 * username is lowercase-only, registers are UUIDs, password 6–128, and
 * permissions are exactly the capability vocabulary.
 */
/**
 * The grant as the picker sends it: a list of known codes. No default here —
 * on create an omitted grant means "none", but on update it means "leave the
 * stored codes untouched" (the server's `@IsOptional()` semantics), so each
 * schema decides.
 */
const permissionsSchema = z.array(
  z.enum(EMPLOYEE_CAPABILITIES, "دسترسی نامعتبر است"),
);
export const createEmployeeSchema = z.object({
  name: z.string().min(1, "نام الزامی است").max(80, "نام حداکثر ۸۰ حرف باشد"),
  username: z
    .string()
    .min(3, "نام کاربری حداقل ۳ حرف باشد")
    .max(32, "نام کاربری حداکثر ۳۲ حرف باشد")
    .regex(
      /^[a-z0-9_.-]+$/,
      "نام کاربری فقط می‌تواند شامل حروف کوچک انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد",
    ),
  password: z
    .string()
    .min(6, "رمز عبور حداقل ۶ حرف باشد")
    .max(128, "رمز عبور حداکثر ۱۲۸ حرف باشد"),
  position: z.string().max(60, "سمت حداکثر ۶۰ حرف باشد").optional().default(""),
  cashRegisterIds: z
    .array(z.uuid("شناسهٔ صندوق معتبر نیست"))
    .optional()
    .default([]),
  permissions: permissionsSchema.optional().default([]),
});

export type CreateEmployeeValues = z.output<typeof createEmployeeSchema>;
export type CreateEmployeeInput = z.input<typeof createEmployeeSchema>;

export const updateEmployeeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1, "نام الزامی است").max(80).optional(),
  position: z.string().max(60).optional(),
  isActive: z.boolean().optional(),
  password: z
    .string()
    .min(6, "رمز عبور حداقل ۶ حرف باشد")
    .max(128)
    .optional()
    .or(z.literal("")),
  cashRegisterIds: z.array(z.uuid("شناسهٔ صندوق معتبر نیست")).optional(),
  // Omitted stays undefined: the server then keeps the stored grant.
  permissions: permissionsSchema.optional(),
});

export type UpdateEmployeeValues = z.output<typeof updateEmployeeSchema>;
export type UpdateEmployeeInput = z.input<typeof updateEmployeeSchema>;
