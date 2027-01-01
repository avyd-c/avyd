// Mock avyd CMS for blog-schedule.spec.sh — loopback only, in-memory state.
import { createServer } from "node:http";

const port = Number(process.env.MOCK_PORT ?? 0);
let publishCalls = 0;
let published = false;
const ARTICLE_ID = "11111111-1111-1111-1111-111111111111";
const REVISION_ID = "22222222-2222-2222-2222-222222222222";

function detail() {
  return {
    id: ARTICLE_ID,
    slug: "cafe-qr-menu-setup",
    state: published ? "published" : "draft",
    version: published ? 4 : 3,
    workingRevision: { id: REVISION_ID, reviewState: "approved" },
  };
}

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = raw ? JSON.parse(raw) : {};
    if (req.method === "POST" && url.pathname === "/api/auth/login-with-password") {
      if (!body.phonenumber || !body.password) return send(400, { success: false });
      if (body.password === "wrong-password") return send(401, { success: false, message: "wrong password" });
      return send(201, { success: true, data: { user: { role: "admin" } } }, { "Set-Cookie": "accessToken=mock; HttpOnly; Path=/" });
    }
    if (req.method === "GET" && url.pathname === "/api/auth/me") {
      if (!String(req.headers.cookie ?? "").includes("accessToken=mock")) return send(401, { success: false });
      return send(200, { success: true, data: { user: { role: "admin" } } });
    }
    if (req.method === "GET" && url.pathname === `/api/admin/blog/articles/${ARTICLE_ID}`) {
      if (!String(req.headers.cookie ?? "").includes("accessToken=mock")) return send(401, { success: false });
      return send(200, { success: true, data: detail() });
    }
    if (req.method === "POST" && url.pathname === `/api/admin/blog/articles/${ARTICLE_ID}/publish`) {
      if (!String(req.headers.cookie ?? "").includes("accessToken=mock")) return send(401, { success: false });
      if (body.revisionId !== REVISION_ID || body.expectedVersion !== 3) return send(409, { success: false, message: "conflict" });
      publishCalls += 1;
      published = true;
      return send(200, { success: true, data: detail() });
    }
    if (req.method === "GET" && url.pathname === "/__stats") return send(200, { publishCalls, published });
    if (req.method === "GET" && url.pathname === "/blog/articles/cafe-qr-menu-setup") {
      if (!published) return send(404, { success: false });
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end('<html><head><link rel="canonical" href="http://x/blog/articles/cafe-qr-menu-setup"></head><body>ok</body></html>');
    }
    return send(404, { success: false });
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`MOCK_PORT=${server.address().port}`);
});
