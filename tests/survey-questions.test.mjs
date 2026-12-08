import test from "node:test";
import assert from "node:assert/strict";
import { questionsForSurvey } from "../public/survey-questions.js";

const config = {
  post: {
    enabled: true,
    priorityRatings: true,
    questions: [{ id: "enjoyment", type: "rating", label: "Enjoyment" }],
  },
};
const priorities = ["Bus reliability", "Local businesses"];

test("each consulted person is rated once, across every selected priority", () => {
  const questions = questionsForSurvey(
    config,
    "post",
    {
      people: ["Malik", "Denise"],
      experts: ["Sam Rivera"],
      priorities: [0, 1],
    },
    priorities,
  );
  const ratings = questions.filter((q) => q.person);
  assert.deepEqual(
    ratings.map((q) => q.person),
    ["Malik", "Denise", "Sam Rivera"],
  );
  assert.ok(
    ratings.every((q) =>
      q.priorities.every((priority) => priorities.includes(priority)),
    ),
  );
  assert.equal(new Set(ratings.map((q) => q.id)).size, ratings.length);
});
