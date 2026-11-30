// Shared backend helpers for the Eat & Evolve leaderboard.
// Credentials come only from the FIREBASE_SERVICE_ACCOUNT environment variable (set in Netlify).
import crypto from "node:crypto";

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "https://samrenee68-sys.github.io,https://eat-evolve.netlify.app")
  .split(",").map(s => s.trim()).filter(Boolean);

let sa = null;
function account() {
  if (!sa) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error("missing FIREBASE_SERVICE_ACCOUNT");
    sa = JSON.parse(raw);
    sa.private_key = String(sa.private_key).replace(/\\n/g, "\n");
  }
  return sa;
}

// Secret for signing run tokens, derived from the private key so no second secret is needed.
let tokenKey = null;
function secret() {
  if (!tokenKey) tokenKey = crypto.createHash("sha256").update("eat-evolve-run-token:" + account().private_key).digest();
  return tokenKey;
}

const b64url = buf => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = s => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

// ---------- Google access token (service account JWT) ----------
let cached = { token: null, exp: 0 };
async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (cached.token && cached.exp - 60 > now) return cached.token;
  const a = account();
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: a.client_email, scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600
  }));
  const sig = b64url(crypto.createSign("RSA-SHA256").update(header + "." + claim).sign(a.private_key));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claim}.${sig}` })
  });
  if (!res.ok) throw new Error("token " + res.status);
  const j = await res.json();
  cached = { token: j.access_token, exp: now + (j.expires_in || 3600) };
  return cached.token;
}

// ---------- Firestore REST ----------
const base = () => `https://firestore.googleapis.com/v1/projects/${account().project_id}/databases/(default)/documents`;
export async function fs(path, opts = {}) {
  const res = await fetch(base() + path, {
    ...opts, headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await accessToken()), ...(opts.headers || {}) }
  });
  return res;
}
export const intVal = f => Number(f && f.integerValue) || 0;
export const strVal = f => (f && f.stringValue) || "";

// ---------- HTTP helpers ----------
export function cors(req) {
  const origin = req.headers.get("origin") || "";
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return { "Access-Control-Allow-Origin": allow, "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
}
export function json(req, status, body, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req), ...extra } });
}
export const preflight = req => new Response(null, { status: 204, headers: cors(req) });

// ---------- names ----------
export const cleanNick = n => String(n || "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
export const nameKey = n => n.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "player";

// ---------- run tokens ----------
export function makeToken() {
  const payload = b64url(JSON.stringify({ rid: crypto.randomBytes(12).toString("hex"), iat: Date.now() }));
  const sig = b64url(crypto.createHmac("sha256", secret()).update(payload).digest());
  return payload + "." + sig;
}
export function readToken(tok) {
  if (typeof tok !== "string" || tok.length > 300 || !tok.includes(".")) return null;
  const [payload, sig] = tok.split(".");
  const good = b64url(crypto.createHmac("sha256", secret()).update(payload).digest());
  const a = Buffer.from(sig || ""), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const p = JSON.parse(fromB64url(payload).toString()); return (p && typeof p.rid === "string" && Number.isFinite(p.iat)) ? p : null; } catch { return null; }
}

// ---------- plausibility (mirrors the game's scoring) ----------
const STAGE_R = [6, 10, 16, 26, 40, 62, 95];
export function plausible(score, stage, seconds) {
  if (!Number.isInteger(score) || !Number.isInteger(stage)) return "bad numbers";
  if (stage < 0 || stage > 6 || score < 0 || score > 5000000) return "out of range";
  if (seconds < 5) return "run too short";
  if (seconds > 3 * 3600) return "run too long";
  const bonus = 500 * stage * (stage + 1) / 2;
  if (score < bonus) return "score does not match stage";
  if (stage > Math.floor(seconds / 5)) return "evolved too fast";
  if ((score - bonus) > seconds * 60 * STAGE_R[stage] * 1.28) return "points too fast";
  return null;
}

// ---------- rate limit (per hashed IP, per minute) ----------
export async function rateLimited(req, context, bucket, max) {
  const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "unknown";
  const id = crypto.createHmac("sha256", secret()).update(bucket + ":" + ip).digest("hex").slice(0, 32);
  const minute = Math.floor(Date.now() / 60000);
  const path = `/ratelimits/${id}`;
  const cur = await fs(path);
  let count = 0;
  if (cur.ok) { const f = (await cur.json()).fields || {}; if (intVal(f.minute) === minute) count = intVal(f.count); }
  if (count >= max) return true;
  await fs(path, { method: "PATCH", body: JSON.stringify({ fields: { minute: { integerValue: String(minute) }, count: { integerValue: String(count + 1) } } }) });
  return false;
}
