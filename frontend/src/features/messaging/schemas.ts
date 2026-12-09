import z from "zod";

export const MESSAGE_KINDS = ["info", "warning", "promotion"] as const;
export type MessageKindValue = (typeof MESSAGE_KINDS)[number];

export const MESSAGE_KIND_OPTIONS: {
  id: MessageKindValue;
  label: string;
}[] = [
  { id: "info", label: "اطلاع‌رسانی" },
  { id: "warning", label: "هشدار" },
  { id: "promotion", label: "تبلیغاتی" },
];

export const messageKindLabel = (kind: string) =>
  MESSAGE_KIND_OPTIONS.find((o) => o.id === kind)?.label ?? kind;

export type MessageType = {
  id: string;
  title: string;
  body: string;
  kind: string;
  isRead: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export const createMessageSchema = z.object({
  title: z
    .string()
    .min(1, "عنوان الزامی است")
    .max(120, "عنوان حداکثر ۱۲۰ حرف باشد"),
  body: z
    .string()
    .min(1, "متن پیام الزامی است")
    .max(2000, "متن پیام حداکثر ۲۰۰۰ حرف باشد"),
  kind: z.enum(MESSAGE_KINDS, { message: "نوع پیام معتبر انتخاب کنید" }).optional().default("info"),
});

export type CreateMessageValues = z.output<typeof createMessageSchema>;
export type CreateMessageInput = z.input<typeof createMessageSchema>;
// Use as: useForm<CreateMessageInput, unknown, CreateMessageValues>

export const updateMessageSchema = z.object({
  messageId: z.string().min(1, "شناسه پیام الزامی است"),
  title: z.string().min(1).max(120).optional(),
  body: z.string().min(1).max(2000).optional(),
  kind: z.enum(MESSAGE_KINDS).optional(),
  isRead: z.boolean().optional(),
});

export type UpdateMessageValues = z.output<typeof updateMessageSchema>;
export type UpdateMessageInput = z.input<typeof updateMessageSchema>;
// Use as: useForm<UpdateMessageInput, unknown, UpdateMessageValues>
