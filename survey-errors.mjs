// Safe diagnostics: never return/log raw database errors, connection strings,
// SQL parameters, or player text.
export function surveySaveFailure(error) {
  if (
    Number.isInteger(error?.status) &&
    error.status >= 400 &&
    error.status < 500
  )
    return {
      status: error.status,
      code: "SURVEY_VALIDATION",
      message: error.message,
    };
  const cause = error?.cause || error;
  const detail = cause?.code || error?.code;
  let code = "RESPONSE_STORAGE";
  if (["28P01", "28000"].includes(detail)) code = "DB_AUTH";
  else if (["42P01", "42703"].includes(detail)) code = "DB_SCHEMA";
  else if (detail === "42501") code = "DB_PERMISSION";
  else if (
    detail === "3D000" ||
    /tenant or user not found/i.test(String(cause?.message || ""))
  )
    code = "DB_CONFIG";
  else if (
    [
      "SELF_SIGNED_CERT_IN_CHAIN",
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
      "CERT_HAS_EXPIRED",
      "ERR_TLS_CERT_ALTNAME_INVALID",
    ].includes(detail)
  )
    code = "DB_TLS";
  else if (
    [
      "ENOTFOUND",
      "EAI_AGAIN",
      "ECONNREFUSED",
      "ENETUNREACH",
      "EHOSTUNREACH",
      "ETIMEDOUT",
      "ECONNRESET",
      "53300",
      "57P03",
    ].includes(detail) ||
    /^08\w{3}$/.test(String(detail)) ||
    /timeout|timed out/i.test(String(cause?.message || ""))
  )
    code = "DB_CONNECTION";
  else if (["EACCES", "EPERM", "EROFS", "ENOSPC"].includes(detail))
    code = "FILE_STORAGE";
  const detailCode =
    typeof detail === "string" && /^[A-Z0-9_]{2,48}$/.test(detail)
      ? detail
      : "UNCLASSIFIED";
  return {
    status: 503,
    code,
    detailCode,
    message: `Responses could not be saved (${code}). Your answers remain on this device. Please retry or contact the study organizer.`,
  };
}
