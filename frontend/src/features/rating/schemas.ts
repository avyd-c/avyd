import { z } from "zod";
import {
  publicStrings,
  type PublicStrings,
} from "@/features/i18n/public-strings";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEVICE_ID_KEY = "avyd:device-id";

/**
 * Stable per-device id for anonymous rating upserts (`(itemId, deviceId)`).
 *
 * No login exists on the storefront, so the backend keys a visitor's rating by
 * this id instead of a user. Generated once per browser and kept in
 * `localStorage` — never in Redux or a cookie — so clearing site data simply
 * starts a fresh identity. Guarded for SSR: an empty string means "no storage",
 * and the widget skips the submit rather than sending an invalid body.
 */
export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "";
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing.trim();
    const fresh =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `device-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
    window.localStorage.setItem(DEVICE_ID_KEY, fresh);
    return fresh;
  } catch {
    return "";
  }
}

// ------------------------------------------------------- wire: create

/**
 * `POST /ratings/create` body. `comment` is omitted when empty — the backend
 * treats an absent comment as "no written review", and an empty string would
 * still pass its `@MaxLength(500)` but reads as a review with no text.
 */
export const createRatingSchema = z.object({
  itemId: z.string().regex(UUID_RE),
  deviceId: z.string().trim().min(1).max(128),
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
});

export type CreateRatingValues = z.infer<typeof createRatingSchema>;
export type CreateRatingInput = z.input<typeof createRatingSchema>;

// ------------------------------------------------------- form (translated)

/**
 * Star + optional comment form in the visitor's language.
 *
 * A factory rather than a constant because the messages are part of the public
 * surface: an English menu that rejects a form in Persian reads as broken. The
 * *rules* mirror `CreateRatingDto` (`stars` 1..5, `comment` max 500) — only
 * the wording moves with `lang`. Invalid values never reach the thunk below.
 */
export function createRatingFormSchema(s: PublicStrings) {
  return z.object({
    stars: z.coerce
      .number()
      .int(s.rating_stars_invalid)
      .min(1, s.rating_stars_invalid)
      .max(5, s.rating_stars_invalid),
    comment: z.string().max(500, s.rating_comment_too_long).optional().default(""),
  });
}

/** Persian instance, for callers with no menu language in hand. */
export const ratingFormSchema = createRatingFormSchema(publicStrings("fa"));

export type RatingFormValues = z.infer<typeof ratingFormSchema>;
export type RatingFormInput = z.input<typeof ratingFormSchema>;

// ------------------------------------------------------- wire types

/** One visible written review inside the aggregate. */
export interface RatingEntry {
  /**
   * Owner view only (#177): the public aggregate omits it, the owner
   * aggregate carries it so a review can be hidden and re-shown.
   */
  id?: string;
  stars: number;
  comment: string;
  createdAt: unknown;
  /** Owner view only (#177): absent on the public aggregate. */
  visible?: boolean;
}

/** `GET /ratings?itemId=` aggregate — the full visible set folds into one. */
export interface RatingAggregate {
  itemId: string;
  average: number;
  count: number;
  items: RatingEntry[];
}

/** `POST /ratings/create` answer — the upserted row. */
export interface CreatedRating {
  id: string;
  itemId: string;
  stars: number;
  comment: string;
  createdAt: unknown;
}

// ------------------------------------------------------- wire: update (owner)

/**
 * `POST /ratings/update` body — moderation moves only the flag (#177).
 * Exact DTO: the backend pipe forbids unknown fields.
 */
export const updateRatingVisibilitySchema = z.object({
  id: z.string().regex(UUID_RE),
  visible: z.boolean(),
});

export type UpdateRatingVisibilityValues = z.infer<
  typeof updateRatingVisibilitySchema
>;
