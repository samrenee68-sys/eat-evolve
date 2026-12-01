import { fs, json, preflight, intVal, strVal } from "../lib/core.mjs";

export default async (req) => {
  if (req.method === "OPTIONS") return preflight(req);
  if (req.method !== "GET") return json(req, 405, { error: "method" });
  try {
    const res = await fs(":runQuery", {
      method: "POST",
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "scores" }], orderBy: [{ field: { fieldPath: "best" }, direction: "DESCENDING" }], limit: 100 } })
    });
    if (!res.ok) return json(req, 502, { error: "board unavailable" });
    const rows = (await res.json()).filter(x => x.document).map(x => {
      const f = x.document.fields || {};
      return { nick: strVal(f.nick), best: intVal(f.best), stage: intVal(f.stage) };
    });
    return json(req, 200, rows);
  } catch {
    return json(req, 500, { error: "server" });
  }
};

export const config = { path: "/api/board" };
