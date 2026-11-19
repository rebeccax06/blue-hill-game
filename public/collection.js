// Only called for research submission when collectionEnabled is on.
// Do not send source plans, community-comment datasets, credentials, or UI state.
export function collectedGame(state, content) {
  const transcripts = ["people", "experts"].flatMap((type) =>
    (state[type] || []).map((record) => ({
      type,
      name: record.name,
      introduction:
        content[type]?.find((person) => person.name === record.name)?.intro ||
        "",
      question: record.question,
      answer: record.answer,
      followup: record.followup
        ? { question: record.followup.question, answer: record.followup.answer }
        : null,
      resolved: !!record.resolved,
    })),
  );
  return {
    initial: state.initial,
    final: state.final?.option || null,
    amendments: state.final?.amendments || [],
    people: (state.people || []).map((p) => p.name),
    experts: (state.experts || []).map((p) => p.name),
    block: state.final?.block?.id || state.block?.id || null,
    priorities: state.priorities || [],
    transcripts,
    pressure: state.pressure || null,
    reflection: state.reflection || null,
    benefits: state.benefits || [],
    synthesis: state.synthesis || null,
    mitigationReview: state.mitigationReview || null,
    ending: state.ending || null,
    notes: (state.notes || []).map(({ title, text }) => ({ title, text })),
    frozen: !!state.frozen,
  };
}
