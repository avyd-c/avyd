import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/libs/api";

vi.mock("@/libs/api", () => ({
  api: {
    get: vi.fn(),
  },
  unwrap: (envelope: unknown) => (envelope as { data: unknown }).data,
  getErrorMessage: (err: unknown) =>
    (err as { response?: { data?: { message?: string } } } | null)?.response
      ?.data?.message ??
    (err as { message?: string } | null)?.message ??
    "خطای ناشناخته",
  getHttpStatus: (err: unknown) =>
    (err as { response?: { status?: number } })?.response?.status,
}));

import { useAuditStore } from "./audit-store";
import type { AuditLog } from "@/libs/audit";

const log: AuditLog = {
  id: "a1",
  actorId: "actor-1",
  ownerId: null,
  action: "audit.user_updated",
  targetType: "user",
  targetId: "target-1",
  details: { isActive: false },
  createdAt: "2026-01-01T10:00:00.000Z",
};

interface Meta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

function envelope<T>(data: T, meta?: Meta) {
  return { data: { success: true, data, message: "ok", statusCode: 200, meta } };
}

/** A promise resolved by hand, for controlling response ordering in a test. */
function deferred<T>() {
  const holder: { resolve?: (value: T) => void } = {};
  const promise = new Promise<T>((resolve) => {
    holder.resolve = resolve;
  });
  return {
    promise,
    resolve: (value: T) => holder.resolve?.(value),
  };
}

describe("audit-store", () => {
  beforeEach(() => {
    useAuditStore.setState({
      logs: [],
      total: 0,
      totalPages: 0,
      pending: false,
      error: null,
      status: undefined,
    });
    vi.mocked(api.get).mockReset();
  });

  it("stores a page and its meta", async () => {
    vi.mocked(api.get).mockResolvedValue(
      envelope([log], { page: 1, limit: 20, total: 21, totalPages: 2 }),
    );

    const ok = await useAuditStore.getState().fetchAuditLogs({
      page: 1,
      limit: 20,
    });

    expect(ok).toBe(true);
    expect(useAuditStore.getState().logs).toEqual([log]);
    expect(useAuditStore.getState().total).toBe(21);
    expect(useAuditStore.getState().totalPages).toBe(2);
    expect(useAuditStore.getState().pending).toBe(false);
  });

  it("sends only the declared DTO keys", async () => {
    vi.mocked(api.get).mockResolvedValue(envelope([]));

    await useAuditStore.getState().fetchAuditLogs({
      action: "all",
      actorId: " ",
      ownerId: "",
      page: 2,
      limit: 20,
    });

    expect(vi.mocked(api.get).mock.calls[0][0]).toBe("/audit");
    expect(vi.mocked(api.get).mock.calls[0][1]?.params).toEqual({
      page: 2,
      limit: 20,
    });
  });

  it("records the HTTP status and message of a 403", async () => {
    vi.mocked(api.get).mockRejectedValue({
      response: { status: 403, data: { message: "دسترسی ندارید" } },
    });

    const ok = await useAuditStore.getState().fetchAuditLogs({
      page: 1,
      limit: 20,
    });

    expect(ok).toBe(false);
    expect(useAuditStore.getState().status).toBe(403);
    expect(useAuditStore.getState().error).toBe("دسترسی ندارید");
    expect(useAuditStore.getState().pending).toBe(false);
  });

  it("ignores a stale response that resolves after the newer one", async () => {
    const olderLog = { ...log, id: "older" };
    const newerLog = { ...log, id: "newer" };
    const older = deferred<unknown>();
    const newer = deferred<unknown>();

    vi.mocked(api.get)
      .mockReturnValueOnce(older.promise as never)
      .mockReturnValueOnce(newer.promise as never);

    const olderCall = useAuditStore
      .getState()
      .fetchAuditLogs({ page: 1, limit: 20 });
    const newerCall = useAuditStore
      .getState()
      .fetchAuditLogs({ page: 2, limit: 20 });

    // The newer request resolves first, then the older one lands late.
    newer.resolve(envelope([newerLog]));
    await newerCall;
    older.resolve(envelope([olderLog]));
    await olderCall;

    expect(useAuditStore.getState().logs).toEqual([newerLog]);
    expect(useAuditStore.getState().pending).toBe(false);
  });
});
