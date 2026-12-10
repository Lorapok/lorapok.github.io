/** Append one NDJSON debug line for Cursor debug sessions (no secrets). */
import fs from "node:fs";

const LOG_PATH =
  process.env.LORAPOK_DEBUG_LOG ||
  "/mnt/NewVolume/Personal_Projects/lorapok.github.io/.cursor/debug-6e5cc2.log";
const SESSION = process.env.LORAPOK_DEBUG_SESSION || "6e5cc2";
const ENDPOINT =
  process.env.LORAPOK_DEBUG_ENDPOINT ||
  "http://127.0.0.1:7313/ingest/b9f2d574-a007-4f7d-a28f-7d069797fa21";

export function debugSessionLog(payload) {
  const line = JSON.stringify({
    sessionId: SESSION,
    timestamp: Date.now(),
    ...payload,
  });
  // #region agent log
  try {
    fs.appendFileSync(LOG_PATH, `${line}\n`, "utf8");
  } catch {
    // ignore
  }
  fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Debug-Session-Id": SESSION,
    },
    body: line,
  }).catch(() => {});
  // #endregion
}