import type { CampaignStatus, CampaignType } from "./types";

/**
 * Campaign lifecycle rules (#209), mirrored from the backend service so the
 * UI never offers an action the server would reject.
 *
 * - editable: draft, scheduled, failed (`campaign.not_editable` otherwise)
 * - deletable: everything but sending/sent (`not_deletable`, `sent_not_deletable`)
 * - sendable/schedulable: everything but sending/sent (`already_sending`,
 *   `already_sent`); a failed campaign is retried through send
 *
 * The server is still the authority; these only drive disabled states.
 */
export function canEditCampaign(status: CampaignStatus): boolean {
  return status === "draft" || status === "scheduled" || status === "failed";
}

export function canDeleteCampaign(status: CampaignStatus): boolean {
  return status !== "sending" && status !== "sent";
}

export function canSendCampaign(status: CampaignStatus): boolean {
  return status !== "sending" && status !== "sent";
}

export function canScheduleCampaign(status: CampaignStatus): boolean {
  return status !== "sending" && status !== "sent";
}

/** A scheduled campaign can be returned to draft; a sent one cannot. */
export function canCancelSchedule(
  campaign: Pick<CampaignType, "status" | "scheduledAt">,
): boolean {
  return !!campaign.scheduledAt && canScheduleCampaign(campaign.status);
}

/** `datetime-local` input value (local time, minute precision) for an ISO date. */
export function toDatetimeLocal(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  ].join("T");
}

/**
 * `datetime-local` value → ISO for `POST /campaign/schedule`. The browser
 * parses the value as local time, which is exactly what the owner picked; the
 * server compares the instant. An empty or unreadable value is `null`.
 */
export function toScheduleISO(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export type ScheduleProblem = "invalid" | "past" | null;

/**
 * Client-side pre-check for the schedule box: the backend rejects a bad or
 * past instant with `campaign.schedule_invalid` / `campaign.schedule_in_past`,
 * so the form says the same thing before the request.
 */
export function scheduleProblem(
  value: string,
  now: Date = new Date(),
): ScheduleProblem {
  if (!value) return "invalid";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "invalid";
  return date.getTime() <= now.getTime() ? "past" : null;
}

export const SCHEDULE_PROBLEM_MESSAGES: Record<
  Exclude<ScheduleProblem, null>,
  string
> = {
  invalid: "زمان زمان‌بندی معتبر نیست.",
  past: "زمان زمان‌بندی باید در آینده باشد.",
};
