import { useEffect, useState } from "react";
import { BotMessageSquare, RefreshCw, Timer, Coins, AlertTriangle, Scissors } from "lucide-react";
import StatCard from "@/components/StatCard";
import { api, unwrap, type ApiEnvelope } from "@/libs/api";
import { statusMessage } from "@/libs/status-message";
import { formatNumber } from "@/libs/format";

/**
 * Assistant quality metrics (سند §۷): turn volume, token use, latency and
 * grounding failures from `GET /assistant/admin/metrics`. A failed or
 * truncated answer is counted as itself — never folded into success.
 */
interface AssistantMetrics {
  days: number;
  turns: number;
  scanned: number;
  scanCapped: boolean;
  promptTokens: number;
  completionTokens: number;
  avgLatencyMs: number;
  groundingFailed: number;
  truncatedTurns: number;
  byTool: { tool: string; turns: number }[];
}

export default function AssistantMetricsPage() {
  const [data, setData] = useState<AssistantMetrics | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setPending(true);
    setError(null);
    try {
      const res = await api.get<ApiEnvelope<AssistantMetrics>>(
        "/assistant/admin/metrics?days=30"
      );
      setData(unwrap(res.data));
    } catch (err) {
      setError(statusMessage(err));
    } finally {
      setPending(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <BotMessageSquare className="w-5 h-5 text-ember-500 dark:text-ember-100 shrink-0" />
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 truncate">
              کیفیت دستیار هوشمند
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={pending}
            className="inline-flex items-center gap-1 self-start sm:self-auto px-3 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-white/5 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RefreshCw size={16} />
            به‌روزرسانی
          </button>
        </div>
        <p className="text-sm text-stone-500 dark:text-stone-400 mt-2">
          آمار ۳۰ روز اخیر دستیار مالک: تعداد پاسخ‌ها، مصرف توکن، تأخیر و خطای
          مستندسازی. پاسخ ناقص یا نامستند موفقیت شمرده نمی‌شود.
        </p>
      </div>

      {error && (
        <p className="rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-red-600 dark:text-red-300 text-sm p-4">
          {error}
        </p>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <StatCard
              icon={<BotMessageSquare className="w-5 h-5" />}
              label="پاسخ‌های دستیار"
              value={formatNumber(data.turns)}
            />
            <StatCard
              icon={<Coins className="w-5 h-5" />}
              label="توکن ورودی"
              value={formatNumber(data.promptTokens)}
            />
            <StatCard
              icon={<Coins className="w-5 h-5" />}
              label="توکن خروجی"
              value={formatNumber(data.completionTokens)}
            />
            <StatCard
              icon={<Timer className="w-5 h-5" />}
              label="میانگین تأخیر (ms)"
              value={formatNumber(data.avgLatencyMs)}
            />
            <StatCard
              icon={<AlertTriangle className="w-5 h-5" />}
              label="خطای مستندسازی عددی"
              value={formatNumber(data.groundingFailed)}
              trend={data.groundingFailed > 0 ? "نیازمند بررسی" : "بدون خطا"}
              trendTone={data.groundingFailed > 0 ? "down" : "neutral"}
            />
            <StatCard
              icon={<Scissors className="w-5 h-5" />}
              label="پاسخ کوتاه‌شده"
              value={formatNumber(data.truncatedTurns)}
            />
          </div>

          {data.scanCapped && (
            <p className="rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-800 dark:text-amber-300 text-sm p-4">
              تعداد پاسخ‌ها از سقف اسکن گذشته است؛ آمار بالا از روی نمونهٔ
              تازه‌ترین پاسخ‌ها محاسبه شده است.
            </p>
          )}

          <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 overflow-x-auto">
            <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 mb-3">
              حجم ابزارها
            </h3>
            {data.byTool.length === 0 ? (
              <p className="text-sm text-stone-500 dark:text-stone-400">
                در این بازه پاسخی ثبت نشده است.
              </p>
            ) : (
              <table className="w-full text-sm text-right">
                <thead>
                  <tr className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                    <th className="px-4 py-3 font-medium">ابزار</th>
                    <th className="px-4 py-3 font-medium">پاسخ</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byTool.map((row) => (
                    <tr
                      key={row.tool}
                      className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3 text-stone-700 dark:text-stone-300" dir="ltr">
                        {row.tool}
                      </td>
                      <td className="px-4 py-3 text-stone-700 dark:text-stone-300">
                        {formatNumber(row.turns)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
