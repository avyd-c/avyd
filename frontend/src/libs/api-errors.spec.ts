import { describe, it, expect, vi } from "vitest";
import {
  applyFieldErrors,
  getApiFieldErrors,
  getApiMessage,
  getPlanLimitRequiredPlan,
  isApiEnvelopeError,
  isBareEnvelope,
  isPlanLimitError,
} from "./api-errors";
import type { ApiResponse } from "@/types/api";

/** An axios-shaped failure carrying our envelope with two field errors. */
function axiosFieldError() {
  return {
    response: {
      data: {
        statusCode: 400,
        success: false,
        message: "ورودی نامعتبر است.",
        data: null,
        errors: [
          { field: "name", code: "validation.isString", message: "متن باشد." },
          {
            field: "items.0.qty",
            code: "order.quantity_positive",
            message: "مقدار مثبت باشد.",
          },
        ],
      } satisfies ApiResponse,
    },
  };
}

function formMock() {
  return { setError: vi.fn() };
}

describe("getApiFieldErrors", () => {
  it("returns the envelope errors in order", () => {
    const errors = getApiFieldErrors(axiosFieldError());

    expect(errors).toHaveLength(2);
    expect(errors[0].field).toBe("name");
    expect(errors[1].field).toBe("items.0.qty");
  });

  it("returns an empty array for a network error without a response", () => {
    expect(getApiFieldErrors(new Error("Network Error"))).toEqual([]);
  });

  it("returns an empty array for a bare rejection without errors", () => {
    // Thunks reject with the envelope itself; a success-shaped message with
    // `data: null` and no `meta`/`errors` must not crash the reader.
    const bare = {
      statusCode: 400,
      success: false,
      message: "ورودی نامعتبر است.",
      data: null,
    } satisfies ApiResponse;

    expect(getApiFieldErrors(bare)).toEqual([]);
  });
});

describe("getApiMessage", () => {
  it("prefers the envelope message over the axios message", () => {
    const err = {
      ...axiosFieldError(),
      message: "Request failed with status code 400",
    };

    expect(getApiMessage(err)).toBe("ورودی نامعتبر است.");
  });

  it("falls back for a network error without a response", () => {
    expect(getApiMessage(new Error("Network Error"))).toBe(
      "Network Error",
    );
    expect(getApiMessage({}, "خطای ناشناخته رخ داد")).toBe(
      "خطای ناشناخته رخ داد",
    );
  });
});

describe("applyFieldErrors", () => {
  it("sets a dotted path verbatim on the form", () => {
    const form = formMock();

    const count = applyFieldErrors(axiosFieldError(), form);

    expect(count).toBe(2);
    expect(form.setError).toHaveBeenCalledWith("name", {
      type: "server",
      message: "متن باشد.",
    });
    // Backend `items.0.qty` is already the react-hook-form path — no mapping.
    expect(form.setError).toHaveBeenCalledWith("items.0.qty", {
      type: "server",
      message: "مقدار مثبت باشد.",
    });
  });

  it("maps a body-level error onto the form root", () => {
    const form = formMock();
    const err = {
      response: {
        data: {
          statusCode: 400,
          success: false,
          message: "ورودی نامعتبر است.",
          data: null,
          errors: [
            {
              field: "(body)",
              code: "validation.unknownValue",
              message: "بدنه نامعتبر است.",
            },
          ],
        } satisfies ApiResponse,
      },
    };

    expect(applyFieldErrors(err, form)).toBe(1);
    expect(form.setError).toHaveBeenCalledWith("root", {
      type: "server",
      message: "بدنه نامعتبر است.",
    });
  });

  it("sets nothing and returns zero when there are no field errors", () => {
    const form = formMock();

    expect(applyFieldErrors(new Error("Network Error"), form)).toBe(0);
    expect(form.setError).not.toHaveBeenCalled();
  });
});

describe("envelope guards", () => {
  it("tells an axios error apart from a bare envelope", () => {
    expect(isApiEnvelopeError(axiosFieldError())).toBe(true);
    expect(isBareEnvelope(axiosFieldError())).toBe(false);

    const bare = { message: "boom", data: null };
    expect(isApiEnvelopeError(bare)).toBe(false);
    expect(isBareEnvelope(bare)).toBe(true);
  });
});

describe("getPlanLimitRequiredPlan", () => {
  it("reads requiredPlan from an axios 403 carrying the translated message", () => {
    const err = {
      response: {
        data: {
          statusCode: 403,
          success: false,
          message:
            "پلن فعلی شما امکان این عملیات را نمی‌دهد. برای ادامه، پلن خود را ارتقا دهید.",
          data: null,
          requiredPlan: "pro",
        },
      },
    };

    expect(getPlanLimitRequiredPlan(err)).toBe("pro");
    expect(isPlanLimitError(err)).toBe(true);
  });

  it("reads requiredPlan from a bare thunk rejection (null = top plan)", () => {
    const bare = {
      statusCode: 403,
      success: false,
      message: "Your current plan does not allow this action.",
      data: null,
      requiredPlan: null,
    };

    expect(getPlanLimitRequiredPlan(bare)).toBeNull();
    expect(isPlanLimitError(bare)).toBe(true);
  });

  it("returns undefined when requiredPlan is absent", () => {
    expect(getPlanLimitRequiredPlan(axiosFieldError())).toBeUndefined();
    expect(isPlanLimitError(axiosFieldError())).toBe(false);
    expect(getPlanLimitRequiredPlan(new Error("Network Error"))).toBeUndefined();
  });
});
