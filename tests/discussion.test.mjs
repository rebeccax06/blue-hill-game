import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { relatedComments } from "../public/discussion.js";
const index = JSON.parse(
  await readFile(new URL("../public/comment-index.json", import.meta.url)),
);
test("all source comments have stable rows and searchable text", () => {
  const reddit = index.comments.filter((c) => c.kind === "reddit");
  assert.equal(reddit.length, 232);
  assert.equal(
    new Set(index.comments.map((c) => c.id)).size,
    index.comments.length,
  );
  assert.ok(index.comments.every((c) => c.row > 1 && c.text && c.thread));
});
test("meeting notes contribute the public Q&A without note-taker commentary", () => {
  const meetings = index.comments.filter((c) => c.kind === "meeting");
  assert.deepEqual([...new Set(meetings.map((c) => c.date))].sort(), [
    "2026-09-10",
    "2026-09-30",
  ]);
  assert.ok(meetings.every((c) => !/\bCZ\b/.test(c.text)));
  assert.ok(!meetings.some((c) => c.text.startsWith("Improvements:")));
});
test("resident evidence reflects relevant topics and questions", () => {
  const matches = relatedComments(index, "Gloria", "rent landlord", 4);
  assert.equal(matches.length, 4);
  assert.ok(
    matches.every((c) =>
      c.topics.some((t) =>
        [
          "Displacement",
          "Affordability",
          "Gentrification",
          "Neighborhood identity",
        ].includes(t),
      ),
    ),
  );
  assert.deepEqual(relatedComments(index, "unknown"), []);
});
