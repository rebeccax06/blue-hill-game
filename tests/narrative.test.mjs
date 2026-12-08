import test from "node:test";
import assert from "node:assert/strict";
import {
  briefReply,
  dialogueNarrative,
  endingNarrative,
  endingTransition,
  mitigationNarrative,
} from "../public/narrative.js";
import { feedbackQuestions } from "../public/engine.js";
const prompt = feedbackQuestions[0];
const prose =
  "Bus trips are more reliable. Some drivers experience longer trips.\n\nHousing pressures remain.";

test("ending question is owned by the form, even when AI prose repeats it", () => {
  const cleaned = endingNarrative(`${prose}\n\n${prompt}`);
  assert.equal(cleaned, prose);
  assert.equal(
    (
      `${cleaned}\n${prompt}`.match(
        /would you make the same decision again/g,
      ) || []
    ).length,
    1,
  );
  assert.equal(endingNarrative(prose), prose);
});
test("saved Markdown and line-wrapped ending prompts are removed without losing outcomes", () => {
  for (const suffix of [
    `**${prompt}**`,
    `### Final Reflection\n\n${prompt}`,
    `**Question 1 — Reconsider Your Decision**\n\n${prompt}`,
    `> ${prompt}`,
    prompt.replace("Why or why not?", "\n\nWhy or why not?"),
  ])
    assert.equal(endingNarrative(`${prose}\n\n${suffix}`), prose);
  assert.equal(endingNarrative(`${prose}\n\n${prompt}\n\n${prompt}`), prose);
});

test("construction transition appears once, including in saved endings with both repeated UI prompts", () => {
  for (const intro of [
    endingTransition,
    `**${endingTransition}**`,
    endingTransition.replaceAll(". ", ".\n\n"),
    `> ${endingTransition}`,
  ]) {
    const cleaned = endingNarrative(`${intro}\n\n${prose}\n\n${prompt}`);
    assert.equal(cleaned, prose);
    const screen = `${endingTransition}\n${cleaned}\n${prompt}`;
    assert.equal(screen.split(endingTransition).length - 1, 1);
    assert.equal(screen.split(prompt).length - 1, 1);
  }
});

test("follow-up summary keeps one short reminder of the earlier reply", () => {
  assert.equal(
    briefReply("Short stops still matter."),
    "Short stops still matter.",
  );
  assert.equal(
    briefReply(
      "Rents rose faster nearby [Brown, PDF p. 9](/research/abc?start=1&end=4). Evictions did not.",
    ),
    "Rents rose faster nearby Brown, PDF p. 9. Evictions did not.",
  );
  const long = "Reliability improved for riders. ".repeat(20);
  assert.ok(briefReply(long).length <= 181);
  assert.match(briefReply(long), /Reliability improved for riders\./);
});

test("character replies omit UI-owned follow-up offers, including saved replies", () => {
  const answer = "A dedicated lane would make my bus trip more reliable.";
  for (const offer of [
    "You may ask me one brief follow-up question.",
    "You may ask Malik one brief follow-up, or move on to your next person.",
    "**You may ask me one brief follow-up question.**",
  ]) {
    assert.equal(dialogueNarrative(`${answer}\n\n${offer}`), answer);
  }
  assert.equal(dialogueNarrative(answer), answer);
  assert.equal(
    dialogueNarrative(
      "Your follow-up asks about access. Short stops still matter.",
    ),
    "Your follow-up asks about access. Short stops still matter.",
  );
});

test("mitigation review hides internal instructions while preserving proposed changes", () => {
  const recommendation =
    "Your recommendation is Option B with additional pedestrian improvements.";
  const change =
    "You mentioned delivery access. Consider whether a loading zone would address that concern.";
  assert.equal(
    mitigationNarrative(
      `Mitigation Gate Review\n\n${recommendation}\n\n${change}\n\nThe application may now set MITIGATION_GATE to RESOLVED and proceed to the hard completion check.`,
    ),
    `${recommendation}\n\n${change}`,
  );
  assert.equal(mitigationNarrative(change), change);
  assert.ok(mitigationNarrative("MITIGATION_GATE is RESOLVED").length > 0);
});
