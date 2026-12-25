import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { graphOf } from "../src/AutomationGraph.ts"
import { writtenOf } from "../src/AutomationTrace.ts"
import { Definition } from "../src/Automations.ts"
import { credentialWritten, SECRET_SHOWN, writtenOut } from "../src/WebHeaders.ts"

const saved = (headers: unknown, method = "POST") =>
	Schema.decodeUnknownSync(Definition)({
		trigger: { kind: "manual" },
		start: "post",
		steps: {
			post: {
				kind: "web",
				method,
				url: "https://api.example.com/x",
				headers,
				body: "{}",
				next: null,
			},
		},
		bot: "bot_1",
		budget: 100,
	})
const nodeOf = (definition: Definition) => {
	const made = graphOf(definition, () => false)
	return "graph" in made ? made.graph.nodes["post"] : undefined
}

const at = (url: string) => credentialWritten({ post: { kind: "web", url } })

describe("a web request's headers", () => {
	it("are sent with it, beside kira's own key, which one it names itself takes the place of", () => {
		assert.deepStrictEqual(nodeOf(saved({ "Content-Type": "application/json" }))?.["headers"], {
			"Content-Type": "application/json",
			"Idempotency-Key": "kira-{{trigger.body.run}}-post",
		})
		assert.deepStrictEqual(
			nodeOf(saved({ "idempotency-key": "{{trigger.body.id}}" }))?.["headers"],
			{
				"idempotency-key": "{{trigger.body.id}}",
			},
		)
		assert.isUndefined(nodeOf(saved(undefined, "GET"))?.["headers"])
	})

	it("go with each request of a loop", () => {
		const definition: Definition = {
			...saved({ Accept: "text/plain" }),
			start: "each",
			steps: {
				...saved({ Accept: "text/plain" }).steps,
				each: { kind: "loop", items: "{{trigger.body.list}}", max: 5, each: "post", next: null },
			},
		}
		const made = graphOf(definition, () => false)
		const each = "graph" in made ? made.graph.nodes["each"] : undefined
		assert.deepStrictEqual(each?.["do"], {
			type: "http",
			method: "POST",
			url: "https://api.example.com/x",
			headers: {
				Accept: "text/plain",
				"Idempotency-Key": "kira-{{trigger.body.run}}-post-{{trigger.index}}",
			},
			body: "{}",
		})
	})

	it("are at most twenty, each a name HTTP takes and a value of one line", () => {
		const refused = (headers: unknown) => assert.throws(() => saved(headers))
		refused({ "Content Type": "x" })
		refused({ "X:": "x" })
		refused({ Accept: "a\nAuthorization: b" })
		refused(Object.fromEntries(Array.from({ length: 21 }, (_, at) => [`X-${at}`, "1"])))
		assert.isDefined(
			saved(Object.fromEntries(Array.from({ length: 20 }, (_, at) => [`X-${at}`, "1"]))),
		)
	})

	it("never hold a credential written out, only one filled in when it runs", () => {
		for (const [name, value, is] of [
			["Authorization", "Bearer abc123", true],
			["authorization", "{{trigger.body.key}}abc", true],
			["X-Api-Key", "abc", true],
			["Authorization", "Bearer {{trigger.body.key}}", false],
			["X-Auth-Token", "{{trigger.body.key}}", false],
			["Authorization", "", false],
			["Content-Type", "application/json", false],
		] as const) {
			assert.strictEqual(writtenOut(name, value), is, `${name}: ${value}`)
		}
		assert.deepStrictEqual(credentialWritten(saved({ Authorization: "Bearer abc123" }).steps), {
			step: "post",
			header: "Authorization",
		})
	})

	it("are not the only place a secret is typed: an address's query is refused the same way", () => {
		assert.deepStrictEqual(at("https://api.example.com/x?api_key=abc123"), {
			step: "post",
			header: "api_key",
			in: "address",
		})
		assert.strictEqual(
			at("https://api.example.com/x?a=1&access_token=abc#top")?.header,
			"access_token",
		)
		assert.strictEqual(at("https://api.example.com/x?a=1&X-Api-Key=abc")?.header, "X-Api-Key")
		// filled in at run time, empty, or not a credential's name: nothing written out
		assert.isUndefined(at("https://api.example.com/x?token={{trigger.body.key}}"))
		assert.isUndefined(at("https://api.example.com/x?token="))
		assert.isUndefined(at("https://api.example.com/x?page=2&sort=name"))
		assert.isUndefined(at("https://api.example.com/x"))
		// a header's own answer still says header; an address's says address
		assert.isUndefined(credentialWritten({ post: { kind: "code" } }))
	})

	it("are shown with a credential hidden, by the header's name or by what fills it in", () => {
		const step = saved({
			Accept: "text/plain",
			Authorization: "Bearer {{trigger.body.key}}",
			"X-Who": "{{trigger.body.password}}",
		}).steps["post"]
		assert.strictEqual(
			step === undefined ? undefined : writtenOf(step),
			`POST https://api.example.com/x\nAccept: text/plain\nAuthorization: ${SECRET_SHOWN}\nX-Who: ${SECRET_SHOWN}\n\n{}`,
		)
	})
})
