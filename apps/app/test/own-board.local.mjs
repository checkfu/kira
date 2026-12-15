// my own board in memory behind /api, for looking at pages; never committed
import http from "node:http"
import { Effect, Layer, Scope } from "effect"
import { RpcSerialization, RpcServer } from "effect/rpc"
import * as Http from "effect/http"
import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { memory } from "../../../packages/board/test/sqlite.ts"
const BEN = "ben@example.test", now = Date.now(), at = (m) => person(BEN, now - m * 60000)
const b = makeBoard(memory()); b.people.join(BEN, "Ben", at(900)); b.people.invite("ada@example.test", at(899)); b.people.join("ada@example.test", "Ada", person("ada@example.test", now - 898 * 60000))
const BOT = `agent_${"c".repeat(32)}`; b.bots.connect(BOT, "Claude", at(890)); b.channels.create({ id: "c1", title: "general" }, at(880), "kc")
b.issues.file({ id: "issue_a", title: "Crash on save", status: "todo" }, at(800), "ki")
const { makeStages } = process.env.SEED ? await import(process.env.SEED) : { makeStages: () => {} }; await makeStages({ b, at, now, person, BOT, BEN })
const run = Effect.gen(function* () {
 const rpc = yield* RpcServer.toHttpEffect(Api, { disableFatalDefects: true }).pipe(Effect.provide([served(Effect.sync(() => handlers(b, PLAIN_HEADERS))), RpcSerialization.layerNdjson]))
 const ctx = yield* Effect.context()
 http.createServer(async (q, r) => { const chunks = []; for await (const c of q) chunks.push(c)
  if (!q.url.startsWith("/api/rpc")) { const j = { "/api/code/models": { models: process.env.NOHOST ? [] : ["model-one"] }, "/api/door": { url: null } }[q.url.split("?")[0]]; r.writeHead(j ? 200 : 404, { "content-type": "application/json" }); return r.end(j ? JSON.stringify(j) : "") }
  const web = new Request("http://x" + q.url, { method: q.method, headers: { "content-type": q.headers["content-type"] ?? "application/json", [ACTOR_HEADER]: BEN }, body: Buffer.concat(chunks) })
  const res = await Effect.runPromiseWith(ctx)(Effect.scoped(Effect.flatMap(Effect.provideService(rpc, Http.HttpServerRequest.HttpServerRequest, Http.HttpServerRequest.fromWeb(web)), (x) => Effect.promise(async () => { const w = Http.HttpServerResponse.toWeb(x); return { s: w.status, h: Object.fromEntries(w.headers), t: await w.text() } })))).catch((e) => ({ s: 500, h: {}, t: String(e) }))
  r.writeHead(res.s, res.h); r.end(res.t) }).listen(Number(process.env.BOARD_PORT ?? 46191)); console.log("own board up"); yield* Effect.never })
Effect.runPromise(Effect.scoped(run)).catch((e) => { console.log("FAILED", e); process.exit(1) })
setTimeout(() => process.exit(0), 50 * 60000)
