// Servidor local que ejecuta el Worker compilado con D1/R2 emulados.
// Uso: npm run dev  (o: node scripts/dev-server.mjs --phase=voting)
// Crea un administrador de prueba: admin@premios.local / premios-local-2026
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { createEnv, localAssets } from "./local-runtime.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const port = Number(args.port ?? 8787);
await mkdir(path.join(root, ".data"), { recursive: true });

const worker = (await import(path.join(root, "dist/worker/index.js"))).default;
const env = await createEnv(root, { vars: { ENVIRONMENT: "development", SITE_URL: `http://localhost:${port}` } });

// Administrador local
const salt = Buffer.from(webcrypto.getRandomValues(new Uint8Array(16))).toString("base64");
const key = await webcrypto.subtle.importKey("raw", new TextEncoder().encode("premios-local-2026"), "PBKDF2", false, ["deriveBits"]);
const bits = await webcrypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: Buffer.from(salt, "base64"), iterations: 100000 }, key, 256);
await env.DB.prepare("INSERT INTO admin_users (email, name, role, password_hash, password_salt, iterations) VALUES (?1, ?2, 'admin', ?3, ?4, 100000)")
  .bind("admin@premios.local", "Administración local", Buffer.from(bits).toString("hex"), salt)
  .run();

if (args.phase) await env.DB.prepare("UPDATE settings SET value = ?1 WHERE key = 'phase'").bind(args.phase).run();

// Demostración de la publicación automática: --demo-ganadores=SEGUNDOS
// Crea papeletas de ejemplo, cierra la votación y publica los ganadores dentro de SEGUNDOS.
if (args["demo-ganadores"] !== undefined) {
  const secs = Number(args["demo-ganadores"]) || 0;
  const { results: noms } = await env.DB.prepare(
    "SELECT n.id, n.category_id FROM nominees n JOIN categories c ON c.id = n.category_id WHERE c.votable = 1 AND c.published = 1 AND n.published = 1 AND n.is_alternate = 0 ORDER BY n.category_id, n.id",
  ).all();
  const byCat = new Map();
  for (const n of noms) (byCat.get(n.category_id) ?? byCat.set(n.category_id, []).get(n.category_id)).push(n.id);
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const r = await env.DB.prepare(
      "INSERT INTO ballots (edition_id, device_hash, receipt_hash, status, local_day, created_at) VALUES (1, ?1, ?2, 'valid', '2026-12-05', ?3)",
    ).bind(`demo-${i}`, `demo-r-${i}`, now.toISOString()).run();
    const ballotId = r.meta.last_row_id;
    for (const [cat, ids] of byCat) {
      // Reparto desigual para que siempre haya un ganador claro
      const pick = ids[i < 6 ? 0 : i < 9 ? 1 % ids.length : i % ids.length];
      await env.DB.prepare("INSERT INTO votes (ballot_id, category_id, nominee_id) VALUES (?1, ?2, ?3)").bind(ballotId, cat, pick).run();
    }
  }
  const set = (k, v) => env.DB.prepare("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(k, v).run();
  await set("phase", "voting");
  await set("voting_opens_at", new Date(now.getTime() - 86_400_000).toISOString());
  await set("voting_closes_at", new Date(now.getTime() - 60_000).toISOString());
  await set("results_at", new Date(now.getTime() + secs * 1000).toISOString());
  await set("auto_winners", "1");
  console.log(`Demo: ganadores en ${secs} s`);
}

const assets = localAssets(path.join(root, "dist", "client"));

http
  .createServer(async (req, res) => {
    const url = `http://localhost:${port}${req.url}`;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    headers.set("CF-Connecting-IP", req.headers["x-test-ip"] ?? req.socket.remoteAddress ?? "127.0.0.1");
    const request = new Request(url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
    // Como en Cloudflare: primero archivos estáticos, después el Worker.
    let response = req.method === "GET" ? await assets.fetch(request) : null;
    if (!response || response.status === 404) response = await worker.fetch(request, env);
    res.statusCode = response.status;
    response.headers.forEach((v, k) => res.setHeader(k, v));
    const setCookies = response.headers.getSetCookie?.() ?? [];
    if (setCookies.length) res.setHeader("set-cookie", setCookies);
    res.end(Buffer.from(await response.arrayBuffer()));
  })
  .listen(port, () => console.log(`Premios InfoLinense en http://localhost:${port} (panel: /admin · admin@premios.local / premios-local-2026)`));
