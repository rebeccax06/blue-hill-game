import test from "node:test";
import assert from "node:assert/strict";
import { surveySaveFailure } from "../survey-errors.mjs";

test("survey save diagnostics distinguish failures without exposing credentials or player text", () => {
  const secret =
    "postgresql://user:private-password@private-host/private-database";
  const errors = [
    ["28P01", "DB_AUTH"],
    ["SELF_SIGNED_CERT_IN_CHAIN", "DB_TLS"],
    ["42P01", "DB_SCHEMA"],
    ["42501", "DB_PERMISSION"],
    ["ENETUNREACH", "DB_CONNECTION"],
    ["53300", "DB_CONNECTION"],
    ["EACCES", "FILE_STORAGE"],
  ];
  for (const [code, expected] of errors) {
    const result = surveySaveFailure(
      Object.assign(new Error(secret), {
        code,
        query: "private player answer",
        parameters: [secret],
      }),
    );
    assert.equal(result.code, expected);
    assert.equal(result.status, 503);
    assert.ok(!JSON.stringify(result).includes(secret));
    assert.ok(!JSON.stringify(result).includes("private player answer"));
    assert.match(result.message, /answers remain/);
  }
  assert.equal(
    surveySaveFailure(new Error("Tenant or user not found")).code,
    "DB_CONFIG",
  );
  assert.equal(
    surveySaveFailure(
      new Error("Connection terminated due to connection timeout"),
    ).code,
    "DB_CONNECTION",
  );
  assert.equal(
    surveySaveFailure(
      new Error("wrapper", {
        cause: Object.assign(new Error(secret), { code: "28P01" }),
      }),
    ).code,
    "DB_AUTH",
  );
  const unknown = surveySaveFailure(
    Object.assign(new Error(secret), { code: secret }),
  );
  assert.equal(unknown.detailCode, "UNCLASSIFIED");
  assert.ok(!JSON.stringify(unknown).includes(secret));
});

test("survey validation messages reach the browser instead of being hidden as storage failures", () => {
  const result = surveySaveFailure(
    Object.assign(
      new Error("Survey changed. Reload the game before answering."),
      { status: 400 },
    ),
  );
  assert.equal(result.status, 400);
  assert.equal(result.code, "SURVEY_VALIDATION");
  assert.match(result.message, /Survey changed/);
});
