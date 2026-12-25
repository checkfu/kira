import * as Schema from "effect/Schema"
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { assert, describe, it } from "vitest"
import { doorSaying, root, run } from "./program.ts"
import type { Asked } from "./program.ts"

// Bots in kira from a script: the key is never typed after a command, what a script reads is alone on
// standard output, and a message whose answer was lost is sent again as the same one.

const KEY = `ksk_${"0a".repeat(32)}`
const URL_OF = "https://kira.example/bots/chats/chat_1"
const says = (body: unknown, status = 200) => ({ status, body: JSON.stringify(body) })
const reading = (state: string, texts: ReadonlyArray<string>, position: string) =>
	says({
		id: "chat_1",
		title: "Is main green?",
		bot: "Max",
		state,
		said: texts.map((text) => ({ text, at: null })),
		position,
		url: URL_OF,
	})
const readSaid = Schema.decodeUnknownSync(
	Schema.fromJsonString(
		Schema.Struct({ said: Schema.Array(Schema.Struct({ text: Schema.String })) }),
	),
)
const withKey = (door: string) => ({ KIRA_DOOR: door, KIRA_KEY: KEY })

describe("bots from a script", () => {
	it("keeps a key it read from its input, once the door took it, for this account alone", async () => {
		const { asked, door } = await doorSaying(({ headers }) =>
			headers.authorization === `Bearer ${KEY}`
				? says({ bots: [{ id: "agent_1", name: "Max", purpose: "" }] })
				: says({ error: "That key opens nothing here." }, 401),
		)
		const refused = await run(["key", door], [`ksk_${"0b".repeat(32)}`])
		assert.strictEqual(refused.code, 1)
		assert.include(refused.errors + refused.out.join(""), "That key opens nothing here.")
		assert.strictEqual((await run(["key", door], [KEY])).code, 0)
		const path = join(root, "key.json")
		assert.deepStrictEqual(JSON.parse(readFileSync(path, "utf8")), { door, key: KEY })
		assert.strictEqual(statSync(path).mode & 0o777, 0o600)
		const { out } = await run(["bot", "list", "--json"])
		assert.deepStrictEqual(out, ['[{"id":"agent_1","name":"Max","purpose":""}]'])
		assert.strictEqual(asked.at(-1)?.path, "/api/bots")
	})

	it("sends a message again as the same one when its answer was lost", async () => {
		let tries = 0
		const { asked, door } = await doorSaying(() => {
			tries += 1
			return tries === 1 ? { status: 502, body: "" } : says({ chat: "chat_1", url: URL_OF })
		})
		const { code, out } = await run(["bot", "say", "Max Two", "Is main green?"], [], withKey(door))
		assert.deepStrictEqual([code, out], [0, ["chat_1"]])
		assert.deepStrictEqual(
			asked.map(({ path }) => path),
			["/api/bots/Max%20Two/messages", "/api/bots/Max%20Two/messages"],
		)
		const keys = asked.map(({ headers }) => headers["idempotency-key"])
		assert.isString(keys[0])
		assert.strictEqual(keys[0], keys[1])
		await run(["bot", "say", "chat_1", "And now?", "--once", "mine"], [], withKey(door))
		assert.strictEqual(asked.at(-1)?.path, "/api/bots/chats/chat_1/messages")
		assert.strictEqual(asked.at(-1)?.headers["idempotency-key"], "mine")
	})

	it("waits until the bot is done, and prints its answer without what moves a terminal", async () => {
		const answers = (one: Asked) =>
			one.path.includes("after=3")
				? reading("ready", ["It is \u001B[2Jgreen."], "7")
				: reading("working", ["Looking."], "3")
		const { asked, door } = await doorSaying(answers)
		const plain = await run(["bot", "wait", "chat_1"], [], withKey(door))
		assert.deepStrictEqual([plain.code, plain.out], [0, ["It is [2Jgreen."]])
		assert.deepStrictEqual(
			asked.map(({ path }) => path),
			["/api/bots/chats/chat_1?wait=50", "/api/bots/chats/chat_1?wait=50&after=3"],
		)
		const { out } = await run(["bot", "wait", "chat_1", "--json"], [], withKey(door))
		assert.deepStrictEqual(
			readSaid(out.join("")).said.map(({ text }) => text),
			["Looking.", "It is \u001B[2Jgreen."],
		)
	})

	it("fails when the bot stopped for its person, and with no key or a door that isn't safe", async () => {
		const { asked, door } = await doorSaying(() => reading("waiting", [], "0"))
		assert.strictEqual((await run(["bot", "wait", "chat_1"], [], withKey(door))).code, 1)
		const before = asked.length
		assert.strictEqual((await run(["bot", "list"])).code, 1)
		assert.strictEqual((await run(["bot", "list"], [], { KIRA_KEY: KEY })).code, 1)
		assert.strictEqual((await run(["bot", "list"], [], withKey("http://kira.example"))).code, 1)
		assert.lengthOf(asked, before)
	})
})
