import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import {
  adminToken,
  validAdminToken,
  handleSurveyAdmin,
} from "../survey-admin.mjs";
import {
  collectionControl,
  saveCollectionControl,
} from "../survey-settings.mjs";

test("admin tokens expire, reject tampering, and change when the password rotates", () => {
  const now = Date.now(),
    secret = "a-long-test-admin-password",
    token = adminToken(secret, now);
  assert.ok(validAdminToken(token, secret, now));
  assert.equal(
    validAdminToken(token, secret, now + 8 * 60 * 60 * 1000 + 1),
    false,
  );
  assert.equal(validAdminToken(token, secret + "changed", now), false);
  assert.equal(validAdminToken(token.slice(0, -1) + "!", secret, now), false);
  assert.equal(validAdminToken(undefined, secret, now), false);
  assert.ok(!token.includes(secret));
});

test("admin authentication protects persistent settings and the public collector honors the switch", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bha-admin-test-"));
  const prior = {
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    COLLECTION_SETTINGS_PATH: process.env.COLLECTION_SETTINGS_PATH,
    DATABASE_URL: process.env.DATABASE_URL,
    HOST: process.env.HOST,
    NODE_ENV: process.env.NODE_ENV,
    RENDER: process.env.RENDER,
  };
  process.env.ADMIN_PASSWORD = "a-long-test-admin-password";
  process.env.COLLECTION_SETTINGS_PATH = path.join(dir, "override.json");
  delete process.env.DATABASE_URL;
  const call = async (
    url,
    method = "GET",
    body,
    headers = {},
    socket = { remoteAddress: "test" },
  ) => {
    const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
    Object.assign(req, {
      url,
      method,
      headers: { origin: "http://localhost:3000", ...headers },
      socket,
    });
    let status, head, text;
    const res = {
      writeHead(s, h) {
        status = s;
        head = h;
      },
      end(value) {
        text = value;
      },
    };
    await handleSurveyAdmin(
      req,
      res,
      (r) => r.headers.origin === "http://localhost:3000",
    );
    return { status, headers: head, body: JSON.parse(text) };
  };
  try {
    assert.equal((await call("/api/admin/settings")).status, 401);
    assert.equal(
      (await call("/api/admin/settings", "POST", { collectionEnabled: true }))
        .status,
      401,
    );
    assert.equal(
      (
        await call(
          "/api/admin/login",
          "POST",
          { password: process.env.ADMIN_PASSWORD },
          { origin: "https://evil.example" },
        )
      ).status,
      403,
    );
    assert.equal(
      (await call("/api/admin/login", "POST", { password: "wrong" })).status,
      401,
    );
    const login = await call(
      "/api/admin/login",
      "POST",
      { password: process.env.ADMIN_PASSWORD },
      { "x-forwarded-proto": "https" },
    );
    assert.equal(login.status, 200);
    assert.match(login.headers["Set-Cookie"], /HttpOnly/);
    assert.match(login.headers["Set-Cookie"], /SameSite=Strict/);
    assert.match(login.headers["Set-Cookie"], /Secure/);
    const headers = { cookie: login.headers["Set-Cookie"].split(";")[0] };
    assert.equal(
      (
        await call(
          "/api/admin/settings",
          "POST",
          { collectionEnabled: true },
          headers,
        )
      ).body.collectionEnabled,
      true,
    );
    assert.equal(
      (
        await call(
          "/api/admin/settings",
          "POST",
          { collectionEnabled: "false" },
          headers,
        )
      ).status,
      400,
    );
    assert.equal(
      (await call("/api/admin/settings", "GET", undefined, headers)).body
        .collectionEnabled,
      true,
    );
    assert.equal(
      JSON.parse(await readFile(process.env.COLLECTION_SETTINGS_PATH, "utf8"))
        .collectionEnabled,
      true,
    );
    const { surveyConfig, submitSurvey } = await import("../surveys.mjs");
    assert.equal((await surveyConfig()).collectionEnabled, true);
    assert.equal(
      (
        await call(
          "/api/admin/settings",
          "POST",
          { collectionEnabled: false },
          headers,
        )
      ).body.collectionEnabled,
      false,
    );
    assert.equal((await surveyConfig()).collectionEnabled, false);
    assert.deepEqual(await submitSurvey({ invalid: true }), { stored: false });
    assert.equal(
      (
        await call(
          "/api/admin/settings",
          "POST",
          { collectionEnabled: true },
          { ...headers, origin: "https://evil.example" },
        )
      ).status,
      403,
    );
    assert.equal(
      (await call("/api/admin/logout", "POST", {}, headers)).status,
      200,
    );
    process.env.ADMIN_PASSWORD = "rotated-admin-password";
    assert.equal(
      (await call("/api/admin/settings", "GET", undefined, headers)).status,
      401,
    );
    for (let attempt = 0; attempt < 10; attempt++)
      assert.equal(
        (await call("/api/admin/login", "POST", { password: "wrong" })).status,
        401,
      );
    assert.equal(
      (
        await call("/api/admin/login", "POST", {
          password: process.env.ADMIN_PASSWORD,
        })
      ).status,
      429,
    );
    delete process.env.ADMIN_PASSWORD;
    const localSocket = {
      localAddress: "127.0.0.1",
      remoteAddress: "127.0.0.1",
    };
    const localHeaders = { host: "localhost:3000" };
    process.env.HOST = "127.0.0.1";
    process.env.NODE_ENV = "development";
    delete process.env.RENDER;
    const local = await call(
      "/api/admin/login",
      "POST",
      { password: "anything" },
      localHeaders,
      localSocket,
    );
    assert.equal(local.status, 200);
    const cookie = local.headers["Set-Cookie"].split(";")[0];
    assert.equal(
      (
        await call(
          "/api/admin/settings",
          "GET",
          undefined,
          { ...localHeaders, cookie },
          localSocket,
        )
      ).status,
      200,
    );
    process.env.RENDER = "true";
    const hosted = await call(
      "/api/admin/login",
      "POST",
      { password: "anything" },
      localHeaders,
      localSocket,
    );
    assert.equal(hosted.status, 503);
    assert.equal(hosted.body.error, "Set ADMIN_PASSWORD");
  } finally {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  }
});

test("Supabase settings use parameterized updates and fail explicitly if the migration is missing", async () => {
  let captured;
  const database = {
    query: async (...args) => {
      captured = args;
      return {
        rows: [{ collection_enabled: false, updated_at: "2026-11-19" }],
      };
    },
  };
  assert.equal(
    (await saveCollectionControl(false, database)).collectionEnabled,
    false,
  );
  assert.deepEqual(captured[1], [false]);
  assert.match(captured[0], /on conflict/);
  assert.equal((await collectionControl(database)).storage, "postgres");
  const missing = {
    query: async () => {
      throw Object.assign(Error("missing"), { code: "42P01" });
    },
  };
  assert.equal((await collectionControl(missing)).needsMigration, true);
  await assert.rejects(
    saveCollectionControl(true, missing),
    (error) => error.status === 409,
  );
  const offline = {
    query: async () => {
      throw Object.assign(Error("offline"), { code: "ECONNREFUSED" });
    },
  };
  await assert.rejects(collectionControl(offline), /offline/);
  await assert.rejects(saveCollectionControl(true, offline), /offline/);
});
