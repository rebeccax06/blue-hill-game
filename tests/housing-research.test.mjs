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
          quote: cited.text.slice(0, 65),
        },
      ]);
    },
  });
  const link = /\]\(([^)]+)\)/.exec(answer)[1];
  const url = new URL(link, "http://localhost");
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
test("missing evidence can be acknowledged; unknown sources and invented quotes fail", async () => {
  const text = "I don’t have a block-level rent forecast.";
  const run = (parts) =>
    paperDialogue({
      speaker,
      body,
      request: async () => JSON.stringify(parts),
    });
  assert.equal(await run([{ text }]), text);
  const source = searchPapers(body.question)[0].id;
  await assert.rejects(
    run([{ text, source, quote: "This quotation is fabricated." }]),
  );
  await assert.rejects(
    run([{ text, source: "invented", quote: "Unknown source." }]),
  );
});
