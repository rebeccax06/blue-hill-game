import { readFile, mkdir, writeFile, rename } from "node:fs/promises";
import path from "node:path";
const configPath =
  process.env.SURVEY_CONFIG_PATH ||
  new URL("./data/surveys.json", import.meta.url);
export async function surveyConfig() {
  const config = JSON.parse(await readFile(configPath, "utf8"));
  if (
    typeof config.version !== "string" ||
    typeof config.collectionEnabled !== "boolean"
  )
    throw Error("Invalid survey configuration");
  for (const phase of ["pre", "post"]) {
    const survey = config[phase];
    if (
      typeof survey?.enabled !== "boolean" ||
      !Array.isArray(survey.questions) ||
      survey.questions.length > 30
    )
      throw Error("Invalid survey configuration");
    const ids = new Set();
    for (const q of survey.questions) {
      if (
        !/^[a-zA-Z0-9_-]{1,64}$/.test(q.id) ||
        ids.has(q.id) ||
        !["text", "rating"].includes(q.type) ||
        typeof q.label !== "string" ||
        !q.label.trim()
      )
        throw Error("Invalid survey question");
      ids.add(q.id);
    }
  }
  return config;
}
let postgres;
export const responseUpsert = `
  insert into public.game_responses
    (session_id, phase, survey_version, received_at, answers, game)
  values ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
  on conflict (session_id, phase) do update set
    survey_version = excluded.survey_version,
    received_at = excluded.received_at,
    answers = excluded.answers,
    game = excluded.game
`;
export async function storePostgresResponse(record, database) {
  await database.query(responseUpsert, [
    record.sessionId,
    record.phase,
    record.version,
    record.receivedAt,
    JSON.stringify(record.answers),
    JSON.stringify(record.game),
  ]);
}
export const MAX_SURVEY_BYTES = 1024 * 1024;

// Validate each recorded field, never silently truncate a transcript.
// Unknown browser fields are excluded from the stored research record.
export function validateCollectedGame(game = {}) {
  const fail = () => {
    throw Object.assign(Error("Invalid game data"), { status: 400 });
  };
  const text = (value, maximum = 20000) => {
    if (value === undefined || value === null) return null;
    if (typeof value !== "string" || value.length > maximum) fail();
    return value;
  };
  const list = (value, maximum) => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > maximum) fail();
    return value;
  };
  const names = (value) =>
    list(value, 10).map((name) => {
      if (typeof name !== "string" || !name || name.length > 100) fail();
      return name;
    });
  const exchange = (value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) fail();
    const question = text(value.question, 5000),
      answer = text(value.answer);
    if (!question || !answer) fail();
    return { question, answer };
  };
  if (!game || typeof game !== "object" || Array.isArray(game)) fail();
  const transcripts = list(game.transcripts, 6).map((record) => {
    if (
      !record ||
      !["people", "experts"].includes(record.type) ||
      typeof record.name !== "string" ||
      !record.name ||
      record.name.length > 100
    )
      fail();
    return {
      type: record.type,
      name: record.name,
      introduction: text(record.introduction) || "",
      ...exchange(record),
      followup: record.followup == null ? null : exchange(record.followup),
      resolved: record.resolved === true,
    };
  });
  const priorities = list(game.priorities, 2);
  if (priorities.some((id) => !Number.isInteger(id) || id < 0 || id > 12))
    fail();
  let pressure = null;
  if (game.pressure != null) {
    if (typeof game.pressure !== "object" || Array.isArray(game.pressure))
      fail();
    pressure = {
      response: text(game.pressure.response, 5000),
      reason: text(game.pressure.reason, 5000),
    };
  }
  return {
    initial: ["A", "B", "C"].includes(game.initial) ? game.initial : null,
    final: ["A", "B", "C"].includes(game.final) ? game.final : null,
    amendments: Array.isArray(game.amendments)
      ? game.amendments
          .filter((v) => Number.isInteger(v) && v >= 1 && v <= 13)
          .slice(0, 2)
      : [],
    people: names(game.people),
    experts: names(game.experts),
    block: text(game.block, 100),
    priorities,
    transcripts,
    pressure,
    reflection: text(game.reflection, 5000),
    benefits: list(game.benefits, 3).map((value) => text(value, 5000)),
    synthesis: text(game.synthesis),
    mitigationReview: text(game.mitigationReview),
    ending: text(game.ending),
    notes: list(game.notes, 200).map((note) => {
      if (!note || typeof note !== "object" || Array.isArray(note)) fail();
      return { title: text(note.title, 500), text: text(note.text, 30000) };
    }),
    frozen: game.frozen === true,
  };
}

export async function submitSurvey(body) {
  const fail = (message) => {
    throw Object.assign(Error(message), { status: 400 });
  };
  const config = await surveyConfig();
  if (!config.collectionEnabled) return { stored: false };
  if (Buffer.byteLength(JSON.stringify(body) || "", "utf8") > MAX_SURVEY_BYTES)
    throw Object.assign(
      Error("Game record exceeds the 1 MiB submission limit"),
      { status: 413 },
    );
  if (
    !body ||
    !/^[0-9a-f-]{36}$/i.test(body.sessionId || "") ||
    !["pre", "post"].includes(body.phase)
  )
    fail("Invalid session");
  if (body.version !== config.version)
    fail("Survey changed. Reload the game before answering.");
  const questions = config[body.phase].enabled
    ? config[body.phase].questions
    : [];
  if (!Array.isArray(body.answers) || body.answers.length !== questions.length)
    fail("Invalid answers");
  const answers = questions.map((q, i) => {
    const answer = body.answers[i];
    if (
      answer?.id !== q.id ||
      (q.type === "rating"
        ? !Number.isInteger(answer.value) ||
          answer.value < 1 ||
          answer.value > 10
        : typeof answer.value !== "string" ||
          !answer.value.trim() ||
          answer.value.length > 5000)
    )
      fail("Invalid answer");
    return { ...q, value: answer.value };
  });
  const record = {
    sessionId: body.sessionId,
    phase: body.phase,
    version: config.version,
    receivedAt: new Date().toISOString(),
    answers,
    game: validateCollectedGame(body.game),
  };
  if (process.env.DATABASE_URL) {
    if (!postgres) {
      const { Pool } = await import("pg");
      postgres = new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 5,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 30000,
        query_timeout: 10000,
      });
      // Prevent idle connection errors from crashing the game server.
      postgres.on("error", () =>
        console.error("Idle PostgreSQL connection failed"),
      );
    }
    await storePostgresResponse(record, postgres);
  } else {
    const directory =
      process.env.RESPONSE_DATA_DIR ||
      new URL("./data/responses/", import.meta.url);
    await mkdir(directory, { recursive: true });
    const target = path.join(
      directory instanceof URL
        ? (await import("node:url")).fileURLToPath(directory)
        : directory,
      `${record.sessionId}-${record.phase}.json`,
    );
    const temporary = `${target}.${crypto.randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(record, null, 2), {
      mode: 0o600,
    });
    await rename(temporary, target);
  }
  return { stored: true };
}
