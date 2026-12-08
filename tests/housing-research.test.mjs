import test from "node:test";
import assert from "node:assert/strict";
import { paperDialogue, searchPapers } from "../paper-search.mjs";
import { evidencePage } from "../housing-research.mjs";
import { renderMarkdown } from "../public/markdown.js";

const speaker = {
  name: "Jamie Bennett",
  role: "Housing stability",
  guidance: "Discuss household moves.",
};
const body = {
  question: "What do the studies say about eviction filings?",
  state: { notes: ["private note"] },
};

test("an expert searches for each question and links a verified quote from that turn", async () => {
  let cited;
  const answer = await paperDialogue({
    speaker,
    body,
    request: async ({ input }) => {
      assert.ok(input.passages.length <= 4);
      assert.ok(!JSON.stringify(input).includes("private note"));
      cited = input.passages.find((p) => p.filename.includes("Delmelle"));
      assert.ok(cited);
      return JSON.stringify([
        {
          text: "This passage discusses eviction filings.",
          source: cited.id,
          excerpt: 2,
        },
      ]);
    },
  });
  const link = /\]\(([^)]+)\)/.exec(answer)[1];
  assert.doesNotMatch(answer, /couldn’t find a relevant passage/);
  const url = new URL(link, "http://localhost");
  const original = searchPapers(body.question).find((p) => p.id === cited.id);
  assert.equal(
    original.text.slice(
      Number(url.searchParams.get("start")),
      Number(url.searchParams.get("end")),
    ),
    cited.excerpts[2],
  );
  assert.match(renderMarkdown(answer), /href="\/research\//);
  assert.match(evidencePage(cited.id, url.searchParams), /<mark>[^<]+<\/mark>/);
  const history = [
    { role: "you", text: body.question },
    { role: "speaker", text: answer },
  ];
  assert.equal(
    searchPapers("What did that study measure?", history)[0].id,
    cited.id,
  );
  assert.match(
    searchPapers("Maryland Purple Line pre-operative displacement")[0].filename,
    /Palarz/,
  );
  assert.deepEqual(searchPapers("zyxwvu"), []);
  assert.match(evidencePage("orange-line-rents"), /PDF page 1/);
  assert.equal(evidencePage("unknown"), null);
});

test("plain-language questions retrieve evidence about the effect the student describes", () => {
  const [roadwork] = searchPapers(
    "Do fewer shoppers come in while the street is torn up?",
  );
  assert.match(
    roadwork.text,
    /vulnerable to construction.+rely on street traffic/i,
  );

  // This question uses none of the domain-specific query expansion phrases.
  const moves = searchPapers(
    "Do tenants move farther from their jobs after a new station opens?",
  );
  assert.ok(
    moves.some((p) =>
      /relocate to areas less accessible to the workplace/i.test(p.text),
    ),
  );
  assert.ok(moves.length <= 4);
  assert.equal(new Set(moves.map((p) => p.id)).size, moves.length);
  for (const p of moves) {
    assert.ok(
      moves.filter((other) => other.filename === p.filename).length <= 2,
    );
  }
});

test("an unrelated follow-up can return no evidence, even with a prior citation and a transit keyword", () => {
  const prior = searchPapers(body.question)[0];
  const history = [
    { role: "you", text: body.question },
    { role: "speaker", text: `[Study](/research/${prior.id}?start=0&end=40)` },
  ];
  assert.deepEqual(
    searchPapers("What about baking sourdough on the bus?", history),
    [],
  );
  const [result] = searchPapers(
    "What about the Maryland Purple Line before it opened?",
    history,
  );
  assert.match(result.filename, /Palarz/);
});

test("an unsuccessful search gives a contextual answer followed by the library disclosure", async (t) => {
  const text =
    "I’d check which entrances need a signed detour during construction.";
  const request = t.mock.fn(async ({ input }) => {
    assert.deepEqual(input.passages, []);
    assert.equal(input.question, "What about that?");
    assert.equal(input.history[1].text, "Let’s consider the entrances.");
    return JSON.stringify([{ text }]);
  });
  const answer = await paperDialogue({
    speaker,
    body: {
      question: "What about that?",
      followup: true,
      history: [
        { role: "you", text: "zyxwvu" },
        { role: "speaker", text: "Let’s consider the entrances." },
      ],
    },
    request,
  });
  assert.ok(answer.startsWith(text + "\n\n"));
  assert.match(answer, /couldn’t find a relevant passage/);
  assert.equal(request.mock.callCount(), 1);
});

test("an expert can acknowledge missing evidence and falls back for unverifiable citations", async () => {
  const text = "I don’t have a block-level rent forecast.";
  const run = (parts) =>
    paperDialogue({
      speaker,
      body,
      request: async () => JSON.stringify(parts),
    });
  const uncited = await run([{ text }]);
  assert.ok(uncited.startsWith(text + "\n\n"));
  assert.match(uncited, /couldn’t find a relevant passage/);
  const source = searchPapers(body.question)[0].id;
  for (const citation of [
    { source, quote: "This quotation is fabricated." },
    { source: "invented", quote: "Unknown source." },
    { source, excerpt: 999 },
  ]) {
    const answer = await run([{ text: "An unsupported claim.", ...citation }]);
    assert.match(
      answer,
      /^I’d compare .+\n\nI couldn’t find a relevant passage/,
    );
    assert.doesNotMatch(answer, /unsupported claim|\/research\//);
  }
});

test("a malformed reply gets one correction with the same passages", async (t) => {
  const warnings = t.mock.method(console, "warn", () => {});
  const requests = [];
  const answer = await paperDialogue({
    speaker,
    body,
    request: async ({ instructions, input }) => {
      requests.push({ instructions, input });
      if (requests.length === 1) return "invalid JSON";
      const p = input.passages[0];
      return JSON.stringify([
        {
          text: "Here is the passage.",
          source: p.id,
          quote: p.excerpts[1].slice(0, 60),
        },
      ]);
    },
  });
  assert.match(answer, /\/research\/.+\?start=0&end=60/);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0].input, requests[1].input);
  assert.match(requests[1].instructions, /couldn’t read the format/);
  assert.equal(warnings.mock.callCount(), 1);
});

test("two failed checks trigger a fresh general answer without the rejected claims", async (t) => {
  const warnings = t.mock.method(console, "warn", () => {});
  const replies = [
    "[]",
    JSON.stringify([{ text: "A finding.", quote: "A long enough quote." }]),
    JSON.stringify([
      { text: "I’d check local court records for eviction filings." },
    ]),
  ];
  const request = t.mock.fn(async () => replies.shift());
  const answer = await paperDialogue({ speaker, body, request });
  assert.match(
    answer,
    /^I’d check local court records for eviction filings\.\n\nI couldn’t find a relevant passage/,
  );
  assert.doesNotMatch(answer, /A finding/);
  assert.equal(request.mock.callCount(), 3);
  assert.deepEqual(request.mock.calls[2].arguments[0].input.passages, []);
  const details = warnings.mock.calls.map((call) => call.arguments[1]);
  assert.deepEqual(
    details.map((detail) => detail.attempt),
    [1, 2],
  );
  assert.match(details[0].reason, /expected list/);
  assert.match(details[1].reason, /left out the source or quotation/);
});

test("a provider error passes through without a citation retry", async (t) => {
  const error = Error("Claude is temporarily rate limited.");
  const request = t.mock.fn(async () => {
    throw error;
  });
  await assert.rejects(
    paperDialogue({ speaker, body, request }),
    (e) => e === error,
  );
  assert.equal(request.mock.callCount(), 1);
});

test("project questions cite the officials' presentation from the meeting notes", async () => {
  const answer = await paperDialogue({
    speaker,
    body: { question: "How many street trees will the project add?" },
    request: async ({ input }) => {
      const notes = input.passages.find((p) => p.kind === "meeting notes");
      assert.ok(notes);
      return JSON.stringify([
        {
          text: "City staff described the plan.",
          source: notes.id,
          excerpt: 1,
        },
      ]);
    },
  });
  assert.match(
    answer,
    /\[Sept \d+, 2026 (community meeting|town hall) notes, para\. \d+\]\(\/research\//,
  );
  const url = new URL(/\]\(([^)]+)\)/.exec(answer)[1], "http://localhost");
  assert.match(
    evidencePage(url.pathname.split("/").pop(), url.searchParams),
    /Passage from the meeting notes/,
  );
});
