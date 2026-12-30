import { describe, it, expect } from "vitest";
import {
  CAPABILITY_GROUPS,
  CAPABILITY_META,
  CAPABILITY_RESOURCES,
  EMPLOYEE_CAPABILITIES,
  RESOURCE_LABELS,
  canUseCapability,
  capabilitiesToSelection,
  groupCapabilitiesByResource,
  hasCapability,
  isEmployeeCapability,
  isOwnerRole,
  normalizeCapabilities,
  selectionToCapabilities,
  toggleCapability,
} from "./capabilities";

/**
 * The 19 codes are the backend vocabulary
 * (`backend/src/employee/employee-capabilities.ts`). If the backend renames
 * or adds one, the picker must follow instead of silently dropping it on the
 * floor via `normalizeCapabilities`.
 */
describe("capability vocabulary", () => {
  it("mirrors the backend's 19 codes exactly", () => {
    // Pinned literally on purpose: a rename on either side must fail here
    // instead of silently dropping the code through `normalizeCapabilities`.
    expect(EMPLOYEE_CAPABILITIES).toEqual([
      "orders:read",
      "orders:write",
      "debts:read",
      "debts:write",
      "expenses:read",
      "expenses:write",
      "inventory:read",
      "inventory:write",
      "reports:read",
      "media:write",
      "customers:read",
      "tables:read",
      "tables:write",
      "employees:manage",
      "shifts:read",
      "shifts:write",
      "registers:read",
      "kitchen:read",
      "kitchen:write",
    ]);
  });

  it("has Persian copy for every code and every resource", () => {
    expect(CAPABILITY_META.map((meta) => meta.code)).toEqual([
      ...EMPLOYEE_CAPABILITIES,
    ]);
    for (const meta of CAPABILITY_META) {
      expect(meta.label).not.toBe("");
      expect(meta.description).not.toBe("");
      expect(RESOURCE_LABELS[meta.resource]).not.toBe("");
    }
  });

  it("covers every code exactly once across the resource groups", () => {
    const grouped = CAPABILITY_GROUPS.flatMap((group) =>
      group.capabilities.map((capability) => capability.code),
    );
    expect(grouped.sort()).toEqual([...EMPLOYEE_CAPABILITIES].sort());
    expect(CAPABILITY_GROUPS).toHaveLength(12);
    expect(CAPABILITY_GROUPS.map((group) => group.resource)).toEqual([
      ...CAPABILITY_RESOURCES,
    ]);
  });

  it("groups a subset without inventing empty groups", () => {
    const groups = groupCapabilitiesByResource(
      CAPABILITY_META.filter((meta) => meta.resource === "orders"),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].resource).toBe("orders");
    expect(groups[0].capabilities.map((capability) => capability.code)).toEqual([
      "orders:read",
      "orders:write",
    ]);
  });
});

describe("normalizeCapabilities", () => {
  it("keeps known codes and drops unknown or non-string values", () => {
    expect(
      normalizeCapabilities([
        "orders:read",
        "orders:delete",
        42,
        null,
        "inventory:read",
      ]),
    ).toEqual(["orders:read", "inventory:read"]);
  });

  it("returns an empty array for a missing grant", () => {
    expect(normalizeCapabilities(undefined)).toEqual([]);
    expect(normalizeCapabilities(null)).toEqual([]);
  });

  it("keeps a grant the picker offers instead of revoking it on save", () => {
    // The edit form normalises before submitting, so a code missing from the
    // mirror is dropped from the payload and silently revoked.
    const granted = [
      "expenses:read",
      "expenses:write",
      "tables:read",
      "tables:write",
    ];
    expect(normalizeCapabilities(granted)).toEqual(granted);
    expect(selectionToCapabilities(capabilitiesToSelection(granted))).toEqual(
      granted,
    );
  });
});

describe("capabilitiesToSelection", () => {
  it("maps a grant to one checked entry per known code", () => {
    expect(
      capabilitiesToSelection(["shifts:write", "orders:read", "unknown:code"]),
    ).toEqual({ "shifts:write": true, "orders:read": true });
  });

  it("is empty for no grant", () => {
    expect(capabilitiesToSelection([])).toEqual({});
    expect(capabilitiesToSelection(null)).toEqual({});
  });
});

describe("selectionToCapabilities", () => {
  it("keeps only checked codes, in vocabulary order", () => {
    expect(
      selectionToCapabilities({
        "shifts:write": true,
        "orders:read": true,
        "orders:write": false,
      }),
    ).toEqual(["orders:read", "shifts:write"]);
  });

  it("round-trips a grant to the same canonical set", () => {
    const granted = ["inventory:write", "orders:read", "orders:read"];
    expect(
      selectionToCapabilities(capabilitiesToSelection(granted)),
    ).toEqual(["orders:read", "inventory:write"]);
  });

  it("is empty for an empty selection", () => {
    expect(selectionToCapabilities({})).toEqual([]);
  });
});

describe("toggleCapability", () => {
  it("adds a missing code", () => {
    expect(toggleCapability(["orders:read"], "orders:write")).toEqual([
      "orders:read",
      "orders:write",
    ]);
  });

  it("removes a granted code", () => {
    expect(toggleCapability(["orders:read", "orders:write"], "orders:read")).toEqual([
      "orders:write",
    ]);
  });

  it("ignores unknown codes already in the row", () => {
    expect(toggleCapability(["ghost:code"], "media:write")).toEqual([
      "media:write",
    ]);
  });
});

describe("isEmployeeCapability", () => {
  it("narrows known codes only", () => {
    expect(isEmployeeCapability("orders:write")).toBe(true);
    expect(isEmployeeCapability("orders:delete")).toBe(false);
    expect(isEmployeeCapability(1)).toBe(false);
  });
});

describe("isOwnerRole", () => {
  it("is true only for the two owner-side roles", () => {
    expect(isOwnerRole("user")).toBe(true);
    expect(isOwnerRole("admin")).toBe(true);
    expect(isOwnerRole("employee")).toBe(false);
    expect(isOwnerRole(undefined)).toBe(false);
    expect(isOwnerRole(null)).toBe(false);
  });
});

describe("hasCapability", () => {
  it("lets owners and admins bypass every capability check", () => {
    for (const role of ["user", "admin"]) {
      expect(hasCapability(role, undefined, "orders:read")).toBe(true);
      expect(hasCapability(role, [], "kitchen:write")).toBe(true);
      expect(hasCapability(role, ["unknown:code"], "employees:manage")).toBe(
        true,
      );
    }
  });

  it("requires the exact normalized capability for an employee", () => {
    expect(hasCapability("employee", ["orders:read"], "orders:read")).toBe(
      true,
    );
    expect(hasCapability("employee", ["orders:write"], "orders:read")).toBe(
      false,
    );
    expect(hasCapability("employee", ["orders:read"], "orders:write")).toBe(
      false,
    );
  });

  it("treats a missing role as an employee, not an owner", () => {
    expect(hasCapability(undefined, ["orders:read"], "orders:read")).toBe(true);
    expect(hasCapability(null, ["orders:read"], "orders:write")).toBe(false);
    expect(hasCapability(undefined, undefined, "orders:read")).toBe(false);
  });

  it("drops unknown or malformed grants instead of matching loosely", () => {
    expect(
      hasCapability(
        "employee",
        ["orders:read", "orders:delete", 42, null],
        "orders:read",
      ),
    ).toBe(true);
    expect(
      hasCapability("employee", ["orders:delete", 42], "orders:read"),
    ).toBe(false);
    expect(hasCapability("employee", undefined, "orders:read")).toBe(false);
    expect(hasCapability("employee", null, "orders:read")).toBe(false);
  });

  it("returns false for every capability without a grant", () => {
    for (const code of EMPLOYEE_CAPABILITIES) {
      expect(hasCapability("employee", [], code)).toBe(false);
      expect(hasCapability(undefined, undefined, code)).toBe(false);
    }
  });
});

describe("canUseCapability", () => {
  it("reads role and permissions from a user row", () => {
    expect(
      canUseCapability(
        { role: "employee", permissions: ["expenses:read"] },
        "expenses:read",
      ),
    ).toBe(true);
    expect(
      canUseCapability(
        { role: "employee", permissions: ["expenses:read"] },
        "expenses:write",
      ),
    ).toBe(false);
  });

  it("lets owner/admin rows through even without a permissions field", () => {
    expect(canUseCapability({ role: "user" }, "inventory:write")).toBe(true);
    expect(canUseCapability({ role: "admin" }, "kitchen:write")).toBe(true);
  });

  it("defaults to deny for empty or missing users", () => {
    expect(canUseCapability(null, "orders:read")).toBe(false);
    expect(canUseCapability(undefined, "orders:read")).toBe(false);
    expect(canUseCapability({}, "orders:read")).toBe(false);
    expect(
      canUseCapability({ role: "employee", permissions: [] }, "orders:read"),
    ).toBe(false);
  });
});
