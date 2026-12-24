import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { stripTypeScriptTypes } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout } from "node:timers/promises"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import workerd from "workerd"

// KIR-584. The board's transactions as the Workers runtime itself runs them: a Durable Object with
// its own SQLite, asked through `sqlOf`. The tests' database is asked the same in
// packages/board/test/Atomically.test.ts; this is what says the two agree.

const OBJECT = `
import { DurableObject } from "cloudflare:workers"
import { sqlOf } from "./BoardSql.js"

export class Asked extends DurableObject {
	fetch() {
		let wrote = 0
		const sql = sqlOf(this.ctx.storage, () => { wrote += 1 })
		sql.run("CREATE TABLE t (v TEXT)")
		const add = (v) => sql.run("INSERT INTO t VALUES (?)", v)
		const held = () => {
			const all = sql.all("SELECT v FROM t ORDER BY rowid").map((row) => row.v)
			sql.run("DELETE FROM t")
			return all
		}
		const caught = (work) => {
			try {
				sql.atomically(() => {
					work()
					throw new Error("no")
				})
			} catch {}
		}
		sql.atomically(() => {
			add("before")
			caught(() => add("inner"))
			add("after")
			caught(() => {
				add("inner again")
				sql.atomically(() => add("deeper"))
			})
		})
		const inner = held()
		caught(() => sql.atomically(() => add("inner")))
		const outer = held()
		sql.atomically(() => caught(() => {
			add("inner")
			sql.run("INSERT INTO missing VALUES (1)")
		}))
		const refusedByTheDatabase = held()
		sql.atomically(() => add("next"))
		const next = held()
		const counted = (work) => {
			const before = wrote
			work()
			return wrote - before
		}
		const writes = {
			read: counted(() => sql.all("SELECT v FROM t")),
			insert: counted(() => add("one")),
			returning: counted(() => sql.all("UPDATE t SET v = 'two' RETURNING v")),
			none: counted(() => sql.run("UPDATE t SET v = 'three' WHERE v = 'missing'")),
		}
		return Response.json({ inner, outer, refusedByTheDatabase, next, writes })
	}
}
export default {
	fetch: (request, env) => env.ASKED.get(env.ASKED.idFromName("one")).fetch(request),
}
`

/** What each block left behind, by what was thrown. */
const Left = Schema.Struct({
	inner: Schema.Array(Schema.String),
	outer: Schema.Array(Schema.String),
	refusedByTheDatabase: Schema.Array(Schema.String),
	next: Schema.Array(Schema.String),
	/** how many statements each kind of work was counted as writing with */
	writes: Schema.Record(Schema.String, Schema.Finite),
})

const freePort = () =>
	new Promise<number>((found, failed) => {
		const server = createServer()
		server.once("error", failed)
		server.listen(0, "127.0.0.1", () => {
			const address = server.address()
			server.close(() =>
				typeof address === "object" && address !== null
					? found(address.port)
					: failed(new Error("no port")),
			)
		})
	})

/** Serves the object in a folder of its own, and answers what it says. */
const asked = async (): Promise<typeof Left.Type> => {
	const folder = mkdtempSync(join(tmpdir(), "kira-board-sql-"))
	const port = await freePort()
	const source = readFileSync(new URL("../src/BoardSql.ts", import.meta.url), "utf8")
	writeFileSync(join(folder, "BoardSql.js"), stripTypeScriptTypes(source))
	writeFileSync(join(folder, "object.js"), OBJECT)
	writeFileSync(
		join(folder, "config.capnp"),
		`using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
	services = [
		(name = "main", worker = .asked),
		(name = "disk", disk = (path = ${JSON.stringify(folder)}, writable = true)),
	],
	sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "main")],
);
const asked :Workerd.Worker = (
	modules = [
		(name = "object.js", esModule = embed "object.js"),
		(name = "BoardSql.js", esModule = embed "BoardSql.js"),
	],
	compatibilityDate = "2026-11-01",
	durableObjectNamespaces = [(className = "Asked", uniqueKey = "asked", enableSql = true)],
	durableObjectStorage = (localDisk = "disk"),
	bindings = [(name = "ASKED", durableObjectNamespace = "Asked")],
);
`,
	)
	const served = spawn(workerd, ["serve", join(folder, "config.capnp")], { stdio: "pipe" })
	let said = ""
	served.stderr.on("data", (chunk: Buffer) => {
		said += chunk.toString()
	})
	try {
		for (let tries = 0; tries < 200; tries++) {
			const answer = await fetch(`http://127.0.0.1:${port}/`).catch(() => undefined)
			if (answer !== undefined) {
				assert.strictEqual(answer.status, 200, said)
				return Schema.decodeUnknownSync(Left)(await answer.json())
			}
			await setTimeout(100)
		}
		throw new Error(`workerd never answered: ${said}`)
	} finally {
		const ended = once(served, "exit")
		served.kill()
		await ended
		rmSync(folder, { recursive: true, force: true })
	}
}

describe("the board's database in the Workers runtime", () => {
	it("takes back only the block that threw, at any depth, and all of it when the outer one throws", async () => {
		assert.deepStrictEqual(await asked(), {
			inner: ["before", "after"],
			outer: [],
			refusedByTheDatabase: [],
			next: ["next"],
			// what the workspace settles after: a statement that wrote a row, however it was asked
			writes: { read: 0, insert: 1, returning: 1, none: 0 },
		})
	})
})
