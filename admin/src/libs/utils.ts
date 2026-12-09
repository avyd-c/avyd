type ClassValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Record<string, boolean | null | undefined>;

/** Tiny class join (clsx-shaped: supports conditional objects) — no twMerge. */
export function cn(...classes: ClassValue[]): string {
  const out: string[] = [];
  for (const value of classes) {
    if (!value) continue;
    if (typeof value === "object") {
      for (const key in value) {
        if (value[key]) out.push(key);
      }
    } else {
      out.push(String(value));
    }
  }
  return out.join(" ");
}
