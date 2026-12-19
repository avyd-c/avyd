import { describe, expect, it } from "vitest";
import { auditFilterSchema } from "./audit";

const UUID_VALUE = "3f1a6c2e-8b4d-4c9a-9e7f-2d5b8a1c4e6f";
const base = { action: "all", actorId: "", ownerId: "" };

describe("auditFilterSchema", () => {
  it("accepts the empty filter (both ids blank)", () => {
    expect(auditFilterSchema.safeParse(base).success).toBe(true);
  });

  it("accepts a UUID in either id filter", () => {
    const res = auditFilterSchema.safeParse({
      ...base,
      actorId: UUID_VALUE,
      ownerId: UUID_VALUE,
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.actorId).toBe(UUID_VALUE);
      expect(res.data.ownerId).toBe(UUID_VALUE);
    }
  });

  it("trims an id and treats whitespace-only as empty", () => {
    const res = auditFilterSchema.safeParse({
      ...base,
      actorId: `  ${UUID_VALUE}  `,
      ownerId: "   ",
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.actorId).toBe(UUID_VALUE);
      expect(res.data.ownerId).toBe("");
    }
  });

  it("rejects a non-UUID actor id with a Persian, field-linked message", () => {
    const res = auditFilterSchema.safeParse({ ...base, actorId: "actor-1" });
    expect(res.success).toBe(false);
    if (!res.success) {
      const issue = res.error.issues.find((i) => i.path[0] === "actorId");
      expect(issue?.message).toBe("شناسه عامل باید یک UUID معتبر باشد");
    }
  });

  it("rejects a non-UUID owner id with its own Persian message", () => {
    const res = auditFilterSchema.safeParse({ ...base, ownerId: "owner-1" });
    expect(res.success).toBe(false);
    if (!res.success) {
      const issue = res.error.issues.find((i) => i.path[0] === "ownerId");
      expect(issue?.message).toBe("شناسه کسب‌وکار باید یک UUID معتبر باشد");
    }
  });

  it("keeps a backend action code as-is", () => {
    const res = auditFilterSchema.safeParse({
      ...base,
      action: "audit.plan_updated",
    });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.action).toBe("audit.plan_updated");
  });

  it("requires the action string", () => {
    const res = auditFilterSchema.safeParse({ actorId: "", ownerId: "" });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].path).toEqual(["action"]);
    }
  });
});
