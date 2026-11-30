import { json, preflight, makeToken, rateLimited } from "../lib/core.mjs";

export default async (req, context) => {
  if (req.method === "OPTIONS") return preflight(req);
  if (req.method !== "POST") return json(req, 405, { error: "method" });
  try {
    if (await rateLimited(req, context, "start", 20)) return json(req, 429, { error: "slow down" });
    return json(req, 200, { token: makeToken() });
  } catch {
    return json(req, 500, { error: "server" });
  }
};

export const config = { path: "/api/start" };
