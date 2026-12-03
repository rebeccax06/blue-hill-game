import {
  createHash,
  createHmac,
  timingSafeEqual,
  randomBytes,
} from "node:crypto";
import { editSurveyQuestions, surveyConfig } from "./surveys.mjs";
import {
  collectionControl,
  saveCollectionControl,
} from "./survey-settings.mjs";
import { surveySaveFailure } from "./survey-errors.mjs";
const COOKIE = "bha_admin";
const TTL = 8 * 60 * 60;
const localSecret = randomBytes(32).toString("hex");
const attempts = new Map();
const digest = (value) => createHash("sha256").update(value).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));
function signature(value, secret) {
  return createHmac("sha256", secret)
    .update("survey-admin:" + value)
    .digest("base64url");
}
export function adminToken(secret, now = Date.now()) {
  const value = `${now + TTL * 1000}.${randomBytes(16).toString("hex")}`;
  return `${value}.${signature(value, secret)}`;
}
export function validAdminToken(token, secret, now = Date.now()) {
  if (
    typeof token !== "string" ||
    !/^\d{13}\.[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/.test(token)
  )
    return false;
  const [expires, nonce, sig] = token.split(".");
  return (
    Number(expires) > now &&
    Number(expires) <= now + TTL * 1000 &&
    same(sig, signature(`${expires}.${nonce}`, secret))
  );
}
function cookieName(req) {
  const address = req.socket?.localAddress;
  const port = req.socket?.localPort;
  return port && (address === "127.0.0.1" || address === "::1")
    ? `${COOKIE}_${port}`
    : COOKIE;
}
function cookie(req, value, age = TTL) {
  const secure =
    req.socket?.encrypted ||
    req.headers["x-forwarded-proto"]?.split(",")[0].trim() === "https";
  return `${cookieName(req)}=${value}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? "; Secure" : ""}`;
}
function authenticated(req, secret) {
  const name = cookieName(req);
  const entry = (req.headers.cookie || "")
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(name + "="));
  return validAdminToken(entry?.slice(name.length + 1), secret);
}
function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(JSON.stringify(body));
}
async function jsonBody(req, limit = 4096) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit)
      throw Object.assign(Error("Request too large."), { status: 413 });
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(Error("Invalid JSON."), { status: 400 });
  }
}
export async function handleSurveyAdmin(req, res, originAllowed, generatePreview) {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (!pathname.startsWith("/api/admin/")) return false;
  const password = process.env.ADMIN_PASSWORD;
  const localLogin =
    !password &&
    !process.env.RENDER &&
    process.env.NODE_ENV !== "production" &&
    (process.env.HOST || "127.0.0.1") === "127.0.0.1" &&
    req.socket?.localAddress === "127.0.0.1" &&
    req.socket?.remoteAddress === "127.0.0.1" &&
    /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "");
  const secret = localLogin ? localSecret : password;
  if (!secret || secret.length < 12) {
    send(res, 503, {
      error: "Set ADMIN_PASSWORD",
    });
    return true;
  }
  if (!["GET", "POST"].includes(req.method)) {
    send(res, 405, { error: "Method not allowed." }, { Allow: "GET, POST" });
    return true;
  }
  if (req.method === "POST" && (!req.headers.origin || !originAllowed(req))) {
    send(res, 403, { error: "Origin not allowed." });
    return true;
  }
  try {
    if (pathname === "/api/admin/login" && req.method === "POST") {
      const key = req.socket?.remoteAddress || "unknown";
      const now = Date.now();
      const recent = attempts.get(key);
      if (!localLogin && recent && recent.until > now && recent.count >= 10) {
        send(
          res,
          429,
          { error: "Too many login attempts. Try again in five minutes." },
          { "Retry-After": "300" },
        );
        return true;
      }
      const body = await jsonBody(req);
      if (
        typeof body?.password !== "string" ||
        (!localLogin && !same(body.password, secret))
      ) {
        if (!attempts.has(key) && attempts.size >= 256)
          attempts.delete(attempts.keys().next().value);
        attempts.set(key, {
          count: recent?.until > now ? recent.count + 1 : 1,
          until: recent?.until > now ? recent.until : now + 300000,
        });
        send(res, 401, { error: "Incorrect password." });
        return true;
      }
      attempts.delete(key);
      send(
        res,
        200,
        { authenticated: true },
        { "Set-Cookie": cookie(req, adminToken(secret)) },
      );
      return true;
    }
    if (!authenticated(req, secret)) {
      send(res, 401, { error: "Sign in to manage collection." });
      return true;
    }
    if (pathname === "/api/admin/test-play") {
      if (req.method === "GET") send(res, 200, { authenticated: true });
      else {
        const body = await jsonBody(req, 100000);
        try {
          send(res, 200, await generatePreview(body));
        } catch {
          send(res, 400, { error: "Could not generate the test response." });
        }
      }
      return true;
    }
    if (pathname === "/api/admin/logout" && req.method === "POST") {
      send(
        res,
        200,
        { authenticated: false },
        { "Set-Cookie": cookie(req, "", 0) },
      );
      return true;
    }
    if (pathname === "/api/admin/settings" && req.method === "GET") {
      const control = await collectionControl();
      const config = await surveyConfig();
      if (config.collectionAvailable === false)
        throw Error("Storage settings unavailable");
      send(res, 200, {
        ...control,
        survey: { version: config.version, pre: config.pre, post: config.post },
        collectionEnabled:
          control.collectionEnabled ?? config.collectionEnabled,
      });
      return true;
    }
    if (pathname === "/api/admin/questions" && req.method === "POST") {
      send(
        res,
        200,
        await editSurveyQuestions(await jsonBody(req, 256 * 1024)),
      );
      return true;
    }
    if (pathname === "/api/admin/settings" && req.method === "POST") {
      const body = await jsonBody(req);
      const control = await saveCollectionControl(body?.collectionEnabled);
      send(res, 200, control);
      return true;
    }
    send(res, 404, { error: "Not found." });
  } catch (error) {
    if (error.status) send(res, error.status, { error: error.message });
    else {
      const failure = surveySaveFailure(error);
      console.error("Admin settings failed", {
        code: failure.code,
        detailCode: failure.detailCode,
      });
      send(res, 503, {
        error: `Settings could not be loaded or saved (${failure.code}). Check the server logs.`,
      });
    }
  }
  return true;
}
