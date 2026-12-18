import { normalizeDigits } from "@/libs/price";

/** A map point as the API stores it: `[latitude, longitude]`. */
export type Coordinate = [number, number];

/** The two editable axes of a coordinate. */
export type CoordinateAxis = "lat" | "lng";

/** The two text boxes beside the map, one per axis. */
export type CoordinateDraft = Record<CoordinateAxis, string>;

/** The map's default center while the field has no value yet: Tehran. */
export const DEFAULT_CENTER: Coordinate = [35.6892, 51.389];

/** Persian name of each axis, shared by the inputs and their messages. */
export const AXIS_LABELS: Record<CoordinateAxis, string> = {
  lat: "عرض جغرافیایی",
  lng: "طول جغرافیایی",
};

const AXIS_LIMITS: Record<CoordinateAxis, { min: number; max: number }> = {
  lat: { min: -90, max: 90 },
  lng: { min: -180, max: 180 },
};

/** The allowed range in Persian digits, for the range message. */
const AXIS_RANGES: Record<CoordinateAxis, string> = {
  lat: "-۹۰ تا ۹۰",
  lng: "-۱۸۰ تا ۱۸۰",
};

export type ParsedCoordinate =
  | { status: "empty" }
  | { status: "invalid"; message: string }
  | { status: "valid"; value: number };

/**
 * Read one axis box. Persian and Arabic-Indic digits are accepted through the
 * app-wide `normalizeDigits`, the same parser the numeric form fields use.
 * `empty` is a separate case from an error: an optional location may be left
 * blank, but a half-typed or out-of-range number is never committed.
 */
export function parseCoordinate(
  raw: string,
  axis: CoordinateAxis,
): ParsedCoordinate {
  if (raw.trim() === "") return { status: "empty" };

  const normalized = normalizeDigits(raw);
  if (normalized === "") {
    return { status: "invalid", message: `${AXIS_LABELS[axis]} باید عدد باشد` };
  }

  const value = Number(normalized);
  if (!Number.isFinite(value)) {
    return { status: "invalid", message: `${AXIS_LABELS[axis]} باید عدد باشد` };
  }

  const { min, max } = AXIS_LIMITS[axis];
  if (value < min || value > max) {
    return {
      status: "invalid",
      message: `${AXIS_LABELS[axis]} باید بین ${AXIS_RANGES[axis]} باشد`,
    };
  }

  return { status: "valid", value };
}

export type CoordinateEdit =
  | { status: "empty" }
  | { status: "invalid"; message: string }
  | { status: "valid"; value: Coordinate };

/**
 * Merge one edited axis into the current point. The other axis is kept
 * untouched; with no point yet the map's default center supplies it, so a
 * single valid axis always yields a complete, mappable pair.
 */
export function mergeCoordinate(
  current: Coordinate | undefined,
  axis: CoordinateAxis,
  raw: string,
): CoordinateEdit {
  const parsed = parseCoordinate(raw, axis);
  if (parsed.status !== "valid") return parsed;

  const base = current && current.length === 2 ? current : DEFAULT_CENTER;
  const value: Coordinate =
    axis === "lat" ? [parsed.value, base[1]] : [base[0], parsed.value];
  return { status: "valid", value };
}

/** The draft matching a point, or two empty boxes when there is none. */
export function draftFromCoordinate(value?: Coordinate): CoordinateDraft {
  if (!value || value.length !== 2) return { lat: "", lng: "" };
  return { lat: String(value[0]), lng: String(value[1]) };
}

/**
 * Text one axis box shows after the field value changed. An in-progress
 * invalid edit is kept (typing "95" must not be wiped before the user can fix
 * it), and text that already parses to the point's own number is kept verbatim
 * (so a trailing "35." survives the commit). Everything else follows the
 * value; a cleared field clears the boxes.
 */
export function syncAxisText(
  currentText: string,
  axis: CoordinateAxis,
  value: Coordinate | undefined,
): string {
  if (!value || value.length !== 2) return "";

  const index = axis === "lat" ? 0 : 1;
  const parsed = parseCoordinate(currentText, axis);
  if (parsed.status === "invalid") return currentText;
  if (parsed.status === "valid" && parsed.value === value[index]) {
    return currentText;
  }
  return String(value[index]);
}

/**
 * Both axis boxes after the field value changed from outside (map click, …).
 * Returns the same object when nothing changed, so a React effect can bail
 * out instead of re-rendering on every parent render.
 */
export function syncDraft(
  draft: CoordinateDraft,
  value: Coordinate | undefined,
): CoordinateDraft {
  const lat = syncAxisText(draft.lat, "lat", value);
  const lng = syncAxisText(draft.lng, "lng", value);
  if (lat === draft.lat && lng === draft.lng) return draft;
  return { lat, lng };
}
