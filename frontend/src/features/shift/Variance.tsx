import { formatPrice } from "@/libs/price";

/**
 * The signed drawer discrepancy, shared by the roster and «شیفت من» history.
 * An open shift has no variance yet — the count has not happened — so it
 * renders the missing marker instead of a false zero.
 */
export function ShiftVariance({
  status,
  discrepancy,
}: {
  status?: string;
  discrepancy?: number;
}) {
  if (status === "open") {
    return <span className="text-stone-500 dark:text-stone-400">—</span>;
  }
  const diff = Number(discrepancy ?? 0);
  return (
    <span
      className={`font-semibold ${
        diff === 0
          ? "text-green-600 dark:text-green-400"
          : "text-red-600 dark:text-red-400"
      }`}
    >
      {formatPrice(diff)}
    </span>
  );
}
