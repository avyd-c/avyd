/**
 * The one consumer-side reading of the `role` discriminator on the wire
 * (issue #25). Employee responses now carry the literal `role: "employee"`
 * from EmployeeSerializer; owner responses keep their persisted
 * `"user" | "admin"` value. Every page that branches staff vs. owner goes
 * through this helper so the lowercase spelling cannot drift between the POS,
 * shift and stock-proposal flows.
 */
export function isEmployeeRole(role: string | null | undefined): boolean {
  return role === "employee";
}
