import type { EmployeeCapability } from 'src/employee/employee-capabilities';

/** Stable claim shape. `ownerId` is the tenant (the business owner). */
export type payloadType = {
  userId: string;
  ownerId: string;
  phonenumber?: string;
  username?: string;
  role: 'user' | 'admin' | 'employee';
  /**
   * Employee capabilities (#257), refreshed from the employee row at every
   * login/refresh. Absent on owner/admin tokens and on employee tokens minted
   * before capabilities existed; the guard then grants nothing new
   * (default deny) without affecting routes that require no capability.
   *
   * A removed capability can survive until the access token expires (15
   * minutes by default): the guard reads this claim, not the row. A refresh
   * rebuilds it from the database, so the window never outlives the token.
   */
  capabilities?: EmployeeCapability[];
  /** Refresh-token session id (stable per device across rotations). Absent on access tokens. */
  jti?: string;
  /** Per-issuance uniqueness: two refresh tokens for one session must still differ. Absent on access tokens. */
  nonce?: string;
  /**
   * Access-token session id: the device session this access token belongs to.
   * Absent on refresh tokens (their `jti` is the session) and on access tokens
   * minted before device sessions existed.
   */
  sid?: string;
  /**
   * Device id of the session. Absent when the client sent none (the implicit
   * device is then the session id) and on tokens minted before device ids
   * existed. Never used for authorization.
   */
  did?: string;
};
