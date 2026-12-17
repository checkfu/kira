import { methodEffectOf } from "@kira/board/AutomationTools"
import { assert, describe, it } from "vitest"
import { operationsOfDocument } from "../src/Checkfu.ts"

// The actions an API app holds to call, read from the `openapi_toolset` its catalogue entry
// answers with: the document's paths as the operations a step names, each in the shape the
// agent service's openapi target takes — the method lowercase, the name, path, parameters and
// input schema its own, the effect as the method says it.

/** An entry's answer, as GET /v1/catalog_entries/mail/openapi_document gives it. */
const toolset = {
	type: "openapi_toolset",
	name: "mail",
	document: {
		openapi: "3.1.0",
		info: { title: "Mail", version: "1" },
		paths: {
			"/messages": {
				get: {
					operationId: "search_messages",
					summary: "Search messages.",
					parameters: [{ name: "query", in: "query", required: true, schema: { type: "string" } }],
				},
				post: {
					summary: "Send a message.",
					requestBody: {
						required: true,
						content: {
							"application/json": {
								schema: {
									type: "object",
									properties: { to: { type: "string" }, text: { type: "string" } },
									required: ["to", "text"],
								},
							},
						},
					},
				},
			},
			"/messages/{id}": {
				delete: {
					summary: "Take a message back.",
					parameters: [
						{ name: "id", in: "path", required: true, schema: { type: "string" } },
						{
							name: "even",
							in: "query",
							schema: { type: "boolean" },
							style: "form",
							explode: false,
						},
					],
				},
			},
			messages: { get: { summary: "Not a path." } },
			"/search?fast=true": { get: { summary: "Not a path." } },
		},
	},
}

describe("the actions of an API app, read from its document", () => {
	it("reads the document's paths as operations, the method lowercase and the effect as the method says it", () => {
		const actions = operationsOfDocument(toolset.document)
		assert.deepStrictEqual(
			actions.map((action) => [action.name, action.method, action.path, action.effect]),
			[
				["search_messages", "get", "/messages", "read"],
				["post_messages", "post", "/messages", "write"],
				["delete_messages_id", "delete", "/messages/{id}", "destructive"],
			],
		)
	})

	it("builds the input schema from the parameters and the body, as a step's fields are drawn from it", () => {
		const actions = operationsOfDocument(toolset.document)
		assert.deepStrictEqual(actions[0]?.input_schema, {
			type: "object",
			properties: { query: { type: "string" } },
			required: ["query"],
		})
		assert.deepStrictEqual(actions[1]?.input_schema, {
			type: "object",
			properties: { to: { type: "string" }, text: { type: "string" } },
			required: ["to", "text"],
		})
		const back = actions[2]
		assert.deepStrictEqual(
			back?.parameters.map((parameter) => [
				parameter.name,
				parameter.in,
				parameter.style,
				parameter.explode,
			]),
			[
				["id", "path", "simple", false],
				["even", "query", "form", false],
			],
		)
		assert.deepStrictEqual(
			back?.parameters.find((parameter) => parameter.name === "id")?.required,
			true,
		)
		// what the path takes is what a step fills in, so the input schema holds it
		assert.deepStrictEqual(back?.input_schema, {
			type: "object",
			properties: { id: { type: "string" }, even: { type: "boolean" } },
			required: ["id"],
		})
	})

	it("names an operation by its method and path when it has no id, and never says one name twice", () => {
		const actions = operationsOfDocument({
			paths: {
				"/a/b": { get: { summary: "One." } },
				"/a-b": { get: { summary: "Two." } },
			},
		})
		assert.deepStrictEqual(
			actions.map((action) => action.name),
			["get_a_b", "get_a_b_2"],
		)
		for (const action of actions) {
			assert.isTrue(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u.test(action.name))
		}
	})

	it("keeps only the operations an include names, and takes the query parameters it omits out", () => {
		const actions = operationsOfDocument(toolset.document, {
			operations: ["search_messages", "post_messages"],
			omit_query_parameters: ["query"],
		})
		assert.deepStrictEqual(
			actions.map((action) => action.name),
			["search_messages", "post_messages"],
		)
		// the omitted query parameter asks nothing of a step: no field, nothing needed
		assert.deepStrictEqual(actions[0]?.input_schema, { type: "object", properties: {} })
	})

	it("says what a call does, by the method, as the target applies itself", () => {
		assert.strictEqual(methodEffectOf("GET"), "read")
		assert.strictEqual(methodEffectOf("head"), "read")
		assert.strictEqual(methodEffectOf("post"), "write")
		assert.strictEqual(methodEffectOf("PUT"), "write")
		assert.strictEqual(methodEffectOf("delete"), "destructive")
	})

	it("says none for a document with no paths, or none an operation can sit under", () => {
		assert.deepStrictEqual(operationsOfDocument({}), [])
		assert.deepStrictEqual(operationsOfDocument({ paths: {} }), [])
		assert.deepStrictEqual(operationsOfDocument("no"), [])
	})
})
