import { assert, describe, it } from "vitest"
import {
	toolFieldsOf,
	toolInputText,
	unfilledOf,
	withToolInput,
} from "../src/AutomationToolForms.ts"

// An action's input schema, as a form: each field typed by what the schema says, nested ones by the
// path they sit at, the input kept as JSON text, and what is typed the same as what is written.

const SCHEMA = {
	type: "object",
	properties: {
		query: { type: "string", description: "What to look for" },
		limit: { type: "integer", description: "How many" },
		urgent: { type: "boolean" },
		label: { type: "string", enum: ["red", "green"] },
		summary: { type: "string", maxLength: 400 },
		tags: { type: "array" },
		address: {
			type: "object",
			properties: { city: { type: "string" }, zip: { type: "string" } },
			required: ["zip"],
		},
		extra: { type: "string", format: "date" },
	},
	required: ["query", "address"],
} as const

describe("an action's input schema, as a form", () => {
	it("types each field by what the schema says it is", () => {
		const fields = toolFieldsOf(SCHEMA)
		const kindOf = (path: string) => fields.find((field) => field.path === path)?.kind._tag
		assert.strictEqual(kindOf("query"), "Text")
		assert.strictEqual(kindOf("limit"), "Number")
		assert.strictEqual(kindOf("urgent"), "Yes")
		assert.strictEqual(kindOf("label"), "Choice")
		assert.strictEqual(kindOf("summary"), "Long")
		assert.strictEqual(kindOf("tags"), "List")
		assert.strictEqual(kindOf("extra"), "Long")
		assert.strictEqual(kindOf("address.city"), "Text")
	})

	it("marks what the schema says it needs, through nested objects", () => {
		const fields = toolFieldsOf(SCHEMA)
		assert.isTrue(fields.find((field) => field.path === "query")?.required)
		assert.isTrue(fields.find((field) => field.path === "address.zip")?.required)
		assert.isFalse(fields.find((field) => field.path === "limit")?.required)
		assert.isFalse(fields.find((field) => field.path === "address.city")?.required)
	})

	it("says none for a schema that isn't one", () => {
		assert.deepStrictEqual(toolFieldsOf("no"), [])
		assert.deepStrictEqual(toolFieldsOf({ type: "string" }), [])
		assert.deepStrictEqual(toolFieldsOf(null), [])
	})

	it("keeps what is typed in the input as JSON text", () => {
		const fields = toolFieldsOf(SCHEMA)
		const query = fields.find((field) => field.path === "query")
		const limit = fields.find((field) => field.path === "limit")
		const urgent = fields.find((field) => field.path === "urgent")
		const zip = fields.find((field) => field.path === "address.zip")
		assert.isDefined(query)
		assert.isDefined(limit)
		assert.isDefined(urgent)
		assert.isDefined(zip)
		let input = withToolInput("{}", query ?? ({} as never), "invoice")
		input = withToolInput(input ?? "", limit ?? ({} as never), "25")
		input = withToolInput(input ?? "", urgent ?? ({} as never), "yes")
		input = withToolInput(input ?? "", zip ?? ({} as never), "94107")
		const held = JSON.parse(input ?? "{}")
		assert.strictEqual(held.query, "invoice")
		assert.strictEqual(held.limit, 25)
		assert.strictEqual(held.urgent, true)
		assert.strictEqual(held.address.zip, "94107")
		assert.strictEqual(held.address.city, undefined)
	})

	it("reads back what it holds, as the control shows it", () => {
		const fields = toolFieldsOf(SCHEMA)
		const query = fields.find((field) => field.path === "query") ?? ({} as never)
		const urgent = fields.find((field) => field.path === "urgent") ?? ({} as never)
		const zip = fields.find((field) => field.path === "address.zip") ?? ({} as never)
		const input = withToolInput(withToolInput("{}", query, "paid"), urgent, "no")
		assert.strictEqual(toolInputText(input ?? "", query), "paid")
		assert.strictEqual(toolInputText(input ?? "", urgent), "no")
		assert.strictEqual(toolInputText(input ?? "", zip), "")
		assert.strictEqual(toolInputText("not json", query), undefined)
	})

	it("takes a field out when nothing is typed, and keeps the rest", () => {
		const fields = toolFieldsOf(SCHEMA)
		const query = fields.find((field) => field.path === "query") ?? ({} as never)
		const limit = fields.find((field) => field.path === "limit") ?? ({} as never)
		const input = withToolInput(withToolInput("{}", query, "paid"), limit, "5")
		const emptied = withToolInput(input ?? "", query, "")
		const held = JSON.parse(emptied ?? "{}")
		assert.strictEqual(held.query, undefined)
		assert.strictEqual(held.limit, 5)
	})

	it("keeps what fills in at run time as written", () => {
		const fields = toolFieldsOf(SCHEMA)
		const limit = fields.find((field) => field.path === "limit") ?? ({} as never)
		const input = withToolInput("{}", limit, "{{trigger.count}}")
		assert.strictEqual(JSON.parse(input ?? "{}").limit, "{{trigger.count}}")
	})

	it("names what a person still has to fill in", () => {
		const fields = toolFieldsOf(SCHEMA)
		const query = fields.find((field) => field.path === "query") ?? ({} as never)
		const zip = fields.find((field) => field.path === "address.zip") ?? ({} as never)
		assert.deepStrictEqual(unfilledOf("{}", fields), ["query", "address.zip"])
		const input = withToolInput(withToolInput("{}", query, "paid"), zip, "94107")
		assert.deepStrictEqual(unfilledOf(input ?? "", fields), [])
	})
})
