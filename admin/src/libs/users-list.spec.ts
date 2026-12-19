import { describe, expect, it } from "vitest";
import { clampUserPage, createLatestRequest } from "./users-list";

const PAGE_SIZE = 10;

describe("clampUserPage", () => {
  it("moves to the previous page after deleting the last row of the last page", () => {
    // 21 rows over 3 pages, the only row on page 3 was deleted.
    expect(clampUserPage(3, 20, PAGE_SIZE)).toBe(2);
  });

  it("keeps the page when rows remain on it", () => {
    expect(clampUserPage(2, 20, PAGE_SIZE)).toBe(2);
    expect(clampUserPage(2, 11, PAGE_SIZE)).toBe(2);
  });

  it("keeps page 1 when the list is empty", () => {
    expect(clampUserPage(1, 0, PAGE_SIZE)).toBe(1);
  });

  it("falls back to page 1 when a later page is empty", () => {
    expect(clampUserPage(3, 0, PAGE_SIZE)).toBe(1);
  });

  it("never returns a page below 1", () => {
    expect(clampUserPage(0, 20, PAGE_SIZE)).toBe(1);
    expect(clampUserPage(-2, 20, PAGE_SIZE)).toBe(1);
  });

  it("keeps the page when the total is not yet known to be smaller", () => {
    expect(clampUserPage(1, 1, PAGE_SIZE)).toBe(1);
    expect(clampUserPage(4, 31, PAGE_SIZE)).toBe(4);
  });
});

describe("createLatestRequest", () => {
  it("accepts the first request", () => {
    const requests = createLatestRequest();
    expect(requests.isLatest(requests.start())).toBe(true);
  });

  it("ignores the stale response once a newer request started", () => {
    const requests = createLatestRequest();
    const older = requests.start();
    const newer = requests.start();
    expect(requests.isLatest(older)).toBe(false);
    expect(requests.isLatest(newer)).toBe(true);
  });

  it("drops the current request on invalidate (effect cleanup)", () => {
    const requests = createLatestRequest();
    const token = requests.start();
    requests.invalidate();
    expect(requests.isLatest(token)).toBe(false);
  });

  it("starts a fresh request after invalidate", () => {
    const requests = createLatestRequest();
    requests.start();
    requests.invalidate();
    const next = requests.start();
    expect(requests.isLatest(next)).toBe(true);
  });

  it("keeps a single winner after three overlapping requests", () => {
    const requests = createLatestRequest();
    const first = requests.start();
    const second = requests.start();
    const third = requests.start();
    expect(requests.isLatest(first)).toBe(false);
    expect(requests.isLatest(second)).toBe(false);
    expect(requests.isLatest(third)).toBe(true);
  });
});
