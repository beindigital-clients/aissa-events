/**
 * Serveur d'essai : les vraies fonctions Convex du dossier `convex/`, exécutées en mémoire par `convex-test`, derrière le protocole que
 * parle le client Convex (temps réel, appels HTTP, fichiers, routes HTTP). Il sert aux essais sur un ordinateur sans compte Convex et
 * aux tests de bout en bout. Rien n'est gardé à l'arrêt. Il n'écoute que cette machine et ne sert jamais en production.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { convexTest, type TestConvex } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { ConvexError, convexToJson, jsonToConvex, type JSONValue, type Value } from "convex/values";
import { WebSocketServer, type WebSocket } from "ws";
import schema from "../../convex/schema";
import { verifyIdentity } from "../../convex/lib/authCore";
import { createFakeSanity, sanityEnv, startingDocs } from "./sanity";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "convex");
type Kind = "query" | "mutation" | "action";
type Exported = ((...a: never[]) => unknown) & { isQuery?: boolean; isMutation?: boolean; isAction?: boolean; isPublic?: boolean; _handler?: (...a: unknown[]) => unknown; __seen?: boolean };
type Identity = { subject: string; sid: string } | null;
export type SentMail = { to: string[]; subject: string; text: string; html: string };

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

const ts64 = (n: number): string => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b.toString("base64");
};

export async function startServer(opts: { port: number; appUrl: string; env?: Record<string, string>; seed?: string | null; mail?: boolean }) {
  const origin = `http://127.0.0.1:${opts.port}`;
  Object.assign(process.env, {
    CONVEX_SITE_URL: origin, CONVEX_CLOUD_URL: origin, APP_URL: opts.appUrl,
    ...(opts.mail === false ? {} : { RESEND_API_KEY: "essai", EMAIL_FROM: "Aïssa Events <essai@example.invalid>", MAIL_CAPTURE_URL: `${origin}/__mail` }),
    ...sanityEnv(origin), ...opts.env,
  });
  const sanity = createFakeSanity(await startingDocs());

  // ---------------------------------------------------------------- fonctions
  let dirty = false;
  const mods = new Map<string, () => Promise<unknown>>();
  for (const file of walk(ROOT)) {
    if (!/\.(ts|js)$/.test(file) || /\.(d|test)\.ts$/.test(file)) continue;
    const key = `/convex/${relative(ROOT, file).replace(/\\/g, "/")}`;
    mods.set(key, async () => {
      const mod = (await import(pathToFileURL(file).href)) as Record<string, Exported>;
      // chaque écriture, même planifiée, réveille les abonnements
      for (const fn of Object.values(mod)) {
        if (!fn || typeof fn !== "function" || !fn.isMutation || fn.__seen || !fn._handler) continue;
        const inner = fn._handler;
        fn.__seen = true;
        fn._handler = async (...a: unknown[]) => {
          try {
            return await inner(...a);
          } finally {
            dirty = true;
          }
        };
      }
      return mod;
    });
  }
  const modules = Object.fromEntries(mods);
  let t: TestConvex<typeof schema> = convexTest(schema, modules as never);
  let clock = Date.now();
  const mails: SentMail[] = [];
  const mailUrlPrefix = /https:\/\/some-deployment\.convex\.cloud\/api\/storage\/(upload\?token=[\d.e-]+|[A-Za-z0-9+/=_-]+)/g;
  const rewrite = (json: string): string => json.replace(mailUrlPrefix, (_, tail: string) => (tail.startsWith("upload") ? `${origin}/api/storage/upload` : `${origin}/api/storage/${encodeURIComponent(tail)}`));

  const reset = async (seed: string | null | undefined) => {
    t = convexTest(schema, modules as never);
    mails.length = 0;
    sanity.reset();
    if (seed) await t.mutation(makeFunctionReference<"mutation">(seed) as never, ...([{}] as never));
    dirty = true;
  };
  if (opts.seed) await reset(opts.seed);

  async function isPublic(path: string, kind: Kind): Promise<boolean> {
    const [mod, name = "default"] = path.replace(/\.js(?=:|$)/, "").split(":");
    const load = mods.get(`/convex/${mod}.ts`);
    const fn = load ? ((await load()) as Record<string, Exported>)[name] : undefined;
    return !!fn?.isPublic && !!(kind === "query" ? fn.isQuery : kind === "mutation" ? fn.isMutation : fn.isAction);
  }
  const asWho = (who: Identity) => (who ? t.withIdentity({ subject: who.subject, sid: who.sid, issuer: origin } as never) : t);

  type Outcome = { ok: true; value: JSONValue } | { ok: false; message: string; data?: JSONValue };
  async function call(kind: Kind, path: string, args: JSONValue, who: Identity, meta: { ip: string | null; userAgent: string | null }): Promise<Outcome> {
    try {
      if (!(await isPublic(path, kind))) return { ok: false, message: `Could not find public function for '${path}'` };
      const run = (asWho(who) as unknown as { withRequestMetadata(m: unknown): Record<Kind, (ref: unknown, a: unknown) => Promise<unknown>> }).withRequestMetadata(meta);
      const value = await run[kind](makeFunctionReference(path), jsonToConvex(args));
      return { ok: true, value: JSON.parse(rewrite(JSON.stringify(convexToJson((value === undefined ? null : value) as Value)))) as JSONValue };
    } catch (e) {
      if (e instanceof ConvexError) {
        const data = (e as ConvexError<Value>).data;
        return { ok: false, message: `Uncaught ConvexError: ${typeof data === "string" ? data : JSON.stringify(data)}`, data: convexToJson(data) };
      }
      console.error(`[${path}]`, e);
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }
  async function identify(token: string): Promise<Identity> {
    const keys = (await t.run((ctx) => ctx.db.query("signingKeys").collect())) as { publicJwk: string }[];
    for (const k of keys) {
      const ok = await verifyIdentity(token, k.publicJwk, Date.now(), { issuer: origin, audience: "aissa-hub" });
      if (ok) return { subject: ok.sub, sid: ok.sid };
    }
    return null;
  }

  // ---------------------------------------------------------------- temps réel
  interface Sub { path: string; args: JSONValue; last: string }
  interface Peer { ws: WebSocket; subs: Map<number, Sub>; who: Identity; version: { querySet: number; identity: number; ts: number }; queue: Promise<void>; meta: { ip: string | null; userAgent: string | null } }
  const peers = new Set<Peer>();
  const enqueue = (p: Peer, job: () => Promise<void>) => (p.queue = p.queue.then(job).catch((e) => console.error(e)));

  async function refresh(p: Peer, next: Partial<Peer["version"]> = {}, removed: number[] = [], force = false) {
    const mods: unknown[] = removed.map((queryId) => ({ type: "QueryRemoved", queryId }));
    for (const [queryId, sub] of p.subs) {
      const r = await call("query", sub.path, sub.args, p.who, p.meta);
      const key = JSON.stringify(r);
      if (key === sub.last) continue;
      sub.last = key;
      mods.push(r.ok ? { type: "QueryUpdated", queryId, value: r.value, logLines: [], journal: null } : { type: "QueryFailed", queryId, errorMessage: r.message, logLines: [], journal: null, ...(r.data !== undefined ? { errorData: r.data } : {}) });
    }
    if (!mods.length && !force && Object.keys(next).length === 0) return;
    const wire = (v: Peer["version"]) => ({ querySet: v.querySet, identity: v.identity, ts: ts64(v.ts) });
    const start = { ...p.version };
    p.version = { ...p.version, ...next, ts: Math.max(++clock, p.version.ts + 1) };
    if (p.ws.readyState === 1) p.ws.send(JSON.stringify({ type: "Transition", startVersion: wire(start), endVersion: wire(p.version), modifications: mods }));
  }
  const beat = setInterval(() => {
    if (!dirty) return;
    dirty = false;
    for (const p of peers) void enqueue(p, () => refresh(p));
  }, 60);
  const ping = setInterval(() => peers.forEach((p) => p.ws.readyState === 1 && p.ws.send('{"type":"Ping"}')), 15_000);

  // ---------------------------------------------------------------- HTTP
  const body = async (req: IncomingMessage): Promise<Buffer> => {
    const parts: Buffer[] = [];
    for await (const c of req) parts.push(c as Buffer);
    return Buffer.concat(parts);
  };
  const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*, Authorization, Content-Type, Convex-Client", "Access-Control-Allow-Methods": "*" };
  const json = (res: ServerResponse, status: number, value: unknown) => res.writeHead(status, { ...CORS, "Content-Type": "application/json" }).end(JSON.stringify(value));
  const metaOf = (req: IncomingMessage) => ({ ip: req.socket.remoteAddress ?? null, userAgent: req.headers["user-agent"] ?? null });

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", origin);
      if (req.method === "OPTIONS") return void res.writeHead(204, CORS).end();
      if (url.pathname === "/__health") return json(res, 200, { ok: true });
      if (url.pathname === "/__mail") {
        if (req.method === "POST") {
          mails.push(JSON.parse((await body(req)).toString()) as SentMail);
          return json(res, 200, { id: `essai-${mails.length}` });
        }
        return json(res, 200, mails);
      }
      // gestes d'essai : vider la base, appeler une fonction interne (travaux du matin, données de démonstration)
      if (url.pathname === "/__reset") {
        const { seed } = JSON.parse((await body(req)).toString() || "{}") as { seed?: string | null };
        await reset(seed);
        return json(res, 200, { ok: true });
      }
      // faux Sanity et faux site public
      if (url.pathname.startsWith("/__sanity/") || /^\/__site(\/|$)/.test(url.pathname)) {
        const auth = req.headers.authorization;
        const r = url.pathname.startsWith("/__site") ? sanity.site(req.method ?? "GET", url.pathname.slice("/__site".length) || "/", auth) : await sanity.handle(req.method ?? "GET", url.pathname.slice("/__sanity".length), auth, new Uint8Array(await body(req)), req.headers["content-type"]);
        return void res.writeHead(r.status, { ...CORS, "Content-Type": r.type }).end(r.body);
      }
      if (url.pathname === "/__run") {
        const { path, kind, args } = JSON.parse((await body(req)).toString()) as { path: string; kind: Kind; args?: JSONValue };
        const value = await (t as unknown as Record<Kind, (r: unknown, a: unknown) => Promise<unknown>>)[kind](makeFunctionReference(path), jsonToConvex(args ?? {}));
        return json(res, 200, { value: value === undefined ? null : convexToJson(value as Value) });
      }
      if (url.pathname === "/api/storage/upload") {
        const blob = new Blob([new Uint8Array(await body(req))], { type: req.headers["content-type"] ?? "application/octet-stream" });
        const storageId = await t.run((ctx) => ctx.storage.store(blob));
        return json(res, 200, { storageId });
      }
      if (url.pathname.startsWith("/api/storage/")) {
        const sha = decodeURIComponent(url.pathname.slice("/api/storage/".length));
        const file = await t.run(async (ctx) => {
          const meta = (await ctx.db.system.query("_storage").collect()).find((m) => m.sha256 === sha);
          const blob = meta ? await ctx.storage.get(meta._id) : null;
          return blob ? { type: meta?.contentType ?? "application/octet-stream", data: await blob.arrayBuffer() } : null;
        });
        if (!file) return json(res, 404, { error: "absent" });
        return void res.writeHead(200, { ...CORS, "Content-Type": file.type, "Cache-Control": "private, max-age=3600" }).end(Buffer.from(file.data));
      }
      const fn = url.pathname.match(/^\/api\/(query|mutation|action)$/)?.[1] as Kind | undefined;
      if (fn) {
        const { path, args } = JSON.parse((await body(req)).toString()) as { path: string; args: JSONValue[] | JSONValue };
        const bearer = req.headers.authorization?.replace(/^Bearer /, "");
        const r = await call(fn, path, Array.isArray(args) ? (args[0] ?? {}) : args, bearer ? await identify(bearer) : null, metaOf(req));
        return json(res, r.ok ? 200 : 560, r.ok ? { status: "success", value: r.value, logLines: [] } : { status: "error", errorMessage: r.message, logLines: [], ...(r.data !== undefined ? { errorData: r.data } : {}) });
      }
      const data = req.method === "GET" || req.method === "HEAD" ? undefined : new Uint8Array(await body(req));
      const reply = await t.fetch(`${url.pathname}${url.search}`, { method: req.method, headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])), body: data as BodyInit | undefined });
      res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(Buffer.from(await reply.arrayBuffer()));
    } catch (e) {
      console.error(e);
      json(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  });

  const wss = new WebSocketServer({ server });
  wss.on("connection", (ws, req) => {
    const p: Peer = { ws, subs: new Map(), who: null, version: { querySet: 0, identity: 0, ts: 0 }, queue: Promise.resolve(), meta: metaOf(req) };
    peers.add(p);
    ws.on("close", () => peers.delete(p));
    ws.on("error", () => peers.delete(p));
    ws.on("message", (raw) => {
      const m = JSON.parse(String(raw)) as Record<string, never> & { type: string };
      const send = (value: unknown) => ws.readyState === 1 && ws.send(JSON.stringify(value));
      if (m.type === "Authenticate")
        void enqueue(p, async () => {
          const a = m as unknown as { tokenType: string; value?: string; baseVersion: number };
          const who = a.tokenType === "User" && a.value ? await identify(a.value) : null;
          if (a.tokenType === "User" && !who) return void send({ type: "AuthError", error: "Could not verify token", baseVersion: a.baseVersion, authUpdateAttempted: true });
          p.who = who;
          await refresh(p, { identity: a.baseVersion + 1 }, [], true);
        });
      else if (m.type === "ModifyQuerySet")
        void enqueue(p, async () => {
          const a = m as unknown as { newVersion: number; modifications: ({ type: "Add"; queryId: number; udfPath: string; args: JSONValue[] } | { type: "Remove"; queryId: number })[] };
          const removed: number[] = [];
          for (const q of a.modifications) {
            if (q.type === "Add") p.subs.set(q.queryId, { path: q.udfPath, args: q.args[0] ?? {}, last: "" });
            else if (p.subs.delete(q.queryId)) removed.push(q.queryId);
          }
          await refresh(p, { querySet: a.newVersion }, removed, true);
        });
      else if (m.type === "Mutation")
        void enqueue(p, async () => {
          const a = m as unknown as { requestId: number; udfPath: string; args: JSONValue[] };
          const r = await call("mutation", a.udfPath, a.args[0] ?? {}, p.who, p.meta);
          const ts = ++clock;
          send(r.ok ? { type: "MutationResponse", requestId: a.requestId, success: true, result: r.value, ts: ts64(ts), logLines: [] } : { type: "MutationResponse", requestId: a.requestId, success: false, result: r.message, logLines: [], ...(r.data !== undefined ? { errorData: r.data } : {}) });
          await refresh(p, {}, [], true);
        });
      else if (m.type === "Action") {
        const a = m as unknown as { requestId: number; udfPath: string; args: JSONValue[] };
        void call("action", a.udfPath, a.args[0] ?? {}, p.who, p.meta).then((r) => send({ type: "ActionResponse", requestId: a.requestId, success: r.ok, result: r.ok ? r.value : r.message, logLines: [], ...(!r.ok && r.data !== undefined ? { errorData: r.data } : {}) }));
      }
    });
  });

  await new Promise<void>((ok, ko) => server.once("error", ko).listen(opts.port, "127.0.0.1", ok));
  return {
    origin, mails, reset,
    stop: async () => {
      clearInterval(beat);
      clearInterval(ping);
      wss.clients.forEach((c) => c.terminate());
      await new Promise((ok) => server.close(ok));
    },
  };
}
