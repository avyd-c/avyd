#!/usr/bin/env node
// Blog schedule publisher for avyd.ir (Asia/Tehran queue in docs/content/queue.json).
//
// Publishes ONLY already-approved CMS revisions whose scheduled time has
// passed, then verifies the public URL. Credentials come from the environment
// (cron loads them via `node --env-file=...`); they are never stored in this
// repo. Run state lives outside the repo (BLOG_STATE_FILE) so a publish that
// already verified is never sent twice. `--dry-run` prints due items and
// changes nothing (no login).
import { readFileSync, writeFileSync, renameSync, existsSync, openSync, closeSync, unlinkSync, statSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API_BASE = (process.env.AVYD_API_BASE ?? "https://avyd.ir/api").replace(/\/$/, "");
const PUBLIC_BASE = (process.env.AVYD_PUBLIC_BASE ?? "https://avyd.ir").replace(/\/$/, "");
const QUEUE_FILE = process.env.BLOG_QUEUE_FILE ?? join(ROOT, "docs/content/queue.json");
const STATE_FILE =
  process.env.BLOG_STATE_FILE ?? join(process.env.HOME ?? ROOT, ".avyd/blog-schedule-state.json");
const DRY_RUN = process.argv.includes("--dry-run");

const nowArg = process.argv.indexOf("--now");
const NOW = nowArg >= 0 && process.argv[nowArg + 1] ? new Date(process.argv[nowArg + 1]) : new Date();
if (Number.isNaN(NOW.getTime())) {
  console.error(`blog-schedule: invalid --now value`);
  process.exit(2);
}

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

function saveState(state) {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  const tmp = `${STATE_FILE}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(tmp, STATE_FILE);
}

const LOCK_FILE = `${STATE_FILE}.lock`;
function acquireLock() {
  try {
    const fd = openSync(LOCK_FILE, "wx");
    closeSync(fd);
    return true;
  } catch {
    // A stale lock (>10 min) is from a dead run; take over.
    try {
      if (Date.now() - statSync(LOCK_FILE).mtimeMs > 10 * 60 * 1000) {
        unlinkSync(LOCK_FILE);
        const fd = openSync(LOCK_FILE, "wx");
        closeSync(fd);
        return true;
      }
    } catch {}
    return false;
  }
}

let cookie = "";
async function api(method, path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      "Accept-Language": "fa",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  if (setCookies.length) cookie = setCookies.map((c) => c.split(";")[0]).join("; ");
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json };
}

async function publicStatus(slug) {
  try {
    const res = await fetch(`${PUBLIC_BASE}/blog/articles/${encodeURIComponent(slug)}`, {
      headers: { "Accept-Language": "fa" },
    });
    const body = await res.text();
    const ok = res.status === 200 && body.includes(`/blog/articles/${slug}`);
    return { status: res.status, ok };
  } catch (e) {
    return { status: 0, ok: false, error: String(e) };
  }
}

async function login() {
  // Throws instead of process.exit: callers hold the lock file, and
  // process.exit inside try/finally orphans it until the stale takeover.
  const phone = process.env.AVYD_ADMIN_PHONE;
  const password = process.env.AVYD_ADMIN_PASSWORD;
  if (!phone || !password) {
    throw new Error("AVYD_ADMIN_PHONE / AVYD_ADMIN_PASSWORD not set (refusing to publish)");
  }
  const { status } = await api("POST", "/auth/login-with-password", { phonenumber: phone, password });
  if (!(status >= 200 && status < 300) || !cookie) {
    throw new Error(`login failed (HTTP ${status})`);
  }
  const me = await api("GET", "/auth/me");
  const role = me.json?.data?.user?.role ?? me.json?.data?.role;
  if (role !== "admin") {
    throw new Error("login ok but role is not admin (refusing to publish)");
  }
}

async function publishItem(item) {
  const url = `${PUBLIC_BASE}/blog/articles/${item.slug}`;
  // Already public? Verify instead of re-sending (ambiguous-state rule).
  const before = await publicStatus(item.slug);
  if (before.ok) return { verified: true, url, note: "already public" };

  let detail = (await api("GET", `/admin/blog/articles/${item.articleId}`)).json?.data;
  if (!detail || detail.slug !== item.slug) throw new Error(`admin detail missing/mismatched for ${item.slug}`);
  if (detail.state === "published") {
    const after = await publicStatus(item.slug);
    if (after.ok) return { verified: true, url, note: "published, public check" };
    throw new Error(`published in CMS but public URL not ok (HTTP ${after.status})`);
  }
  const revision = detail.workingRevision;
  if (!revision || revision.reviewState !== "approved") {
    throw new Error(`revision not approved (state=${revision?.reviewState ?? "none"})`);
  }

  const body = {
    revisionId: revision.id,
    expectedVersion: detail.version,
    idempotencyKey: `schedule:${item.content_id}`.slice(0, 80),
  };
  let pub = await api("POST", `/admin/blog/articles/${item.articleId}/publish`, body);
  if (pub.status === 409) {
    // One retry only after re-checking target state (version may have moved).
    detail = (await api("GET", `/admin/blog/articles/${item.articleId}`)).json?.data;
    const rev2 = detail?.workingRevision;
    if (detail?.state !== "published" && rev2?.reviewState === "approved") {
      pub = await api("POST", `/admin/blog/articles/${item.articleId}/publish`, {
        revisionId: rev2.id,
        expectedVersion: detail.version,
        idempotencyKey: body.idempotencyKey,
      });
    }
  }
  if (!(pub.status >= 200 && pub.status < 300)) {
    throw new Error(`publish HTTP ${pub.status}: ${JSON.stringify(pub.json)?.slice(0, 200)}`);
  }
  const after = await publicStatus(item.slug);
  if (!after.ok) throw new Error(`publish accepted but public URL not verified (HTTP ${after.status})`);
  return { verified: true, url };
}

async function main() {
  const queue = readJson(QUEUE_FILE, null);
  if (!queue || !Array.isArray(queue.items)) {
    console.error(`blog-schedule: queue not found or invalid: ${QUEUE_FILE}`);
    process.exit(2);
  }
  const state = readJson(STATE_FILE, {});
  const due = queue.items.filter((item) => {
    if (!item.content_id || !item.slug || !item.articleId || !item.scheduledAt) return false;
    if (state[item.content_id]?.status === "published") return false;
    const at = new Date(item.scheduledAt);
    return !Number.isNaN(at.getTime()) && at.getTime() <= NOW.getTime();
  });

  if (DRY_RUN) {
    for (const item of due) console.log(`due  ${item.content_id}  ${item.slug}  at ${item.scheduledAt}`);
    console.log(`blog-schedule dry-run: ${due.length} due item(s), nothing published`);
    return;
  }
  if (due.length === 0) {
    console.log("blog-schedule: nothing due");
    return;
  }

  if (!acquireLock()) {
    console.log("blog-schedule: another run holds the lock, skipping");
    return;
  }
  try {
    await login();
    let failed = 0;
    for (const item of due) {
      try {
        const result = await publishItem(item);
        state[item.content_id] = { status: "published", verifiedAt: NOW.toISOString(), url: result.url };
        saveState(state);
        console.log(`published+verified  ${item.content_id}  ${result.url}`);
      } catch (e) {
        failed += 1;
        console.error(`FAILED  ${item.content_id}: ${e.message}`);
      }
    }
    if (failed > 0) process.exitCode = 1;
  } catch (e) {
    console.error(`blog-schedule: ${e.message}`);
    process.exitCode = 1;
  } finally {
    try {
      unlinkSync(LOCK_FILE);
    } catch {}
  }
}

await main();
