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
    ...names.flatMap((person, index) =>
      selected.map((priorityId) => ({
        id: `priority-rating/${index}/${priorityId}`,
        type: "rating",
        label: `How well did ${person} address this priority?`,
        person,
        priorityId,
        priority: priorities[priorityId],
      })),
    ),
  ];
}
