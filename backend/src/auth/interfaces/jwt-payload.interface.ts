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
};
