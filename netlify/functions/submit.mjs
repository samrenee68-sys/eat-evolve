import { fs, json, preflight, readToken, plausible, rateLimited, cleanNick, nameKey, intVal } from "../lib/core.mjs";

export default async (req, context) => {
  if (req.method === "OPTIONS") return preflight(req);
  if (req.method !== "POST") return json(req, 405, { error: "method" });
  try {
    if (await rateLimited(req, context, "submit", 10)) return json(req, 429, { error: "slow down" });

    let body;
    try { body = await req.json(); } catch { return json(req, 400, { error: "bad body" }); }
    const nick = cleanNick(body && body.nick);
    const score = Number(body && body.score), stage = Number(body && body.stage);
    if (!nick) return json(req, 400, { error: "name required" });

    const tok = readToken(body && body.token);
    if (!tok) return json(req, 403, { error: "invalid run" });
    const seconds = (Date.now() - tok.iat) / 1000;
    const why = plausible(score, stage, seconds);
    if (why) return json(req, 422, { error: why });

    // each run token can be used once
    const used = await fs(`/runs?documentId=${tok.rid}`, {
      method: "POST", body: JSON.stringify({ fields: { at: { timestampValue: new Date().toISOString() } } })
    });
    if (used.status === 409) return json(req, 409, { error: "run already submitted" });
    if (!used.ok) return json(req, 502, { error: "storage" });

    // one entry per name, keep the best
    const key = nameKey(nick), path = `/scores/${encodeURIComponent(key)}`;
    const cur = await fs(path);
    if (cur.ok) {
      const best = intVal(((await cur.json()).fields || {}).best);
      if (best >= score) return json(req, 200, { saved: false, best });
    }
    const put = await fs(path, {
      method: "PATCH",
      body: JSON.stringify({ fields: {
        nick: { stringValue: nick }, best: { integerValue: String(score) },
        stage: { integerValue: String(stage) }, updatedAt: { timestampValue: new Date().toISOString() }
      } })
    });
    if (!put.ok) return json(req, 502, { error: "storage" });
    return json(req, 200, { saved: true, best: score });
  } catch {
    return json(req, 500, { error: "server" });
  }
};

export const config = { path: "/api/submit" };
