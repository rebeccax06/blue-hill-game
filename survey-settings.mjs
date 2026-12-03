import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
let postgres;
export async function responseDatabase() {
  if (!postgres) {
    const { Pool } = await import("pg");
    postgres = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      query_timeout: 10000,
    });
    postgres.on("error", () =>
      console.error("Idle PostgreSQL connection failed"),
    );
  }
  return postgres;
}
function settingsPath() {
  const config =
    process.env.SURVEY_CONFIG_PATH ||
    fileURLToPath(new URL("./data/surveys.json", import.meta.url));
  return (
    process.env.COLLECTION_SETTINGS_PATH ||
    path.join(path.dirname(config), "collection-settings.json")
  );
}
function surveyPath() {
  return path.join(path.dirname(settingsPath()), "survey-questions.json");
}
export async function surveyOverride() {
  if (process.env.DATABASE_URL) {
    try {
      const result = await (
        await responseDatabase()
      ).query(
        "select survey_questions from public.game_settings where id = true",
      );
      return result.rows[0]?.survey_questions ?? null;
    } catch (error) {
      if (["42P01", "42703"].includes(error.code)) return null;
      throw error;
    }
  }
  try {
    return JSON.parse(await readFile(surveyPath(), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}
export async function saveSurveyOverride(config, previousVersion) {
  if (process.env.DATABASE_URL) {
    try {
      const result = await (
        await responseDatabase()
      ).query(
        `update public.game_settings set survey_questions = $1
         where id = true and (survey_questions->>'version') is not distinct from $2`,
        [JSON.stringify(config), previousVersion],
      );
      if (result.rowCount) return;
      throw Object.assign(
        Error("Settings changed. Reload Admin and try again."),
        { status: 409 },
      );
    } catch (error) {
      if (!["42P01", "42703"].includes(error.code)) throw error;
      throw Object.assign(
        Error(
          "Run supabase/migrations/003_survey_questions.sql in Supabase, then retry.",
        ),
        { status: 409 },
      );
    }
  }
  await writeSettings(surveyPath(), config);
}
async function writeSettings(target, value) {
  await mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
  await rename(temp, target);
}
export async function collectionControl(database) {
  if (database || process.env.DATABASE_URL) {
    try {
      const result = await (database || (await responseDatabase())).query(
        "select collection_enabled, updated_at from public.game_settings where id = true",
      );
      const row = result.rows[0];
      return {
        collectionEnabled: row?.collection_enabled ?? null,
        updatedAt: row?.updated_at ?? null,
        storage: "postgres",
        needsMigration: !row,
      };
    } catch (error) {
      if (error.code === "42P01")
        return {
          collectionEnabled: null,
          updatedAt: null,
          storage: "postgres",
          needsMigration: true,
        };
      throw error;
    }
  }
  try {
    const value = JSON.parse(await readFile(settingsPath(), "utf8"));
    if (typeof value.collectionEnabled !== "boolean")
      throw Error("Invalid collection settings");
    return { ...value, storage: "file", needsMigration: false };
  } catch (error) {
    if (error.code === "ENOENT")
      return {
        collectionEnabled: null,
        updatedAt: null,
        storage: "file",
        needsMigration: false,
      };
    throw error;
  }
}
export async function saveCollectionControl(enabled, database) {
  if (typeof enabled !== "boolean")
    throw Object.assign(Error("Choose on or off."), { status: 400 });
  if (database || process.env.DATABASE_URL) {
    try {
      const result = await (database || (await responseDatabase())).query(
        `insert into public.game_settings (id, collection_enabled, updated_at) values (true, $1, now()) on conflict (id) do update set collection_enabled=excluded.collection_enabled, updated_at=excluded.updated_at returning collection_enabled, updated_at`,
        [enabled],
      );
      return {
        collectionEnabled: result.rows[0].collection_enabled,
        updatedAt: result.rows[0].updated_at,
        storage: "postgres",
        needsMigration: false,
      };
    } catch (error) {
      if (error.code === "42P01")
        throw Object.assign(
          Error(
            "Run supabase/migrations/002_game_settings.sql in the Supabase SQL Editor, then retry.",
          ),
          { status: 409 },
        );
      throw error;
    }
  }
  const target = settingsPath();
  const value = {
    collectionEnabled: enabled,
    updatedAt: new Date().toISOString(),
  };
  await writeSettings(target, value);
  return { ...value, storage: "file", needsMigration: false };
}
