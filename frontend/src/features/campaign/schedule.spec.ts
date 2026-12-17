import { describe, expect, it } from "vitest";
import {
  SCHEDULE_PROBLEM_MESSAGES,
  canCancelSchedule,
  canDeleteCampaign,
  canEditCampaign,
  canScheduleCampaign,
  canSendCampaign,
  scheduleProblem,
  toDatetimeLocal,
  toScheduleISO,
} from "./schedule";
import { CAMPAIGN_STATUSES } from "./types";

describe("campaign lifecycle rules", () => {
  it("edits only a draft, a schedule or a failure", () => {
    expect(CAMPAIGN_STATUSES.filter(canEditCampaign)).toEqual([
      "draft",
      "scheduled",
      "failed",
    ]);
  });

  it("never deletes a sending or a sent campaign", () => {
    expect(CAMPAIGN_STATUSES.filter(canDeleteCampaign)).toEqual([
      "draft",
      "scheduled",
      "failed",
    ]);
  });

  it("never sends or schedules a sending or a sent campaign", () => {
    expect(CAMPAIGN_STATUSES.filter(canSendCampaign)).toEqual([
      "draft",
      "scheduled",
      "failed",
    ]);
    expect(CAMPAIGN_STATUSES.filter(canScheduleCampaign)).toEqual([
      "draft",
      "scheduled",
      "failed",
    ]);
  });

  it("cancels a schedule only while one exists and may still change", () => {
    expect(
      canCancelSchedule({ status: "scheduled", scheduledAt: "2026-12-01T10:00:00.000Z" }),
    ).toBe(true);
    expect(canCancelSchedule({ status: "draft", scheduledAt: null })).toBe(
      false,
    );
    expect(
      canCancelSchedule({ status: "sent", scheduledAt: "2026-12-01T10:00:00.000Z" }),
    ).toBe(false);
  });
});

describe("schedule datetime helpers", () => {
  it("round-trips an ISO instant through the local input value", () => {
    const iso = "2026-12-17T10:30:00.000Z";
    expect(toScheduleISO(toDatetimeLocal(iso))).toBe(iso);
  });

  it("reads an empty or invalid value as no date", () => {
    expect(toDatetimeLocal(null)).toBe("");
    expect(toDatetimeLocal("not-a-date")).toBe("");
    expect(toScheduleISO("")).toBeNull();
    expect(toScheduleISO("not-a-date")).toBeNull();
  });

  it("rejects an empty, invalid or past instant and accepts a future one", () => {
    const now = new Date("2026-12-17T10:00:00.000Z");
    const hour = 3_600_000;
    expect(scheduleProblem("", now)).toBe("invalid");
    expect(scheduleProblem("not-a-date", now)).toBe("invalid");
    expect(
      scheduleProblem(toDatetimeLocal(new Date(now.getTime() - hour).toISOString()), now),
    ).toBe("past");
    expect(
      scheduleProblem(toDatetimeLocal(new Date(now.getTime() + hour).toISOString()), now),
    ).toBeNull();
  });

  it("has Persian copy for both problems", () => {
    expect(SCHEDULE_PROBLEM_MESSAGES.invalid).toContain("معتبر");
    expect(SCHEDULE_PROBLEM_MESSAGES.past).toContain("آینده");
  });
});
