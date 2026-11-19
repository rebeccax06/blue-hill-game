import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { collectedGame } from "../public/collection.js";

test("backend survey controls validate answers, disable collection, and save idempotently", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "bha-surveys-"));
  process.env.SURVEY_CONFIG_PATH = path.join(dir, "config.json");
  process.env.RESPONSE_DATA_DIR = path.join(dir, "responses");
  const originalDatabaseUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const config = {
      version: "1",
      collectionEnabled: true,
      pre: { enabled: false, questions: [] },
      post: {
        enabled: true,
        questions: [{ id: "enjoyment", type: "rating", label: "Enjoyment" }],
      },
    };
    await writeFile(process.env.SURVEY_CONFIG_PATH, JSON.stringify(config));
    const { surveyConfig, submitSurvey } = await import("../surveys.mjs");
    assert.deepEqual(await surveyConfig(), config);
    const body = {
      sessionId: randomUUID(),
      phase: "post",
      version: "1",
      answers: [{ id: "enjoyment", value: 8 }],
      game: {
        ...collectedGame(
          {
            initial: "A",
            final: {
              option: "B",
              amendments: [1, 7],
              block: { id: "section-15" },
            },
            priorities: [0, 2],
            block: { id: "section-01" },
            frozen: true,
            people: [
              {
                name: "Malik",
                question: "How about access? 🌳",
                answer: "Access matters.",
                resolved: true,
                followup: { question: "Why?", answer: "I take the bus." },
              },
            ],
            experts: [
              {
                name: "Jordan Ellis",
                question: "What about crossings?",
                answer: "Make crossings safer.",
                resolved: true,
              },
            ],
            pressure: { response: "Improve transit", reason: "Reliable trips" },
            reflection: "Access and shade",
            benefits: ["Riders", "Drivers", "Loading"],
            synthesis: "Two perspectives",
            mitigationReview: "Consider access",
            ending: "A simulated future",
            notes: [{ title: "My reflection", text: "Access and shade" }],
            apiKey: "must-not-serialize",
            conversation: [{ text: "UI scratch state" }],
          },
          {
            people: [{ name: "Malik", intro: "I ride the bus." }],
            experts: [
              { name: "Jordan Ellis", intro: "I study street safety." },
            ],
          },
        ),
        email: "not-stored@example.com",
      },
    };
    await assert.rejects(
      submitSurvey({ ...body, answers: [{ id: "enjoyment", value: 11 }] }),
      /Invalid answer/,
    );
    await assert.rejects(
      submitSurvey({ ...body, version: "old" }),
      /Survey changed/,
    );
    await assert.rejects(
      submitSurvey({ ...body, sessionId: "../../escape" }),
      /Invalid session/,
    );
    await submitSurvey(body);
    await submitSurvey({ ...body, answers: [{ id: "enjoyment", value: 9 }] });
    const files = await readdir(process.env.RESPONSE_DATA_DIR);
    assert.equal(files.length, 1);
    const saved = JSON.parse(
      await readFile(
        path.join(process.env.RESPONSE_DATA_DIR, files[0]),
        "utf8",
      ),
    );
    assert.equal(saved.answers[0].value, 9);
    assert.equal(saved.game.final, "B");
    assert.equal(saved.game.email, undefined);
    assert.equal(
      saved.game.block,
      "section-15",
      "record uses the frozen final block",
    );
    assert.equal(saved.game.transcripts.length, 2);
    assert.equal(saved.game.transcripts[0].question, "How about access? 🌳");
    assert.equal(saved.game.transcripts[0].followup.answer, "I take the bus.");
    assert.equal(
      saved.game.transcripts[1].introduction,
      "I study street safety.",
    );
    assert.equal(saved.game.reflection, "Access and shade");
    assert.deepEqual(saved.game.priorities, [0, 2]);
    assert.deepEqual(saved.game.pressure, body.game.pressure);
    assert.deepEqual(saved.game.notes, body.game.notes);
    assert.equal(saved.game.apiKey, undefined);
    assert.equal(saved.game.conversation, undefined);
    for (const transcripts of [
      [{ ...body.game.transcripts[0], answer: "x".repeat(20001) }],
      Array(7).fill(body.game.transcripts[0]),
      [{ ...body.game.transcripts[0], type: "arbitrary" }],
      [
        {
          ...body.game.transcripts[0],
          followup: { question: "Missing reply" },
        },
      ],
    ])
      await assert.rejects(
        submitSurvey({ ...body, game: { ...body.game, transcripts } }),
        /Invalid game data/,
      );

    // Complete records can exceed the old 100 kB request cap. Unicode must
    // survive arbitrary stream boundaries without replacement characters.
    const { handler } = await import("../server.mjs");
    const { MAX_SURVEY_BYTES } = await import("../surveys.mjs");
    const request = async (chunks) => {
      const req = Readable.from(chunks);
      Object.assign(req, { url: "/api/surveys", method: "POST", headers: {} });
      let status;
      const res = {
        writeHead(value) {
          status = value;
        },
        end() {},
      };
      await handler(req, res);
      return status;
    };
    const large = {
      ...body,
      game: {
        ...body.game,
        notes: Array.from({ length: 10 }, () => ({
          title: "Note",
          text: "🌳".repeat(3000),
        })),
      },
    };
    const encoded = Buffer.from(JSON.stringify(large));
    assert.ok(encoded.length > 100000 && encoded.length < MAX_SURVEY_BYTES);
    const chunks = Array.from(
      { length: Math.ceil(encoded.length / 127) },
      (_, i) => encoded.subarray(i * 127, (i + 1) * 127),
    );
    assert.equal(await request(chunks), 200);
    const largeSaved = JSON.parse(
      await readFile(
        path.join(process.env.RESPONSE_DATA_DIR, files[0]),
        "utf8",
      ),
    );
    assert.equal(
      largeSaved.game.transcripts[0].question,
      body.game.transcripts[0].question,
    );
    assert.deepEqual(largeSaved.game.notes, large.game.notes);
    assert.equal(await request([Buffer.alloc(MAX_SURVEY_BYTES + 1, 120)]), 413);
    assert.equal(await request(["{broken"]), 400);
    await assert.rejects(
      submitSurvey({
        ...body,
        game: { ...body.game, extra: "x".repeat(MAX_SURVEY_BYTES) },
      }),
      (error) => error.status === 413,
    );

    config.pre = {
      enabled: true,
      questions: [{ id: "before", type: "text", label: "Before?" }],
    };
    await writeFile(process.env.SURVEY_CONFIG_PATH, JSON.stringify(config));
    await submitSurvey({
      ...body,
      phase: "pre",
      answers: [{ id: "before", value: "My answer" }],
    });
    config.collectionEnabled = false;
    await writeFile(process.env.SURVEY_CONFIG_PATH, JSON.stringify(config));
    const beforeDisabled = await readFile(
      path.join(process.env.RESPONSE_DATA_DIR, files[0]),
      "utf8",
    );
    assert.deepEqual(await submitSurvey(body), { stored: false });
    assert.deepEqual(
      await submitSurvey({ ...body, game: { transcripts: "invalid" } }),
      { stored: false },
    );
    assert.equal(
      await readFile(
        path.join(process.env.RESPONSE_DATA_DIR, files[0]),
        "utf8",
      ),
      beforeDisabled,
    );
    assert.equal((await readdir(process.env.RESPONSE_DATA_DIR)).length, 2);
  } finally {
    delete process.env.SURVEY_CONFIG_PATH;
    delete process.env.RESPONSE_DATA_DIR;
    if (originalDatabaseUrl) process.env.DATABASE_URL = originalDatabaseUrl;
    await rm(dir, { recursive: true, force: true });
  }
});

test("Postgres stores question snapshots with parameterized, repeat-safe inserts", async () => {
  const { storePostgresResponse, responseUpsert } =
    await import("../surveys.mjs");
  const record = {
    sessionId: randomUUID(),
    phase: "post",
    version: "1",
    receivedAt: new Date().toISOString(),
    answers: [{ id: "text", value: "'); drop table game_responses; --" }],
    game: {
      initial: "A",
      final: "B",
      transcripts: [
        {
          type: "people",
          name: "Malik",
          question: "A question",
          answer: "An answer",
        },
      ],
    },
  };
  let captured;
  await storePostgresResponse(record, {
    query: async (...args) => {
      captured = args;
    },
  });
  assert.equal(captured[0], responseUpsert);
  assert.match(captured[0], /on conflict \(session_id, phase\) do update/i);
  assert.ok(!captured[0].includes("drop table"));
  assert.deepEqual(JSON.parse(captured[1][4]), record.answers);
  assert.deepEqual(JSON.parse(captured[1][5]), record.game);
  await assert.rejects(
    storePostgresResponse(record, {
      query: async () => {
        throw Error("unavailable");
      },
    }),
    /unavailable/,
  );
});
