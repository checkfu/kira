import { assert, describe, it } from "@effect/vitest"
import { correctedOf, editableIn } from "../src/AskEdits.ts"
import type { HostAsk } from "../src/Checkfu.ts"

const ask = (given: NonNullable<HostAsk["given"]>): HostAsk => ({
	id: "evt_1",
	tool: "send_email",
	input: JSON.stringify(given),
	server: "app_0123456789ab",
	given,
})

describe("the words of a held call its person may correct", () => {
	it("are its text, with what else it would send said beside them", () => {
		assert.deepStrictEqual(
			editableIn(ask({ to: "ben@example.com", body: "", cc: ["ada@example.com"], urgent: true })),
			{
				fields: [
					{ name: "to", value: "ben@example.com" },
					{ name: "body", value: "" },
				],
				rest: JSON.stringify({ cc: ["ada@example.com"], urgent: true }, null, 2),
			},
		)
		assert.strictEqual(editableIn(ask({ body: "Hi" }))?.rest, "")
		assert.isUndefined(editableIn(ask({ count: 2 })))
	})

	it("are none for a command or a secret, or where no input was handed over to change", () => {
		for (const given of [
			{ command: "ls", note: "Look" },
			{ sql: "select 1" },
			{ apiKey: "abc", body: "Hi" },
			{ access_token: "abc", body: "Hi" },
			{ password: "abc" },
			{ body: "the key is [hidden]" },
		]) {
			assert.isUndefined(editableIn(ask(given)), JSON.stringify(given))
		}
		// a word that only holds one of those is not one
		assert.isDefined(editableIn(ask({ author: "Ada", shipping: "Fast" })))
		const { given: _, ...held } = ask({ body: "Hi" })
		assert.isUndefined(editableIn(held))
	})

	it("leaves out words with a character nobody sees, which a field would hide", () => {
		const read = editableIn(ask({ subject: "Hi", body: "Pay\u200B Ben" }))
		assert.deepStrictEqual(read?.fields, [{ name: "subject", value: "Hi" }])
		assert.include(read?.rest ?? "", "body")
	})

	it("go into the whole call as the agent service holds it, and nothing else does", () => {
		const held = ask({ to: "ben@example.com", body: "Hi", cc: ["ada@example.com"] })
		assert.deepStrictEqual(correctedOf(held, { body: "Hello" }), {
			to: "ben@example.com",
			body: "Hello",
			cc: ["ada@example.com"],
		})
		assert.isUndefined(correctedOf(held, { cc: "eve@example.com" }))
		assert.isUndefined(correctedOf(held, { bcc: "eve@example.com" }))
		assert.isUndefined(correctedOf(ask({ command: "ls", note: "a" }), { note: "b" }))
	})
})
