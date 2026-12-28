import * as Schema from "effect/Schema"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { assert, describe, it } from "vitest"
import { doorSaying, root, run } from "./program.ts"
import type { Asked } from "./program.ts"

// Coding sessions from a script: each command is one of the door's own tools, called on the key.

const KEY = `ksk_${"0a".repeat(32)}`
const URL_OF = "https://kira.example/code/code_1"
const says = (body: unknown, status = 200) => ({ status, body: JSON.stringify(body) })
const did = (structuredContent: unknown) =>
	says({ jsonrpc: "2.0", id: 1, result: { isError: false, structuredContent } })
const refused = (name: string, reason: string) =>
	says({
		jsonrpc: "2.0",
		id: 1,
		result: {
			isError: true,
			content: [{ type: "text", text: JSON.stringify({ refused: name, reason }) }],
		},
	})
const stands = (more: Readonly<Record<string, Schema.Json>>) =>
	did({
		code: {
			id: "code_1",
			title: "Tidy up",
			state: "working",
			machine: "Studio",
			archived: false,
			url: URL_OF,
			...more,
		},
	})
const withKey = (door: string) => ({ KIRA_DOOR: door, KIRA_KEY: KEY })
const readSent = Schema.decodeUnknownSync(
	Schema.fromJsonString(
		Schema.Struct({
			params: Schema.Struct({
				name: Schema.String,
				arguments: Schema.Struct({
					command: Schema.optionalKey(Schema.String),
					key: Schema.optionalKey(Schema.String),
					input: Schema.optionalKey(Schema.JsonObject),
				}),
			}),
		}),
	),
)
const sentIn = ({ body }: Asked) => readSent(body).params

/** A folder kept for a project, on a machine kira knows. */
const mapped = (door: string) => {
	const folder = join(root, "web")
	mkdirSync(join(folder, "src"), { recursive: true })
	writeFileSync(join(root, "folders.json"), JSON.stringify({ p1: { title: "Web", path: folder } }))
	writeFileSync(join(root, "here.json"), JSON.stringify({ door, machine: "machine_1" }))
	return folder
}

describe("coding sessions from a script", () => {
	it("starts one in the project whose folder this is, on this machine, once however often it is sent", async () => {
		let tries = 0
		const { asked, door } = await doorSaying(() => {
			tries += 1
			return tries === 1 ? says({}, 502) : did({ done: "Started it.", code: "code_1" })
		})
		const words = ["session", "start", "Tidy up", "--tool", "claude"]
		const started = await run([...words, "--dir", join(mapped(door), "src")], [], withKey(door))
		assert.deepStrictEqual([started.code, started.out], [0, ["code_1"]])
		const [first, second] = asked.map(sentIn)
		assert.deepStrictEqual(first, second)
		assert.strictEqual(asked[0]?.path, "/bot/mcp")
		assert.strictEqual(asked[0]?.headers.authorization, `Bearer ${KEY}`)
		assert.strictEqual(first?.name, "act")
		assert.isString(first?.arguments.key)
		assert.deepStrictEqual(first?.arguments.input, {
			prompt: "Tidy up",
			harness: "acp",
			agent: "claude",
			machine: "machine_1",
			project: "p1",
		})
	})

	it("asks where it runs in a folder no project keeps, and starts nothing", async () => {
		const { asked, door } = await doorSaying(() => did({ done: "" }))
		const { code, errors, out } = await run(
			["session", "start", "Tidy up", "--dir", root],
			[],
			withKey(door),
		)
		assert.strictEqual(code, 1)
		assert.include(errors + out.join(""), "--host")
		assert.lengthOf(asked, 0)
	})

	it("fails, saying where to answer, when it waits for a yes", async () => {
		const { asked, door } = await doorSaying(() =>
			refused(
				"NeedsApproval",
				"This waits for Ada's yes in kira (approval a1, /inbox). Tell them.",
			),
		)
		const words = ["session", "say", "code_1", "Now the docs", "--json"]
		const { code, errors, out } = await run(words, [], withKey(door))
		assert.strictEqual(code, 1)
		assert.lengthOf(asked, 1)
		assert.include(out[0] ?? "", '{"waits":"This waits for Ada')
		assert.include(errors + out.join(""), "/inbox")
		assert.notInclude(errors + out.join(""), "Tell them")
	})

	it("stops one, with a key of its own", async () => {
		const { asked, door } = await doorSaying(() =>
			did({ done: "Stopped the agent.", code: "code_1" }),
		)
		const { code, out } = await run(["session", "stop", "code_1"], [], withKey(door))
		assert.deepStrictEqual([code, out], [0, ["code_1"]])
		const sent = asked.map(sentIn)[0]
		assert.strictEqual(sent?.arguments.command, "CodeStop")
		assert.deepStrictEqual(sent?.arguments.input, { code: "code_1" })
		assert.isString(sent?.arguments.key)
	})

	it("follows one until its agent rests, though it rested before it read what was said", async () => {
		const looks = [
			stands({ state: "idle", said: "Earlier.", unread: "waits" }),
			stands({ said: "Earlier." }),
			stands({ said: "Looking" }),
			stands({ state: "idle", said: "Looking. Done." }),
		]
		let look = -1
		const { door } = await doorSaying(() => {
			look += 1
			return looks[Math.min(look, looks.length - 1)] ?? stands({})
		})
		const { code, out } = await run(["session", "show", "code_1", "--follow"], [], withKey(door))
		assert.deepStrictEqual([code, out], [0, ["Earlier.", "Looking", ". Done."]])
	}, 30_000)

	it("stops following when its person must answer or send a message, or it ended silently", async () => {
		for (const [how, words] of [
			[{ state: "waiting" }, "waits for you to answer"],
			[{ state: "waiting", unread: "waits" }, "waits for you to answer"],
			[{ state: "waiting", unread: "held" }, "waits for you to send"],
			[{ state: "ended" }, "ended before"],
			[{ state: "ended", machine: null, said: null }, "ended before"],
		] as const) {
			const looks = [stands(how)]
			const { asked, door } = await doorSaying(() => looks.shift() ?? stands({ state: "ended" }))
			const { code, errors, out } = await run(
				["session", "show", "code_1", "--follow"],
				[],
				withKey(door),
			)
			assert.strictEqual(code, 1)
			assert.lengthOf(asked, 1)
			assert.include(errors + out.join(""), words)
			assert.include(errors + out.join(""), URL_OF)
		}
	})

	it("lists them as JSON, whole", async () => {
		const row = { id: "code_1", title: "Tidy up", state: null, tool: "claude", url: URL_OF }
		const { door } = await doorSaying(() => did({ codes: { sessions: [row], more: false } }))
		const { out } = await run(["session", "list", "--json"], [], withKey(door))
		assert.deepStrictEqual(JSON.parse(out.join("")), [row])
	})
})
