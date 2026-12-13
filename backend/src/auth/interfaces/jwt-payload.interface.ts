/** Stable claim shape. `ownerId` is the tenant (the business owner). */
export type payloadType = {
  userId: string;
  ownerId: string;
  phonenumber?: string;
  username?: string;
  role: 'user' | 'admin' | 'employee';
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
