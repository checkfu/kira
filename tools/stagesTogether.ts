import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { request } from "node:http"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"
import { setTimeout as wait } from "node:timers/promises"
import { promisify } from "node:util"
import { Schema } from "effect"
import { PEOPLE } from "../apps/app/scenes/people.ts"
import { ROOT } from "./Stage.ts"

// `node --test tools/stagesTogether.ts`: `bun run stage` as an agent uses it, two at once in one
// checkout. It starts two whole stages, so it is run beside the walks (paths.yml) and not in `check`.

const Said = Schema.fromJsonString(
	Schema.Struct({
		name: Schema.String,
		app: Schema.String,
		door: Schema.String,
		standin: Schema.String,
		people: Schema.Record(
			Schema.String,
			Schema.Struct({ email: Schema.String, app: Schema.String }),
		),
		log: Schema.String,
	}),
)
type Said = typeof Said.Type
const saidOf = Schema.decodeUnknownSync(Said)
const holderOf = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Struct({ holder: Schema.Struct({ pid: Schema.Number }) })),
)

const run = promisify(execFile)
const stages = async (...args: ReadonlyArray<string>) =>
	(await run(process.execPath, [`${ROOT}tools/stages.ts`, ...args], { cwd: ROOT })).stdout
const started = async (scene: string): Promise<Said> => saidOf(await stages(scene))

/** What the API answers at an address. Asked of this machine by number: not all of it knows `x.localhost`. */
const asked = (origin: string, tag: string, payload: unknown = null) => {
	const { promise, resolve, reject } = Promise.withResolvers<string>()
	const { port, host } = new URL(origin)
	request(
		{
			host: "127.0.0.1",
			port,
			path: "/api/rpc",
			method: "POST",
			headers: { host, origin, "content-type": "application/ndjson" },
		},
		(answer) => {
			answer.setEncoding("utf8")
			let body = ""
			answer.on("data", (part: string) => {
				body += part
			})
			answer.on("end", () => {
				resolve(body)
			})
		},
	)
		.on("error", reject)
		.end(`${JSON.stringify({ _tag: "Request", id: "1", tag, payload, headers: [] })}\n`)
	return promise
}

const namesEveryone = async (stage: Said) => {
	for (const [who, { email }] of Object.entries(PEOPLE)) {
		const at = stage.people[who]
		assert.ok(at, `${stage.name} has no address for ${who}`)
		assert.match(await asked(at.app, "Me"), new RegExp(`"email":"${email}"`, "u"))
	}
}

const isDown = async (stage: Said) => {
	for (const origin of [stage.app, stage.door, stage.standin, stage.people["owner"]?.app ?? ""]) {
		await assert.rejects(asked(origin, "Me"), { code: "ECONNREFUSED" }, `${origin} still answers`)
	}
	const store = stage.name.replaceAll("_", "-")
	assert.deepEqual(
		readdirSync(`${ROOT}.alchemy/local`).filter((each) => each.includes(store)),
		[],
	)
}

const failures = (stage: Said) =>
	readFileSync(stage.log, "utf8")
		.split("\n")
		.filter((line) => line.startsWith("FAILED "))

/** Takes the messages from under a running stage: a real failure of the server's own. */
const breakMessages = (stage: Said) => {
	const local = `${ROOT}.alchemy/local`
	const folder = readdirSync(local).find(
		(each) => each.includes(stage.name.replaceAll("_", "-")) && each.endsWith("-Workspace"),
	)
	const file = readdirSync(`${local}/${folder}`).find((each) =>
		/^[0-9a-f]{64}\.sqlite$/u.test(each),
	)
	const database = new DatabaseSync(`${local}/${folder}/${file}`)
	database.exec("ALTER TABLE messages RENAME TO messages_gone")
	database.close()
}

await test("two stages of one checkout are up together, and each ends alone", async () => {
	const up = await Promise.allSettled([started("chat"), started("issues")])
	const names = up.flatMap((each) => (each.status === "fulfilled" ? [each.value.name] : []))
	try {
		const [one, two] = up.map((each) => {
			if (each.status === "rejected") {
				throw each.reason
			}
			return each.value
		})
		assert.ok(one && two)
		await namesEveryone(one)
		await namesEveryone(two)

		assert.deepEqual(failures(one), [])
		breakMessages(one)
		assert.match(
			await asked(one.people["member"]?.app ?? "", "MessageGet", { id: "message_none" }),
			/"tag":"Unavailable"/u,
		)
		for (let tries = 0; tries < 50 && failures(one).length === 0; tries += 1) {
			await wait(100)
		}
		assert.match(failures(one).join("\n"), /no such table: messages/u)
		assert.deepEqual(failures(two), [])

		await stages("stop", one.name)
		names.splice(names.indexOf(one.name), 1)
		await isDown(one)
		await namesEveryone(two)

		// what a stage started is ended even when the process that held it is gone
		const { holder } = holderOf(
			readFileSync(`${ROOT}.alchemy/stages/${two.name}/stage.json`, "utf8"),
		)
		process.kill(holder.pid, "SIGKILL")
		await stages("stop", two.name)
		names.splice(names.indexOf(two.name), 1)
		await isDown(two)
	} finally {
		for (const name of names) {
			await stages("stop", name)
		}
	}
})
