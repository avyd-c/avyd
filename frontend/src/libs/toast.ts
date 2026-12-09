import { toast } from "react-toastify";
import { getApiMessage } from "./api-errors";

export function notifySuccess(message?: string, fallback?: string) {
  toast.success(message?.trim() ? message : (fallback ?? "عملیات موفق بود"));
}

export function notifyError(err: unknown, fallback = "خطایی رخ داد") {
  toast.error(getApiMessage(err, fallback));
}

export function notifyWarning(message: string) {
  toast.warning(message);
}
