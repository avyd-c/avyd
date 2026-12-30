import { describe, it, expect } from "vitest";
import {
  dashboardScrollKey,
  scrollerScrollKey,
  scrollTopForNavigation,
} from "./scroll-restoration";

describe("dashboardScrollKey", () => {
  it("keys a bare pathname by itself", () => {
    expect(dashboardScrollKey("/dashboard/orders", "")).toBe(
      "/dashboard/orders"
    );
  });

  it("keeps the query string, with or without the leading ?", () => {
    expect(dashboardScrollKey("/dashboard/orders", "?page=2")).toBe(
      "/dashboard/orders?page=2"
    );
    expect(dashboardScrollKey("/dashboard/orders", "page=2")).toBe(
      "/dashboard/orders?page=2"
    );
  });

  it("separates scrollers that share one page", () => {
    expect(scrollerScrollKey("/dashboard/settings/profile", "main")).toBe(
      "/dashboard/settings/profile::main"
    );
    expect(
      scrollerScrollKey("/dashboard/settings/profile", "settings-content")
    ).not.toBe(scrollerScrollKey("/dashboard/settings/profile", "main"));
  });
});

describe("scrollTopForNavigation", () => {
  it("starts every forward navigation at the top, saved offset or not", () => {
    expect(
      scrollTopForNavigation({
        isPopNavigation: false,
        savedTop: 480,
        hasHash: false,
      })
    ).toBe(0);
    expect(
      scrollTopForNavigation({
        isPopNavigation: false,
        savedTop: null,
        hasHash: false,
      })
    ).toBe(0);
  });

  it("restores the saved offset on Back/Forward", () => {
    expect(
      scrollTopForNavigation({
        isPopNavigation: true,
        savedTop: 480,
        hasHash: false,
      })
    ).toBe(480);
    expect(
      scrollTopForNavigation({
        isPopNavigation: true,
        savedTop: 0,
        hasHash: false,
      })
    ).toBe(0);
  });

  it("falls back to the top when a Back target was never scrolled", () => {
    expect(
      scrollTopForNavigation({
        isPopNavigation: true,
        savedTop: undefined,
        hasHash: false,
      })
    ).toBe(0);
    expect(
      scrollTopForNavigation({
        isPopNavigation: true,
        savedTop: Number.NaN,
        hasHash: false,
      })
    ).toBe(0);
    expect(
      scrollTopForNavigation({
        isPopNavigation: true,
        savedTop: -12,
        hasHash: false,
      })
    ).toBe(0);
  });

  it("never overrides an in-page hash anchor", () => {
    expect(
      scrollTopForNavigation({
        isPopNavigation: false,
        savedTop: 480,
        hasHash: true,
      })
    ).toBeNull();
    expect(
      scrollTopForNavigation({
        isPopNavigation: true,
        savedTop: 480,
        hasHash: true,
      })
    ).toBeNull();
  });
});
