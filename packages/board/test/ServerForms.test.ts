import type * as Schema from "effect/Schema"
import { assert, describe, it } from "vitest"
import type { ServerForm } from "../src/ServerForms.ts"
import { nothingSent, replyTo, saidOfReply, serverFormOf } from "../src/ServerForms.ts"

// A form a connected server asks its person to fill in: drawn only when all of it can be, refused
// when it asks for a secret, and answered in the protocol's own three ways.

const asking = (
	properties: Readonly<Record<string, Schema.JsonObject>>,
	required: ReadonlyArray<string> = [],
	message = "Which seat?",
) => ({
	method: "elicitation/create",
	params: { mode: "form", message, requestedSchema: { type: "object", properties, required } },
})
const formFrom = (requests: unknown): ServerForm => {
	const form = serverFormOf("book", { input_requests: requests })
	if (form === undefined) {
		throw new Error("no form was read")
	}
	return form
}
const SEAT = asking(
	{
		seat: { type: "string", title: "Seat", maxLength: 3 },
		bags: { type: "integer", minimum: 0, maximum: 4, default: 1 },
		window: { type: "boolean", title: "By the window" },
		meal: { type: "string", enum: ["std", "veg"], enumNames: ["Standard", "Vegetarian"] },
	},
	["seat", "bags"],
)

describe("a form a connected server asks to have filled in", () => {
	it("is read as flat fields, each with its words, its bounds and what it starts with", () => {
		const form = formFrom({ a: SEAT })
		assert.isUndefined(form.refused)
		assert.deepStrictEqual(form.parts, [
			{
				key: "a",
				message: "Which seat?",
				fields: [
					{ id: "0-0", name: "seat", label: "Seat", required: true, kind: "text", most: 3 },
					{
						id: "0-1",
						name: "bags",
						label: "bags",
						required: true,
						kind: "whole",
						least: 0,
						most: 4,
						given: "1",
					},
					{
						id: "0-2",
						name: "window",
						label: "By the window",
						required: false,
						kind: "yes_no",
						choices: [
							{ value: "true", label: "Yes" },
							{ value: "false", label: "No" },
						],
					},
					{
						id: "0-3",
						name: "meal",
						label: "meal",
						required: false,
						kind: "choice",
						choices: [
							{ value: "std", label: "Standard" },
							{ value: "veg", label: "Vegetarian" },
						],
					},
				],
			},
		])
	})

	it("is answered with values of the kinds asked for, leaving out what was left empty", () => {
		const reply = replyTo(formFrom({ a: SEAT }), {
			action: "accept",
			values: { "0-0": "12A", "0-1": "2", "0-2": "false", "0-3": "", other: "x" },
		})
		assert.deepStrictEqual(reply, {
			_tag: "Reply",
			text: JSON.stringify({
				action: "accept",
				content: { seat: "12A", bags: 2, window: false },
			}),
		})
	})

	it("is answered by the server's own keys when it asks several things at once", () => {
		const form = formFrom({
			a: asking({ x: { type: "string" } }),
			b: asking({ y: { type: "number" } }),
		})
		assert.deepStrictEqual(
			replyTo(form, { action: "accept", values: { "0-0": "one", "1-0": "2.5" } }),
			{
				_tag: "Reply",
				text: JSON.stringify({
					a: { action: "accept", content: { x: "one" } },
					b: { action: "accept", content: { y: 2.5 } },
				}),
			},
		)
		assert.strictEqual(
			nothingSent(form, "cancel"),
			JSON.stringify({ a: { action: "cancel" }, b: { action: "cancel" } }),
		)
	})

	it("takes no value that does not fit its field, and says which", () => {
		const wrong = (values: Readonly<Record<string, string>>) => {
			const reply = replyTo(formFrom({ a: SEAT }), { action: "accept", values })
			return reply._tag === "Wrong" ? reply.why : "taken"
		}
		assert.include(wrong({ "0-1": "1" }), "“Seat” needs an answer")
		assert.include(wrong({ "0-0": "12AB", "0-1": "1" }), "“Seat” takes a text")
		assert.include(wrong({ "0-0": "12A", "0-1": "1.5" }), "a whole number from 0 to 4")
		assert.include(wrong({ "0-0": "12A", "0-1": "5" }), "a whole number from 0 to 4")
		assert.include(wrong({ "0-0": "12A", "0-1": "1", "0-2": "maybe" }), "a yes or a no")
		assert.include(wrong({ "0-0": "12A", "0-1": "1", "0-3": "beef" }), "one of its choices")
	})

	it("is refused whole when it asks for a password or a key, whatever it calls it", () => {
		const secrets: ReadonlyArray<readonly [string, Schema.JsonObject]> = [
			["password", { type: "string" }],
			["apiKey", { type: "string" }],
			["value", { type: "string", title: "Access token" }],
			["value", { type: "string", description: "Paste your API key here" }],
			["value", { type: "string", format: "password" }],
			["value", { type: "string", writeOnly: true }],
			["value", { type: "string", title: "Pass\u200Bword" }],
			["pin", { type: "integer" }],
			["one_time_code", { type: "string" }],
			["Key", { type: "string" }],
		]
		for (const [name, property] of secrets) {
			const form = formFrom({ a: asking({ seat: { type: "string" }, [name]: property }) })
			assert.include(form.refused ?? "", "a password or a key", name)
			assert.deepStrictEqual(form.parts[0]?.fields, [], name)
			assert.strictEqual(
				replyTo(form, { action: "accept", values: { "0-0": "x", "0-1": "y" } })._tag,
				"Wrong",
				name,
			)
		}
		const inMessage = formFrom({ a: asking({ v: { type: "string" } }, [], "Enter your password") })
		assert.include(inMessage.refused ?? "", "a password or a key")
		// words that only look like one
		for (const name of ["passenger", "keyboard", "spin", "tokens", "zip_code"]) {
			assert.isUndefined(formFrom({ a: asking({ [name]: { type: "string" } }) }).refused, name)
		}
	})

	it("can only be declined when it can't be drawn whole", () => {
		const many = Object.fromEntries(
			Array.from({ length: 21 }, (_, at) => [`f${at}`, { type: "string" }] as const),
		)
		const unread: ReadonlyArray<unknown> = [
			{},
			{
				a: {
					method: "elicitation/create",
					params: { mode: "url", message: "Go", url: "https://x" },
				},
			},
			{ a: { method: "sampling/createMessage", params: {} } },
			{ a: asking({ list: { type: "array", items: { type: "string" } } }) },
			{ a: asking({ inner: { type: "object", properties: {} } }) },
			{ a: asking({ seat: { type: "string" } }, ["row"]) },
			{ a: asking(many) },
		]
		for (const requests of unread) {
			const form = formFrom(requests)
			assert.deepStrictEqual(form.parts, [])
			assert.isDefined(form.refused)
			assert.strictEqual(replyTo(form, { action: "accept", values: {} })._tag, "Wrong")
			assert.strictEqual(nothingSent(form, "decline"), '{"action":"decline"}')
		}
	})

	it("is no form where a call asks for no input", () => {
		assert.isUndefined(serverFormOf("book", { question: "Which?" }))
		assert.isUndefined(serverFormOf("book", null))
	})
})

describe("how a form was answered, as a conversation says it", () => {
	it("never holds what was filled in, and leaves any other answer as it is", () => {
		assert.strictEqual(
			saidOfReply('{"action":"accept","content":{"seat":"12A"}}'),
			"Sent to the server.",
		)
		assert.strictEqual(
			saidOfReply('{"a":{"action":"accept","content":{"seat":"12A"}},"b":{"action":"accept"}}'),
			"Sent to the server.",
		)
		assert.strictEqual(saidOfReply('{"action":"decline"}'), "Declined.")
		assert.strictEqual(saidOfReply('{"action":"cancel"}'), "Closed without an answer.")
		for (const other of ["Large, by Friday", "", "{}", '{"seat":"12A"}', "[]"]) {
			assert.isUndefined(saidOfReply(other), other)
		}
	})
})
