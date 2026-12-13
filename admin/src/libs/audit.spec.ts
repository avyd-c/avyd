import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTIONS,
  AUDIT_ACTION_LABELS,
  AUDIT_QUERY_KEYS,
  AUDIT_TARGETS,
  actionLabel,
  buildAuditQuery,
  formatAuditDate,
  prettyDetails,
  targetLabel,
} from "./audit";

describe("audit labels", () => {
  it("maps a known action code to Persian and English", () => {
    expect(actionLabel("audit.user_updated")).toBe("به‌روزرسانی کاربر");
    expect(actionLabel("audit.user_updated", "en")).toBe("User updated");
  });

  it("shows an unknown action code verbatim in both locales", () => {
    expect(actionLabel("future.unknown_action")).toBe("future.unknown_action");
    expect(actionLabel("future.unknown_action", "en")).toBe(
      "future.unknown_action",
    );
  });

  it("never renders a blank label", () => {
    expect(actionLabel("")).toBe("—");
    expect(actionLabel("   ")).toBe("—");
    expect(actionLabel(null)).toBe("—");
    expect(actionLabel(undefined, "en")).toBe("—");
  });

  it("maps target types and keeps unknown ones verbatim", () => {
    expect(targetLabel("order")).toBe("سفارش");
    expect(targetLabel("order", "en")).toBe("Order");
    expect(targetLabel("future_target")).toBe("future_target");
    expect(targetLabel(null)).toBe("—");
    for (const target of AUDIT_TARGETS) {
      expect(targetLabel(target)).not.toBe(target);
      expect(targetLabel(target, "en")).not.toBe(target);
    }
  });

  it("labels every mirrored action code in both locales", () => {
    for (const code of AUDIT_ACTIONS) {
      expect(AUDIT_ACTION_LABELS[code]?.fa).toBeTruthy();
      expect(AUDIT_ACTION_LABELS[code]?.en).toBeTruthy();
      // A mapped code must not fall through to the verbatim branch.
      expect(actionLabel(code)).not.toBe(code);
      expect(actionLabel(code, "en")).not.toBe(code);
    }
  });
});

describe("buildAuditQuery", () => {
  it("emits only the keys ListAuditLogsDto declares", () => {
    const query = buildAuditQuery({
      action: "audit.user_updated",
      actorId: "actor-uuid",
      ownerId: "owner-uuid",
      page: 2,
      limit: 20,
    });
    expect(Object.keys(query).sort()).toEqual([...AUDIT_QUERY_KEYS].sort());
  });

  it("drops the all sentinel and blank ids", () => {
    expect(buildAuditQuery({ action: "all", actorId: "  ", ownerId: "" })).toEqual(
      {},
    );
  });

  it("trims ids and keeps page/limit", () => {
    expect(
      buildAuditQuery({ actorId: " actor-uuid ", page: 3, limit: 50 }),
    ).toEqual({ actorId: "actor-uuid", page: 3, limit: 50 });
  });

  it("clamps page and limit to the DTO bounds", () => {
    expect(buildAuditQuery({ page: 0, limit: 500 })).toEqual({
      page: 1,
      limit: 100,
    });
    expect(buildAuditQuery({ page: 2.9, limit: 0 })).toEqual({
      page: 2,
      limit: 1,
    });
    expect(
      buildAuditQuery({ page: Number.NaN, limit: Number.POSITIVE_INFINITY }),
    ).toEqual({});
  });
});

describe("audit formatting", () => {
  it("formats a valid ISO date and falls back to a dash", () => {
    expect(formatAuditDate("2026-01-01T10:00:00.000Z")).not.toBe("—");
    expect(formatAuditDate("not-a-date")).toBe("—");
    expect(formatAuditDate(null)).toBe("—");
    expect(formatAuditDate(undefined)).toBe("—");
  });

  it("pretty-prints details and marks an empty payload", () => {
    expect(prettyDetails({ from: "user", count: 2 })).toBe(
      '{\n  "from": "user",\n  "count": 2\n}',
    );
    expect(prettyDetails({})).toBe("{}");
    expect(prettyDetails(null)).toBe("—");
    expect(prettyDetails(undefined)).toBe("—");
  });
});
