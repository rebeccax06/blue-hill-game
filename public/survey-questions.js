export function questionsForSurvey(config, phase, game, priorities) {
  const survey = config[phase];
  if (!survey.enabled) return [];
  if (phase !== "post" || survey.priorityRatings !== true)
    return survey.questions;

  const names = [...new Set([...game.people, ...game.experts])];
  const selected = [...new Set(game.priorities)].filter(
    (id) => Number.isInteger(id) && typeof priorities[id] === "string",
  );
  return [
    ...survey.questions,
    ...names.map((person, index) => ({
      id: `priority-rating/${index}`,
      type: "rating",
      label: `How well did ${person} address your priorities?`,
      person,
      priorities: selected.map((id) => priorities[id]),
    })),
  ];
}
