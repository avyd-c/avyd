import { describe, expect, it } from "vitest";
import { MAX_STARS, starRatingLabel } from "./star-label";

describe("starRatingLabel", () => {
  it("announces a full rating in Persian digits", () => {
    expect(starRatingLabel(5)).toBe("امتیاز ۵ از ۵");
    expect(MAX_STARS).toBe(5);
  });

  it("announces a partial rating", () => {
    expect(starRatingLabel(3)).toBe("امتیاز ۳ از ۵");
  });

  it("follows a non-default scale", () => {
    expect(starRatingLabel(4, 10)).toBe("امتیاز ۴ از ۱۰");
  });
});
