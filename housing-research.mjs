import { passageById } from "./paper-search.mjs";
import { readFile } from "node:fs/promises";

const findings = JSON.parse(
  await readFile(
    new URL("./data/housing-evidence.json", import.meta.url),
    "utf8",
  ),
);

export function evidencePage(id, params = new URLSearchParams()) {
  const escape = (value) =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const passage = passageById(id);
  if (passage) {
    const { text, title, filename, page, kind } = passage;
    const start = Number(params.get("start"));
    const end = Number(params.get("end"));
    const highlighted =
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      start < end &&
      end <= text.length
        ? escape(text.slice(0, start)) +
          "<mark>" +
          escape(text.slice(start, end)) +
          "</mark>" +
          escape(text.slice(end))
        : escape(text);
    return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Research evidence</title><link rel="stylesheet" href="/style.css"><main class="research-page">${kind === "meeting" ? `<h1>Passage from the meeting notes</h1><p><cite>${escape(title)}</cite> · notes paragraph ${page}</p><p>A note-taker’s summary of what was said at the meeting, not a transcript.</p>` : `<h1>Passage from the paper</h1><p><cite>${escape(title)}</cite> · ${escape(filename)} · PDF page ${page}</p>`}<blockquote>${highlighted}</blockquote><p><a href="/">Return to the game</a></p></main></html>`;
  }
  // Keep links in interviews saved during the original six-finding pilot readable.
  const source = findings.find((entry) => entry.id === id);
  if (!source) return null;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(source.author)} · Research evidence</title><link rel="stylesheet" href="/style.css"><main class="research-page"><p class="eyebrow">Jamie Bennett · Research evidence</p><h1>What the study supports</h1><p class="intro-copy">${escape(source.claim)}</p><h2>Passage from the paper</h2><blockquote>${escape(source.excerpt)}</blockquote><p>${escape(source.author)} · <cite>${escape(source.title)}</cite> · PDF page ${source.page}</p><h2>How to interpret it</h2><p>${escape(source.limit)}</p>${source.doi ? `<p><a href="https://doi.org/${encodeURI(source.doi)}">Open paper at publisher</a></p>` : ""}<p><a href="/">Return to the game</a></p></main></html>`;
}
