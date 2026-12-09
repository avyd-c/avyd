import { afterEach, describe, expect, it, vi } from "vitest";
import { buildImageUrl } from "./image-url";

describe("buildImageUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("prefixes a stored path with the API base URL", () => {
    vi.stubEnv("VITE_API_URL", "http://localhost:5000");
    expect(buildImageUrl("uploads/logos/x.png")).toBe(
      "http://localhost:5000/uploads/logos/x.png",
    );
  });

  it("falls back to the relative /api base when no env is set", () => {
    expect(buildImageUrl("uploads/logos/x.png")).toBe("/api/uploads/logos/x.png");
  });
});
