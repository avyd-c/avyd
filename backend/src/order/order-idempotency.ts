import { createHash } from 'crypto';
import type { CreateManualOrderDto } from './dto/create-manual-order.dto';

/**
 * #290: canonical form of a JSON payload.
 *
 * Object keys are sorted, arrays keep their order and undefined object values
 * are dropped. Class instances (the validated DTO and its nested line DTOs)
 * are walked by their own enumerable props — exactly what the client sent;
 * the prototype is ignored.
 */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => canonical(entry));
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const entry = canonical(source[key]);
      if (entry !== undefined) out[key] = entry;
    }
    return out;
  }
  return value;
}

/** `canonical` serialized: the stable text the fingerprint hashes. */
function stableStringify(value: unknown): string {
  return JSON.stringify(canonical(value));
}

/**
 * #290: SHA-256 hex of the validated request body, minus the idempotency key.
 *
 * Computed from the DTO ONLY, before any resolution, so the same body hashes
 * identically across menu price changes, table renames or customer creation:
 * a retry replays the order, any field change (even item order) hashes
 * differently and is answered as a 409.
 */
export function orderIdempotencyFingerprint(dto: CreateManualOrderDto): string {
  const payload = {
    ...dto,
    idempotencyKey: undefined,
    // #323: a JSON null and an absent points count are the same request. The
    // DTO pipe already maps null to undefined; normalising here keeps a
    // hand-built DTO (the service's own specs, a future caller) from hashing
    // the two differently.
    pointsToRedeem: dto.pointsToRedeem ?? undefined,
  };
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}
