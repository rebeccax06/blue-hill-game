// Optional browser QA using installed Chrome; no extra npm dependencies.
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handler } from "../server.mjs";

const server = http.createServer(handler);
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const origin = `http://127.0.0.1:${server.address().port}`;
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
  await command("Page.navigate", { url: origin });
  await wait('document.querySelector("[data-action=begin]")');
  const seed = async (number, stage = "people", extra = {}) => {
    await evaluate(`(async () => {
      const {fresh} = await import('/engine.js');
      const blocks = await (await fetch('/explorer/sections.json')).json();
      const surveys = await (await fetch('/api/surveys')).json();
      const state = {...fresh(), preSurveyDone: true, surveyVersion: surveys.version,
        initial: 'B', priorities: [0,1], block: blocks.sections[${number - 1}],
        stage: ${JSON.stringify(stage)}, ...${JSON.stringify(extra)}};
      localStorage.setItem('bha-game-v1', JSON.stringify(state));
    })()`);
    await command("Page.reload");
    await wait(`document.querySelector('[data-task-stage="${stage}"]')`);
    const wanted = extra.final?.block?.number || number;
    await wait(
      `document.querySelector(".game-plan .three-street-view")?.dataset.ready === "true" && document.querySelector(".game-plan .three-street-view").dataset.modelSection === "${wanted}"`,
    );
  };
  const modelNumber = () =>
    evaluate(
      'document.querySelector(".game-plan .three-street-view").dataset.modelSection',
    );
  for (
    let number = process.env.BHA_GAME_QA_FOLLOWUP ? 21 : 1;
    number <= 20;
    number++
  ) {
    await seed(number);
    assert.equal(await modelNumber(), String(number));
    assert.equal(
      await evaluate(
        'document.querySelector(".game-plan [data-plan-style=three]").getAttribute("aria-pressed")',
      ),
      "true",
    );
    assert.equal(
      await evaluate(
        'document.querySelector(".game-plan .three-street-view").dataset.feature',
      ),
      "all",
    );
    await click('[data-block-feature="bus"]');
    assert.equal(
      await evaluate(
        'document.querySelector(".game-plan .three-street-view").dataset.feature',
      ),
      number === 12 ? "platforms" : "bus",
    );
    if (number !== 12) {
      assert.equal(
        await evaluate(
          '!!document.querySelector(".game-plan [data-plan-layer=platforms]")',
        ),
        false,
      );
      assert.doesNotMatch(
        await evaluate(
          'document.querySelector(".block-feature-card").textContent',
        ),
        /platforms at Vesta Road|Happy Supermarket|carriageway/,
      );
    }
    await click('[data-block-feature="bus"]');
    await click('.game-plan [data-three-camera="top"]');
    await click('.game-plan [data-three-camera="overview"]');
    if ([1, 12, 15, 20].includes(number))
      await screenshot(`/tmp/bha-game-3d-${number}.png`);
  }
  if (process.env.BHA_GAME_QA_FOLLOWUP) await seed(20);
  // Actual block changes must carry the new block and clear the former feature focus.
  await click('[data-block-feature="parking"]');
  await click('[data-action="choose-block"]');
  await wait('document.querySelectorAll("[data-map-section]").length === 20');
  await click('[data-map-section="14"]');
  await click(".explorer-done");
  await wait(
    'document.querySelector(".game-plan .three-street-view")?.dataset.ready === "true"',
  );
  assert.equal(await modelNumber(), "15");
  assert.equal(
    await evaluate(
      'document.querySelector(".game-plan .three-street-view").dataset.feature',
    ),
    "all",
  );
  await click('[data-block-feature="trees"]');
  await click('[data-feature-person="Gloria"]');
  await wait('document.querySelector("[data-task-stage=interview]")');
  assert.match(
    await evaluate('document.querySelector("#answer").value'),
    /Charlotte St to Glenway St/,
  );
  await click(".task-map > summary");
  await wait(
    'document.querySelector(".game-plan .three-street-view")?.dataset.ready === "true"',
  );
  assert.equal(await modelNumber(), "15");
  await screenshot("/tmp/bha-game-3d-interview.png");

  await seed(15, "final");
  await click('[data-action="amend"]');
  await click('[data-block-feature="bike"]');
  await click('[data-feature-amendment="6"]');
  await click('[data-feature-amendment="7"]');
  await click('[data-block-feature="parking"]');
  await click('[data-feature-amendment="1"]');
  assert.match(
    await evaluate('document.querySelector(".counter").textContent'),
    /2 of 2/,
  );
  assert.equal(
    await evaluate(
      `document.querySelector('[data-feature-amendment="1"]').getAttribute("aria-pressed")`,
    ),
    "false",
  );
  await wait(
    'document.querySelector(".game-plan .three-street-view")?.dataset.ready === "true"',
  );
  await screenshot("/tmp/bha-game-3d-final.png");

  const blocks = JSON.parse(
    await readFile(
      new URL("../public/explorer/sections.json", import.meta.url),
      "utf8",
    ),
  );
  await seed(1, "ending", {
    frozen: true,
    ending: "A saved simulated outcome.",
    final: { option: "C", amendments: [1, 7], block: blocks.sections[14] },
  });
  await click(".outcome-block-comparison > summary");
  assert.equal(await modelNumber(), "15");
  assert.ok(await evaluate('!!document.querySelector("#street-reveal-range")'));
  assert.equal(
    await evaluate(
      'document.querySelectorAll("[data-feature-amendment]").length',
    ),
    0,
  );
  await screenshot("/tmp/bha-game-3d-outcome.png");

  await command("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  for (const number of [1, 12, 15, 20]) {
    await seed(number);
    assert.ok(
      await evaluate("document.documentElement.scrollWidth <= innerWidth"),
    );
    await screenshot(`/tmp/bha-game-3d-mobile-${number}.png`);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Game 3D QA passed: all 20 blocks, source-specific features, default 3D, block changes, interview drafts, commitment cap, frozen outcome comparison, and mobile layouts.",
  );
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) {
    chrome.kill();
    await new Promise((resolve) => chrome.once("exit", resolve));
  }
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 100,
  });
}
