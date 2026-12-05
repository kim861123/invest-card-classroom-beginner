// Vercel 서버리스 경로 검증: 포트 상시 구동 없이 요청마다 상태를 복원하고,
// 인스턴스 간 저장 충돌을 자동 재시도하며, 정적 자산과 API가 같은 핸들러로 동작하는지 확인합니다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TABLE = "/rest/v1/classroom_beginner_state";

function listen(server) {
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}
function close(server) { return new Promise(resolve => server.close(resolve)); }

test("Vercel 서버리스: 상시 프로세스 없이 상태 복원·정적 자산·충돌 재시도", async () => {
  let row = null, writes = 0, conflictNextWrite = false;
  const dbServer = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
    const url = new URL(req.url, "http://localhost");
    res.setHeader("Content-Type", "application/json");
    if (req.headers.apikey !== "sb_secret_vercel_test") {
      res.writeHead(401); return res.end(JSON.stringify({ message: "wrong key" }));
    }
    if (url.pathname !== TABLE) { res.writeHead(404); return res.end("{}"); }
    if (req.method === "GET") {
      const select = url.searchParams.get("select") || "";
      const out = row ? [{ id: row.id, version: row.version, ...(select.includes("snapshot") ? { snapshot: row.snapshot } : {}) }] : [];
      return res.end(JSON.stringify(out));
    }
    if (req.method === "POST") {
      if (!row) row = body[0];
      res.writeHead(201); return res.end("");
    }
    if (req.method === "PATCH") {
      const expected = Number(String(url.searchParams.get("version")).replace("eq.", ""));
      if (conflictNextWrite) {
        conflictNextWrite = false;
        row = { ...row, version: row.version + 1, snapshot: { ...row.snapshot, version: row.version + 1 } };
        return res.end("[]");
      }
      if (!row || row.version !== expected) return res.end("[]");
      row = { ...row, ...body };
      writes++;
      return res.end(JSON.stringify([{ version: row.version }]));
    }
    res.writeHead(405); res.end("{}");
  });
  const dbPort = await listen(dbServer);

  process.env.VERCEL = "1";
  process.env.TEACHER_PASSWORD = "VercelServerlessTest!2026";
  process.env.STORAGE_BACKEND = "supabase";
  process.env.SUPABASE_URL = `http://127.0.0.1:${dbPort}`;
  process.env.SUPABASE_SECRET_KEY = "sb_secret_vercel_test";
  delete process.env.PUBLIC_BASE_URL;
  delete process.env.RENDER_EXTERNAL_URL;

  const { default: handler } = await import("../api/index.mjs");
  // Vercel처럼 프록시 뒤에서 실행되는 상황을 만듭니다(소켓은 TLS가 아님).
  const appServer = createServer((req, res) => {
    req.headers["x-forwarded-proto"] = "https";
    handler(req, res);
  });
  const appPort = await listen(appServer);
  const base = `http://127.0.0.1:${appPort}`;
  const cookieFor = response => response.headers.get("set-cookie")?.split(";")[0];
  async function request(route, body, cookie, raw = false) {
    const res = await fetch(base + route, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    if (raw) return res;
    const data = await res.json().catch(() => null);
    return { status: res.status, data, cookie: cookieFor(res) };
  }

  try {
    const health = await request("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const guest = await request("/api/state");
    assert.equal(guest.status, 200);
    assert.equal(guest.data.role, "guest");
    assert.equal(guest.data.realtime, false, "서버리스는 주기 새로고침 모드여야 합니다.");

    const events = await request("/api/events");
    assert.equal(events.status, 200);
    assert.equal(events.data.realtime, false);

    const page = await request("/join", undefined, undefined, true);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") || "", /text\/html/);
    assert.match(await page.text(), /<html/i);

    const card = await request("/cards/XLE.webp", undefined, undefined, true);
    assert.equal(card.status, 200);
    assert.equal(card.headers.get("content-type"), "image/webp");
    assert.ok((await card.arrayBuffer()).byteLength > 1000);

    const login = await request("/api/login", { password: "VercelServerlessTest!2026" });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    assert.match(cookieFor({ headers: new Headers({ "set-cookie": login.cookie }) }) || "", /invest_session=/);
    const teacher = await request("/api/state", undefined, login.cookie);
    assert.equal(teacher.data.role, "teacher");
    const pin = teacher.data.room.pin;
    assert.match(teacher.data.room.joinUrl, /^https:\/\/.+\/join$/, "프록시 뒤에서도 https 참가 주소여야 합니다.");

    const a = await request("/api/join", { pin, name: "서버리스A", members: ["가"] });
    const b = await request("/api/join", { pin, name: "서버리스B", members: ["나"] });
    assert.equal(a.status, 200, JSON.stringify(a.data));
    assert.equal(b.status, 200, JSON.stringify(b.data));
    assert.equal((await request("/api/team", { action: "draw", mode: "even" }, a.cookie)).status, 200);
    assert.equal((await request("/api/team", { action: "draw", mode: "even" }, b.cookie)).status, 200);
    assert.ok(writes >= 3);

    // 다른 인스턴스가 먼저 저장한 상황: 다음 요청은 자동으로 최신 상태를 읽어야 합니다.
    row = { ...row, version: row.version + 1, snapshot: { ...row.snapshot, version: row.version + 1, pin: "777777" } };
    const synced = await request("/api/state", undefined, login.cookie);
    assert.equal(synced.data.version, row.version);
    assert.equal(synced.data.room.pin, "777777");

    // 같은 순간에 두 인스턴스가 저장을 시도한 상황: 재시도로 성공해야 합니다.
    const versionBeforeConfig = row.version;
    conflictNextWrite = true;
    const config = await request("/api/teacher", { action: "config", newsSeconds: 45, tradeSeconds: 91, responseSeconds: 20 }, login.cookie);
    assert.equal(config.status, 200, JSON.stringify(config.data));
    assert.equal(row.snapshot.config.tradeSeconds, 91);
    assert.equal(row.version, versionBeforeConfig + 2, "충돌 1회 + 정상 저장 1회");

    const started = await request("/api/teacher", { action: "start" }, login.cookie);
    assert.equal(started.status, 200, JSON.stringify(started.data));
    assert.equal(started.data.room.phase, "news");

    // 존재하지 않는 경로는 기존처럼 404 JSON이어야 합니다.
    const missing = await request("/api/unknown");
    assert.equal(missing.status, 404);
  } finally {
    await close(appServer);
    await close(dbServer);
  }
});
