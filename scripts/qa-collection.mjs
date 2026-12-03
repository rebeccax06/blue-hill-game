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
  await command("Page.navigate", { url: origin });
  await wait('document.querySelector("[data-action=begin]")');
  assert.match(
    await evaluate('document.querySelector(".collection-notice").textContent'),
    /text conversations/,
  );
  // Empty/disabled pre-surveys must not block the first step on database writes.
  await evaluate(`const realFetch=window.fetch; window.startupResearchPosts=0; window.fetch=(url,options)=> {
    if(url==='/api/surveys' && options?.method==='POST') {window.startupResearchPosts++;return Promise.resolve(new Response('{}',{status:503}));}
    return realFetch(url,options);
  };`);
  await click('[data-action="begin"]');
  await wait('document.querySelectorAll("[data-map-section]").length===20');
  assert.equal(await evaluate("window.startupResearchPosts"), 0);
  const seed = async (stage = "feedback") => {
    const session = await evaluate(`(async () => {
      const {fresh} = await import('/engine.js');
      const {sections} = await (await fetch('/explorer/sections.json')).json();
      const state = {...fresh(), sessionId:crypto.randomUUID(), surveyVersion:'1', preSurveyDone:true, initial:'B',
        block:sections[14], final:{option:'C',amendments:[1],block:sections[14]}, frozen:true,
        stage:${JSON.stringify(stage)}, surveyPhase:${JSON.stringify(stage === "preSurvey" ? "pre" : "post")}, surveyAnswers:[],
        priorities:[0,2], people:[{name:'Malik',question:'What about trees? 🌳',answer:'Shade helps.',resolved:true,followup:{question:'And access?',answer:'Access helps too.'}}],
        experts:[], reflection:'More shade',pressure:{response:'Keep transit',reason:'Reliability'}, benefits:['Riders','Drivers','Access'],
        notes:[{title:'My reflection',text:'More shade'}],ending:'A simulated outcome.'};
      localStorage.setItem('bha-game-v1',JSON.stringify(state));
      return state.sessionId;
    })()`);
    await command("Page.reload");
    await wait(`document.querySelector('[data-task-stage="${stage}"]')`);
    return session;
  };
  const vote = async () => {
    await click('[data-rating="8"]');
    await click('form[data-submit="rating"] button.primary');
  };
  const fileFor = (session) =>
    join(process.env.RESPONSE_DATA_DIR, `${session}-post.json`);
  const saved = async (session) =>
    JSON.parse(await readFile(fileFor(session), "utf8"));
  // Real pre-game answers still require a successful save, with retry support.
  config.pre = {
    enabled: true,
    questions: [{ id: "before", type: "text", label: "Your starting views?" }],
  };
  await writeFile(process.env.SURVEY_CONFIG_PATH, JSON.stringify(config));
  const before = await seed("preSurvey");
  await evaluate(`const realFetch=window.fetch; let failOnce=true; window.fetch=(url,options)=> {
    if(url==='/api/surveys' && options?.method==='POST' && failOnce) {failOnce=false;return Promise.resolve(new Response('{}',{status:503}));}
    return realFetch(url,options);
  }; document.querySelector('#answer').value='My starting view';`);
  await click('form[data-submit="survey"] button.primary');
  await wait('document.querySelector("[data-action=post-survey]")');
  assert.equal(
    await evaluate(
      'JSON.parse(localStorage.getItem("bha-game-v1")).surveyAnswers[0].value',
    ),
    "My starting view",
  );
  await click('[data-action="post-survey"]');
  await wait('document.querySelectorAll("[data-map-section]").length===20');
  const preRecord = JSON.parse(
    await readFile(
      join(process.env.RESPONSE_DATA_DIR, `${before}-pre.json`),
      "utf8",
    ),
  );
  assert.equal(preRecord.answers[0].value, "My starting view");
  config.pre = { enabled: false, questions: [] };
  await writeFile(process.env.SURVEY_CONFIG_PATH, JSON.stringify(config));
  const first = await seed();
  await evaluate(`const realFetch=window.fetch; let failOnce=true; window.testResearchRequests=[]; window.fetch=async (url,options)=> {
    if(url==='/api/surveys' && options?.method==='POST' && failOnce) {failOnce=false;return Promise.resolve(new Response('{}',{status:503}));}
    const response=await realFetch(url,options);
    if(url==='/api/surveys' && options?.method==='POST') window.testResearchRequests.push({status:response.status,body:await response.clone().text()});
    return response;
  };`);
  await vote();
  await wait('document.querySelector("[data-action=post-survey]")');
  assert.equal(
    await evaluate(
      'JSON.parse(localStorage.getItem("bha-game-v1")).surveyAnswers[0].value',
    ),
    8,
  );
  await click('[data-action="post-survey"]');
  try {
    await wait('document.querySelector(".complete")');
  } catch (error) {
    console.log(
      await evaluate(
        '({toast:document.querySelector("#toast").textContent,requests:window.testResearchRequests,stage:JSON.parse(localStorage.getItem("bha-game-v1")).stage})',
      ),
    );
    throw error;
  }
  const record = await saved(first);
  assert.equal(record.game.transcripts[0].question, "What about trees? 🌳");
  assert.equal(record.game.transcripts[0].followup.answer, "Access helps too.");
  assert.ok(record.game.transcripts[0].introduction.length > 0);
  assert.equal(record.game.reflection, "More shade");
  assert.deepEqual(record.game.notes, [
    { title: "My reflection", text: "More shade" },
  ]);

  // Switching off collection in an already-open game prevents the POST.
  const disabled = await seed();
  config.collectionEnabled = false;
  await writeFile(process.env.SURVEY_CONFIG_PATH, JSON.stringify(config));
  await evaluate(`const realFetch=window.fetch; window.researchPosts=0; window.fetch=(url,options)=> {
    if(url==='/api/surveys' && options?.method==='POST') window.researchPosts++;
    return realFetch(url,options);
  };`);
  await vote();
  await wait('document.querySelector(".complete")');
  assert.equal(await evaluate("window.researchPosts"), 0);
  await assert.rejects(
    readFile(fileFor(disabled)),
    (error) => error.code === "ENOENT",
  );

  // Enabled research collection also saves the game when survey questions are disabled.
  config.collectionEnabled = true;
  config.post = { enabled: false, questions: [] };
  await writeFile(process.env.SURVEY_CONFIG_PATH, JSON.stringify(config));
  const noQuestions = await seed("ending");
  await click('[data-action="post-survey"]');
  await wait('document.querySelector(".complete")');
  assert.equal((await saved(noQuestions)).game.transcripts.length, 1);
  assert.deepEqual((await saved(noQuestions)).answers, []);

  config.post = { enabled: true, priorityRatings: true, questions: [] };
  await writeFile(process.env.SURVEY_CONFIG_PATH, JSON.stringify(config));
  const withRatings = await seed();
  for (const priority of [
    "Bus speed and reliability",
    "Traffic and congestion",
  ]) {
    await wait(
      `document.querySelector(".panel")?.textContent.includes(${JSON.stringify(priority)})`,
    );
    assert.ok(
      await evaluate(
        'document.querySelector(".panel h2").textContent.includes("Malik")',
      ),
    );
    await vote();
  }
  await wait('document.querySelector(".complete")');
  assert.deepEqual(
    (await saved(withRatings)).answers.map(({ person, priorityId, value }) => [
      person,
      priorityId,
      value,
    ]),
    [
      ["Malik", 0, 8],
      ["Malik", 2, 8],
    ],
  );
  assert.deepEqual(errors, []);
  console.log(
    "Collection browser QA passed: empty pre-survey startup, real pre-answer retry, complete transcripts, intros, follow-ups and reflections; failed-write retry; live switch off blocks upload; disabled questions still save enabled game data.",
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
