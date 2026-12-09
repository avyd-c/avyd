import z from "zod";

export const createCashRegisterSchema = z.object({
  name: z.string().min(1, "نام صندوق الزامی است").max(60),
  description: z.string().max(300).optional().default(""),
});

export type CreateCashRegisterValues = z.output<typeof createCashRegisterSchema>;
export type CreateCashRegisterInput = z.input<typeof createCashRegisterSchema>;

export const updateCashRegisterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(60).optional(),
  description: z.string().max(300).optional(),
  isActive: z.boolean().optional(),
});

export type UpdateCashRegisterValues = z.output<typeof updateCashRegisterSchema>;
export type UpdateCashRegisterInput = z.input<typeof updateCashRegisterSchema>;

const isoDateTime = z
  .string()
  .refine((v) => v === "" || !Number.isNaN(Date.parse(v)), "تاریخ معتبر نیست");

export const registerReportFilterSchema = z.object({
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
});

export type RegisterReportFilterValues = z.infer<
  typeof registerReportFilterSchema
>;
export type RegisterReportFilterInput = z.input<
  typeof registerReportFilterSchema
>;
// Use as: useForm<RegisterReportFilterInput, unknown, RegisterReportFilterValues>

export interface GetRegisterReportArgs {
  id: string;
  from?: string;
  to?: string;
}
