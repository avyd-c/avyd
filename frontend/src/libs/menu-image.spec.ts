import { describe, expect, it, afterEach } from "vitest";
import {
  getUploadUrl,
  getUploadVariantUrl,
  getPublicMenuUrl,
} from "./menu-image";

const BASE = "/api";

describe("getUploadUrl", () => {
  const prev = process.env.NEXT_PUBLIC_API_URL;

  afterEach(() => {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = prev;
  });

  it("maps both recorded spellings to the same URL", () => {
    process.env.NEXT_PUBLIC_API_URL = BASE;

    expect(getUploadUrl("uploads/media/a.jpg")).toBe(
      "/api/uploads/media/a.jpg"
    );
    // Legacy rows record a `./` prefix: same bytes, same URL.
    expect(getUploadUrl("./uploads/media/a.jpg")).toBe(
      "/api/uploads/media/a.jpg"
    );
  });

  it("strips a leading slash and a trailing-slash base", () => {
    process.env.NEXT_PUBLIC_API_URL = `${BASE}/`;

    expect(getUploadUrl("/uploads/media/a.jpg")).toBe(
      "/api/uploads/media/a.jpg"
    );
  });

  it("answers empty for a missing path so callers can branch on it", () => {
    process.env.NEXT_PUBLIC_API_URL = BASE;

    expect(getUploadUrl(null)).toBe("");
    expect(getUploadUrl(undefined)).toBe("");
    expect(getUploadUrl("")).toBe("");
  });

  it("builds a host-relative URL when no base is configured", () => {
    delete process.env.NEXT_PUBLIC_API_URL;

    expect(getUploadUrl("uploads/media/a.jpg")).toBe("/uploads/media/a.jpg");
  });
});

describe("getPublicMenuUrl", () => {
  it("encodes the slug into a relative menu URL", () => {
    expect(getPublicMenuUrl("my menu")).toBe("/menu/my%20menu");
  });

  it("appends ?table when a table number is given", () => {
    expect(getPublicMenuUrl("my menu", 3)).toBe("/menu/my%20menu?table=3");
    expect(getPublicMenuUrl("slug", "5")).toBe("/menu/slug?table=5");
    expect(getPublicMenuUrl("slug")).toBe("/menu/slug");
  });
});

describe("getUploadVariantUrl", () => {
  const prev = process.env.NEXT_PUBLIC_API_URL;

  afterEach(() => {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = prev;
  });

  it("inserts the variant before the extension", () => {
    process.env.NEXT_PUBLIC_API_URL = BASE;

    expect(getUploadVariantUrl("uploads/media/a.jpg", "thumb")).toBe(
      "/api/uploads/media/a.thumb.jpg"
    );
    expect(getUploadVariantUrl("./uploads/media/a.webp", "medium")).toBe(
      "/api/uploads/media/a.medium.webp"
    );
  });

  it("appends the variant when the path has no extension", () => {
    process.env.NEXT_PUBLIC_API_URL = BASE;

    expect(getUploadVariantUrl("uploads/media/a", "thumb")).toBe(
      "/api/uploads/media/a.thumb"
    );
  });

  it("answers empty for a missing path", () => {
    expect(getUploadVariantUrl(null, "thumb")).toBe("");
    expect(getUploadVariantUrl("", "medium")).toBe("");
  });
});
