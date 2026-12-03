// Optional browser QA using installed Chrome; no extra npm dependencies.
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const collectionDirectory = await mkdtemp(join(tmpdir(), "bha-collection-qa-"));
process.env.SURVEY_CONFIG_PATH = join(collectionDirectory, "config.json");
process.env.RESPONSE_DATA_DIR = join(collectionDirectory, "responses");
delete process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = "temporary-browser-admin-password";
const config = {
  version: "1",
  collectionEnabled: true,
  pre: { enabled: false, questions: [] },
  post: {
    enabled: true,
    questions: [{ id: "enjoyment", type: "rating", label: "Enjoyment?" }],
  },
};
await writeFile(process.env.SURVEY_CONFIG_PATH, JSON.stringify(config));
// Exercise the authenticated, paper-backed dialogue path without a paid API call.
process.env.CLAUDE_API_KEY = "browser-qa";
const networkFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (url !== "https://api.anthropic.com/v1/messages") return networkFetch(url, init);
  const input = JSON.parse(JSON.parse(init.body).messages[0].content);
  const passage = input.passages[0];
  const text = JSON.stringify([{ text: "Here is a passage about housing.", source: passage.id, quote: passage.text.slice(0, 75) }]);
  return Response.json({ content: [{ type: "text", text }] });
};
const { handler } = await import("../server.mjs");
const server = http.createServer(handler);
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const origin = `http://127.0.0.1:${server.address().port}`;
process.env.PUBLIC_ORIGIN = origin;
const profile = await mkdtemp(join(tmpdir(), "bha-explorer-qa-"));
let chrome, socket;
try {
  chrome = spawn(
    process.env.CHROME_PATH ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    [
      "--headless",
      "--disable-gpu",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const debugging = await new Promise((resolve, reject) => {
    let log = "";
    const timeout = setTimeout(
      () => reject(Error("Chrome startup timed out")),
      15000,
    );
    chrome.once("error", reject);
    chrome.once("exit", () => {
      clearTimeout(timeout);
      reject(Error(`Chrome exited: ${log.slice(-1000)}`));
    });
    chrome.stderr.on("data", (chunk) => {
      log += chunk;
      const url = log.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
      if (url) {
        clearTimeout(timeout);
        resolve(url);
      }
    });
  });
  const debugURL = new URL(debugging);
  debugURL.protocol = "http:";
  const target = await (
    await fetch(new URL("/json/new?about:blank", debugURL), { method: "PUT" })
  ).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let id = 0;
  const pending = new Map(),
    errors = [];
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown")
      errors.push(message.params.exceptionDetails);
    const task = pending.get(message.id);
    if (!task) return;
    pending.delete(message.id);
    clearTimeout(task.timeout);
    message.error
      ? task.reject(Error(message.error.message))
      : task.resolve(message.result);
  };
  const command = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const requestId = ++id;
      const timeout = setTimeout(() => {
        pending.delete(requestId);
        reject(Error(`${method} timed out`));
      }, 15000);
      pending.set(requestId, { resolve, reject, timeout });
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await command("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails)
      throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const wait = (expression) =>
    evaluate(
      `new Promise((resolve,reject)=>{const deadline=Date.now()+8000;const check=()=>{if(${expression})resolve(true);else if(Date.now()>deadline)reject(Error('Waiting for UI timed out'));else setTimeout(check,40)};check()})`,
    );
  const click = (selector) =>
    evaluate(
      `(() => { const target = document.querySelector(${JSON.stringify(selector)}); if (${JSON.stringify(selector)}.startsWith("[data-block-feature=") && target.getAttribute("aria-pressed") === "true") return; target.dispatchEvent(new MouseEvent("click", {bubbles: true})); })()`,
    );
  const screenshot = async (path) => {
    const shot = await command("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false,
    });
    await writeFile(path, Buffer.from(shot.data, "base64"));
  };
  await command("Runtime.enable");
  await command("Page.enable");
  await command("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await command("Page.navigate", { url: origin + "/admin" });
  await wait('!document.querySelector("#login").hidden');
  await evaluate('document.querySelector("#password").value="wrong password"');
  await click("#password-visibility");
  assert.equal(
    await evaluate('document.querySelector("#password").type'),
    "text",
  );
  assert.equal(
    await evaluate(
      'document.querySelector("#password-visibility").getAttribute("aria-label")',
    ),
    "Hide password",
  );
  await click("#password-visibility");
  assert.equal(
    await evaluate('document.querySelector("#password").type'),
    "password",
  );
  await click('#login button[type="submit"]');
  await wait(
    'document.querySelector("#password-error").textContent === "Incorrect password."',
  );
  assert.equal(
    await evaluate(
      'document.querySelector("#password").getAttribute("aria-invalid")',
    ),
    "true",
  );
  await screenshot("/tmp/bha-admin-login-error.png");
  await evaluate(
    'document.querySelector("#password").value="temporary-browser-admin-password"',
  );
  await click('#login button[type="submit"]');
  await wait('!document.querySelector("#settings").hidden');
  assert.equal(
    await evaluate('document.querySelector("#collection").checked'),
    true,
  );
  assert.equal(await evaluate('document.querySelector("#password").value'), "");
  await click("#collection");
  await click("#save");
  await wait(
    'document.querySelector("#save").textContent.includes("Collection setting saved")',
  );
  assert.equal(
    await evaluate(
      '(async()=> (await (await fetch("/api/surveys")).json()).collectionEnabled)()',
    ),
    false,
  );
  assert.equal(
    await evaluate(
      '(async()=> (await (await fetch("/api/surveys",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})).json()).stored)()',
    ),
    false,
  );
  await command("Page.reload");
  await wait('!document.querySelector("#settings").hidden');
  assert.equal(
    await evaluate('document.querySelector("#collection").checked'),
    false,
  );
  await click("#collection");
  await click("#save");
  await wait(
    'document.querySelector("#save").textContent.includes("Collection setting saved")',
  );
  assert.equal(
    await evaluate(
      '(async()=> (await (await fetch("/api/surveys")).json()).collectionEnabled)()',
    ),
    true,
  );
  await click("#survey-enabled");
  await click("#add-question");
  await evaluate(`(() => {
    const prompt = document.querySelector("#questions textarea");
    prompt.value = "What matters to you about Blue Hill Avenue?";
    prompt.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await click('[data-phase="post"]');
  await click("#priority-ratings");
  assert.equal(
    await evaluate('document.querySelector("#questions textarea").value'),
    "Enjoyment?",
  );
  await click("#questions button");
  await click("#save-questions");
  await wait(
    'document.querySelector("#save-questions").textContent.includes("Questions saved")',
  );
  const updated = await evaluate(
    '(async()=> (await fetch("/api/surveys")).json())()',
  );
  assert.equal(updated.pre.enabled, true);
  assert.equal(
    updated.pre.questions[0].label,
    "What matters to you about Blue Hill Avenue?",
  );
  assert.deepEqual(updated.post.questions, []);
  assert.equal(updated.post.priorityRatings, true);
  assert.equal(updated.collectionEnabled, true);
  assert.notEqual(updated.version, config.version);
  assert.equal(
    await evaluate(`(async()=> (await fetch("/api/admin/questions", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(${JSON.stringify(config)})
    })).status)()`),
    409,
  );
  await command("Page.reload");
  await wait('!document.querySelector("#settings").hidden');
  assert.equal(
    await evaluate('document.querySelector("#questions textarea").value'),
    updated.pre.questions[0].label,
  );
  await command("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"));
  await evaluate('document.querySelector("#survey-editor").scrollIntoView()');
  await screenshot("/tmp/bha-admin-mobile.png");
  await command("Emulation.setDeviceMetricsOverride", {
    width: 1200,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await screenshot("/tmp/bha-admin-desktop.png");
  await click("#allow-skipping");
  await click("#back-to-game");
  await wait('!!document.querySelector("[data-action=begin]")');
  await click("[data-action=test-interview]");
  await evaluate(`document.querySelector("#test-speaker").value = "Jamie Bennett";
    document.querySelector("#test-question").value = "Could rents go up?";
    document.querySelector("#test-interview").requestSubmit();`);
  await wait('!!document.querySelector("#test-transcript a")');
  assert.match(await evaluate('document.querySelector("#test-transcript a").getAttribute("href")'), /^\/research\//);
  await evaluate('document.querySelector("#modal").close()');

  await click("[data-action=begin]");
  await wait('!!document.querySelector("[data-action=test-skip-survey]")');
  await click("[data-action=test-skip-survey]");
  await wait('!!document.querySelector("#section-explorer-root")');
  assert.equal(await evaluate('localStorage.getItem("bha-game-v1")'), null);
  await command("Page.navigate", { url: origin + "/admin" });
  await wait('document.querySelector("#settings")?.hidden === false');
  assert.equal(await evaluate('document.querySelector("#allow-skipping").checked'), true);
  await click("#allow-skipping");
  await click("#back-to-game");
  await wait('!!document.querySelector("[data-action=begin]")');
  await click("[data-action=begin]");
  await wait('!!document.querySelector("form[data-submit=survey]")');
  assert.equal(await evaluate('!!document.querySelector("[data-action=test-skip-survey]")'), false);
  await command("Page.navigate", { url: origin + "/admin" });
  await wait('document.querySelector("#settings")?.hidden === false');
  await command("Page.addScriptToEvaluateOnNewDocument", {
    source: `{
      const fetchFromServer = window.fetch;
      window.fetch = async (...args) => {
        const response = await fetchFromServer(...args);
        if (args[0] !== "/api/admin/settings" || !response.ok) return response;
        const settings = await response.json();
        delete settings.survey;
        return Response.json(settings);
      };
    }`,
  });
  await command("Page.reload");
  await wait(
    '!document.querySelector("#survey-fields").disabled && !!document.querySelector("#questions textarea")',
  );
  assert.equal(
    await evaluate('document.querySelector("#questions textarea").value'),
    updated.pre.questions[0].label,
  );
  await click("#logout");
  await wait('!document.querySelector("#login").hidden');
  assert.equal(
    await evaluate('document.querySelector("#signout-tooltip").textContent'),
    "Signed out",
  );
  await wait('document.querySelector("#signout-tooltip").textContent === ""');
  assert.equal(
    await evaluate(
      '(async()=> (await fetch("/api/admin/settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({collectionEnabled:false})})).status)()',
    ),
    401,
  );
  assert.equal(
    await evaluate(
      '(async()=> (await (await fetch("/api/surveys")).json()).collectionEnabled)()',
    ),
    true,
  );
  await evaluate('localStorage.setItem("bha-admin-allow-skipping", "on")');
  await click("#back-to-game");
  await wait('location.pathname === "/" && !!document.querySelector("[data-action=exit-test-play]")');
  assert.equal(await evaluate(`(() => {
    document.querySelector("[data-action=exit-test-play]").click();
    return localStorage.getItem("bha-admin-allow-skipping");
  })()`), null);
  await command("Page.navigate", { url: origin + "/" });
  await wait('!!document.querySelector("form[data-submit=survey]") && !document.querySelector("[data-action=exit-test-play]")');
  assert.deepEqual(errors, []);
  console.log(
    "Admin browser QA passed: login, collection, survey editing and persistence, sign-out protection, desktop/mobile layouts.",
  );
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) {
    chrome.kill();
    await new Promise((resolve) => chrome.once("exit", resolve));
  }
  await new Promise((resolve) => server.close(resolve));
  await rm(collectionDirectory, { recursive: true, force: true });
  await rm(profile, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 100,
  });
}
