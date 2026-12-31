"use client";

import { useMemo, useState } from "react";
import {
  ChefHat,
  CheckCircle2,
  Clock3,
  Loader2,
  RotateCcw,
  Wand2,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { formatNumber } from "@/libs/price";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  executeAssistant,
  loadAssistantConversation,
} from "@/store/assistant/action";
import {
  actionConfirmed,
  actionDismissed,
  actionFailed,
  conversationSelected,
} from "@/store/assistant/assistantSlice";
import { getApiFieldErrors } from "@/libs/api-errors";
import { notifyError, notifySuccess } from "@/libs/toast";
import {
  classifyExecuteFailure,
  formatActionExpiry,
  initialRecipeSelection,
  isActionExpired,
  mergeSelectionFor,
  toExecuteRecipe,
  type RecipeSelection,
} from "@/features/assistant/conversation-draft";
import {
  ASSISTANT_EXECUTABLE_TOOL_IDS,
  type AssistantExecutableToolId,
} from "@/features/assistant/wire";
import type { ProposedAction } from "@/features/assistant/types";

/**
 * Only the eight write tools can be executed, and only with real arguments and
 * a server `actionId`: a draft from the offline fallback engine carries
 * `args: {}` and has no id, so offering it «تأیید و اجرا» would be a guaranteed
 * 400 `assistant.action_required`. The React key is never a substitute for the
 * server's idempotency key.
 */
function isExecutableTool(
  action: ProposedAction
): action is ProposedAction & {
  tool: AssistantExecutableToolId;
  actionId: string;
} {
  return (
    (ASSISTANT_EXECUTABLE_TOOL_IDS as readonly string[]).includes(
      action.tool
    ) &&
    typeof action.actionId === "string" &&
    action.actionId.length > 0 &&
    Object.keys(action.args ?? {}).length > 0
  );
}

/**
 * `400 assistant.recipe_ingredient_missing` — the owner unticked a material and
 * the server refuses the whole list, which is the point: it never invents the
 * inventory row. The envelope's own message is Persian already; this is the
 * copy for when the server sent none.
 */
const RECIPE_REJECTED = "یکی از مواد اولیه انتخاب نشده است؛ تیک آن را بزنید یا کل رسپی را بی‌رسپی ثبت کنید.";

function isRecipeRejection(err: unknown): boolean {
  return getApiFieldErrors(err).some((field) =>
    field.code.includes("recipe_ingredient_missing")
  );
}

/**
 * A change the assistant wants to make through one of its tools.
 *
 * Confirming runs the tool: `POST /assistant/execute` with the arguments the
 * assistant sent and the server's `actionId`, which the server re-validates
 * before touching anything. A transient failure keeps the proposal as `failed`
 * with a retry button using the same id and args. A level-3 action additionally
 * asks the owner to retype the exact phrase the server put in the draft, and a
 * replayed response is silent — the first confirm already showed the toast.
 */
export default function AssistantActionCard({
  action,
}: {
  action: ProposedAction;
}) {
  const dispatch = useAppDispatch();
  const activeConversationId = useAppSelector(
    (state) => state.assistant.activeConversationId
  );
  const askInFlight = useAppSelector((state) => state.assistant.pending);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  // The wire went quiet mid-execute: the write may or may not have landed.
  // Shown until a retry (same `actionId`) or a reload settles it (§3.3).
  const [unknownResult, setUnknownResult] = useState(false);

  const recipe = action.recipe;
  // Level 3 is a deliberate second act: the server put an exact Persian phrase
  // in the draft and requires it verbatim on execute. No draft phrase means the
  // card cannot offer a safe confirmation at all.
  const needsConfirmation = action.risk === 3;
  const expectedConfirmation = action.confirmationText ?? "";
  const phraseMatched =
    !needsConfirmation ||
    (expectedConfirmation.length > 0 &&
      confirmation === expectedConfirmation);
  const expired = isActionExpired(action.expiresAt);
  const expiryTime = formatActionExpiry(action.expiresAt);
  const showConfirmationInput =
    needsConfirmation &&
    (action.status === "pending" || action.status === "failed");

  // The assistant's own recommendation seeds the master box, and every material
  // starts ticked: a recipe is what it says the dish needs, and the owner
  // removes what they disagree with.
  const [createRecipe, setCreateRecipe] = useState(
    recipe ? recipe.suggested : false
  );
  const [selection, setSelection] = useState<RecipeSelection>(() =>
    recipe ? initialRecipeSelection(recipe) : {}
  );

  // Always the server's array in the server's order, with the boxes merged in,
  // so the row a checkbox belongs to cannot drift from the row it toggles.
  const choices = useMemo(
    () => (recipe ? mergeSelectionFor(recipe.ingredients, selection) : []),
    [recipe, selection]
  );

  const executable = isExecutableTool(action);

  const confirm = async () => {
    // Guard on the property, not on `executable`: only the guard narrows
    // `action` to the tools the execute endpoint accepts. The same guards run
    // on the button, but a retry and a double click must not slip past them.
    if (
      busy ||
      expired ||
      !phraseMatched ||
      !isExecutableTool(action)
    ) {
      return;
    }
    setBusy(true);
    setUnknownResult(false);

    // `args.recipe` arrives in its PROPOSE shape (`suggested` / `reason` /
    // `matched`), which the execute validator rejects — an unknown key at any
    // depth is a 400. So it is dropped and rebuilt from the owner's answers,
    // and left off entirely when the recipe was declined.
    const args: Record<string, unknown> = { ...action.args };
    delete args.recipe;

    const executeRecipe = toExecuteRecipe(recipe, choices, createRecipe);
    if (executeRecipe) args.recipe = executeRecipe;

    try {
      const res = await dispatch(
        executeAssistant({
          tool: action.tool,
          args,
          // The server's UUID, never the React key `action.id`.
          actionId: action.actionId,
          risk: action.risk,
          ...(needsConfirmation ? { confirmationText: confirmation } : {}),
        })
      ).unwrap();

      const payload = res.data;
      // A replay is the same success the first click already announced: no
      // second toast, and no second write on the server either.
      if (!payload?.replayed) {
        if (payload?.ok === false || payload?.partial) {
          notifyError(payload.message, "بخشی از تغییر اعمال نشد.");
        } else {
          notifySuccess(res.message, "تغییر اعمال شد.");
        }
      }
      dispatch(actionConfirmed(action.id));
    } catch (err) {
      if (classifyExecuteFailure(err) === "unknown-result") {
        // No answer arrived: the change may already stand. Say so plainly,
        // recover the server-side state of this conversation first (§3.3),
        // and keep the same `actionId` for any retry — the server replays
        // it instead of writing twice.
        setUnknownResult(true);
        notifyError(
          err,
          "نتیجهٔ اجرا مشخص نیست؛ اتصال هنگام اجرا قطع شد. وضعیت گفتگو را بررسی می‌کنیم."
        );
        dispatch(actionFailed(action.id));
        // Recovery rewrites the transcript from the server, so it must not
        // run while another question is in flight — its user turn would be
        // wiped before its reply arrives. The note stays until then.
        if (activeConversationId && !askInFlight) {
          try {
            const res = await dispatch(
              loadAssistantConversation(activeConversationId)
            ).unwrap();
            if (res.data) {
              dispatch(
                conversationSelected({
                  id: res.data.id,
                  turns: res.data.messages,
                })
              );
            }
          } catch {
            // Recovery failed too: the unknown-result note stays on the
            // card, and a reload re-reads `actionStatus` from the server.
          }
        }
      } else {
        notifyError(
          err,
          isRecipeRejection(err)
            ? RECIPE_REJECTED
            : "اجرای این تغییر انجام نشد. دوباره تلاش کن."
        );
        // Keep the proposal — a failed execute is a retryable turn, not a
        // decision by the owner. Retrying reuses this same actionId and args.
        dispatch(actionFailed(action.id));
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleIngredient = (index: number) => {
    setSelection((current) => ({ ...current, [index]: !current[index] }));
  };

  return (
    <Card padded={false} className="mt-3 p-3 shadow-sm">
      {(action.status === "pending" || action.status === "failed") && (
        <div className="flex flex-wrap items-center gap-1.5 mb-2">
          <Badge tone="neutral">پیش‌نویس؛ هنوز اجرا نشده</Badge>
          <Badge tone="neutral">
            سطح ریسک: {formatNumber(action.risk)}
          </Badge>
        </div>
      )}
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-8 h-8 rounded-xl bg-ember-500 dark:bg-ember-600 text-white grid place-items-center shrink-0">
          <Wand2 className="w-4 h-4" />
        </span>
        <h2 className="min-w-0 text-sm font-semibold text-stone-900 dark:text-stone-100 break-words">
          {action.title}
        </h2>
      </div>

      <p className="text-xs text-stone-600 dark:text-stone-300 mt-1.5 break-words">
        {action.description}
      </p>

      <ul className="divide-y divide-stone-200 dark:divide-white/10 mt-2">
        {action.changes.map((change, index) => (
          <li
            key={`${change.label}-${index}`}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5 text-xs"
          >
            <span className="min-w-0 text-stone-600 dark:text-stone-300 break-words">
              {change.label}
            </span>
            <span className="flex items-center gap-2 shrink-0">
              {change.from && (
                <span className="text-stone-500 dark:text-stone-400 line-through">
                  {change.from}
                </span>
              )}
              <span className="font-semibold text-stone-900 dark:text-stone-100">
                {change.to}
              </span>
            </span>
          </li>
        ))}
      </ul>

      {recipe && (
        <section className="mt-3 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-100 dark:bg-white/5 p-2.5">
          <div className="flex items-start gap-2">
            <ChefHat size={16} className="text-ember-600 dark:text-ember-200 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                پیشنهاد رسپی
              </h3>
              <p className="text-xs text-stone-600 dark:text-stone-300 mt-0.5 break-words">
                {recipe.reason}
              </p>
            </div>
          </div>

          <label className="mt-2 flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer">
            <input
              type="checkbox"
              checked={createRecipe}
              onChange={(event) => setCreateRecipe(event.target.checked)}
              className="w-4 h-4 accent-ember-500"
            />
            <span className="font-medium">ساخت رسپی</span>
          </label>

          <ul className="mt-1.5 space-y-1.5">
            {choices.map((choice, index) => (
              <li
                key={`${choice.name}-${index}`}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 px-2 py-1.5 text-xs"
              >
                <span className="min-w-0 text-stone-700 dark:text-stone-300 break-words">
                  {choice.name}
                  <span
                    dir="ltr"
                    className="inline-block ms-2 text-stone-500 dark:text-stone-400"
                  >
                    {choice.qty} {choice.unit}
                  </span>
                </span>

                <span className="shrink-0 flex items-center gap-2">
                  {choice.matched ? (
                    <span className="text-stone-500 dark:text-stone-400">
                      موجود:{" "}
                      <span dir="ltr" className="inline-block">
                        {choice.currentStock} {choice.baseUnit}
                      </span>
                    </span>
                  ) : (
                    <label className="flex items-center gap-2 text-stone-600 dark:text-stone-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={choice.selected}
                        disabled={!createRecipe}
                        onChange={() => toggleIngredient(index)}
                        className="w-4 h-4 accent-ember-500 disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                      به انبار اضافه شود
                    </label>
                  )}
                </span>

                {!choice.matched && (
                  <span className="w-full text-xs text-red-600 dark:text-red-400">
                    در انبار موجود نیست
                  </span>
                )}
              </li>
            ))}
          </ul>

          {/* An unticked material travels as `createIfMissing: false`, which the
              server refuses for the WHOLE list. Better to say so before the
              click than after it. */}
          {createRecipe &&
            choices.some((choice) => !choice.matched && !choice.selected) && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                مواد تیک‌نخورده باعث رد شدن کل درخواست می‌شوند؛ همه را انتخاب کن یا
                «ساخت رسپی» را خاموش کن.
              </p>
            )}
        </section>
      )}

      {expiryTime && (
        <p
          className={`flex items-center gap-1.5 text-xs mt-3 ${
            expired
              ? "text-red-600 dark:text-red-400"
              : "text-stone-500 dark:text-stone-400"
          }`}
        >
          <Clock3 className="w-3.5 h-3.5 shrink-0" />
          {expired
            ? "اعتبار این پیشنهاد تمام شد؛ دوباره درخواست کن."
            : `اعتبار تا ساعت ${expiryTime}`}
        </p>
      )}

      {showConfirmationInput && (
        <div className="mt-3 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-100 dark:bg-white/5 p-2.5">
          <label
            htmlFor={`confirm-${action.id}`}
            className="text-xs font-medium text-stone-700 dark:text-stone-300"
          >
            برای تأیید، این عبارت را دقیقاً وارد کن:
          </label>
          <p className="text-xs font-semibold text-ember-700 dark:text-ember-200 mt-1 break-words">
            «{expectedConfirmation}»
          </p>
          <input
            id={`confirm-${action.id}`}
            type="text"
            dir="rtl"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            disabled={busy || expired}
            aria-required
            placeholder="عبارت تأیید"
            className="w-full py-2 px-3 mt-2 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 disabled:opacity-60 disabled:cursor-not-allowed"
          />
          {!phraseMatched && (
            <p className="text-xs text-stone-600 dark:text-stone-300 mt-1.5">
              تا وارد شدن عبارت دقیق، دکمه تأیید غیرفعال است.
            </p>
          )}
        </div>
      )}

      {action.status === "pending" || action.status === "failed" ? (
        <>
          {action.status === "failed" && (
            <Badge tone="danger" className="mt-3">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>اجرای تغییر انجام نشد؛ پیشنهاد هنوز روی میز است.</span>
            </Badge>
          )}
          {unknownResult && action.status === "failed" && (
            <p
              role="status"
              className="mt-2 rounded-xl bg-amber-100 dark:bg-amber-500/15 px-2.5 py-2 text-xs text-amber-800 dark:text-amber-300 break-words"
            >
              نتیجهٔ اجرا نامعلوم است؛ ممکن است تغییر اعمال شده باشد. آخرین
              وضعیت گفتگو از سرور خوانده شده است و تلاش دوباره با همان
              شناسهٔ پیشنهاد انجام می‌شود، نه با یک تغییر تازه.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 mt-3">
            {executable ? (
              <>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={confirm}
                  disabled={busy || expired || !phraseMatched}
                  className="min-h-11 gap-2"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                  ) : action.status === "failed" ? (
                    <RotateCcw className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  {busy
                    ? "در حال اجرا..."
                    : action.status === "failed"
                      ? "تلاش دوباره"
                      : "تأیید و اجرا"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => dispatch(actionDismissed(action.id))}
                  disabled={busy}
                  className="min-h-11"
                >
                  انصراف
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => dispatch(actionDismissed(action.id))}
                className="min-h-11"
              >
                بستن
              </Button>
            )}
          </div>

          {!executable && (
            <p className="text-xs text-stone-600 dark:text-stone-300 mt-2">
              این پیشنهاد فقط گزارش است و از این‌جا اجرا نمی‌شود.
            </p>
          )}
        </>
      ) : action.status === "applied" ? (
        <Badge tone="success" className="mt-3">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>تأیید شد و تغییر اعمال شد.</span>
        </Badge>
      ) : (
        <Badge tone="neutral" className="mt-3">
          <XCircle className="w-4 h-4 shrink-0" />
          {/* Only an owner cancellation lands here now: a transient server
              failure stays `failed` above so the same proposal can be retried. */}
          <span>این پیشنهاد بسته شد و هیچ تغییری اعمال نشد.</span>
        </Badge>
      )}
    </Card>
  );
}
