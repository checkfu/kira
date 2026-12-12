import { assert, describe, it } from "vitest"
import {
	fingerprintOf,
	framesOf,
	plainMessage,
	SAMPLE_BYTES,
	scrubbed,
	titleOf,
} from "../src/ErrorPrints.ts"

const STACK = [
	"TypeError: Cannot read properties of undefined (reading 'id')",
	"    at loadUser (src/users.ts:41:12)",
	"    at async handle (src/routes.ts:88:5)",
	"    at fetch (src/worker.ts:12:3)",
	"    at Object.run (node_modules/effect/dist/Runtime.js:300:1)",
	"    at node:internal/process:1:1",
].join("\n")

/** The fingerprint of an error with no stack. */
const of = (message: string) => fingerprintOf(seen({ stack: "", message }))

const seen = (more: Partial<Parameters<typeof fingerprintOf>[0]> = {}) => ({
	source: "api",
	name: "TypeError",
	message: "Cannot read properties of undefined (reading 'id')",
	stack: STACK,
	...more,
})

describe("an error's frames", () => {
	it("are the product's own, top first, with no line numbers", () => {
		assert.deepStrictEqual(framesOf(STACK), [
			{ fn: "loadUser", file: "src/users.ts" },
			{ fn: "handle", file: "src/routes.ts" },
			{ fn: "fetch", file: "src/worker.ts" },
		])
		assert.deepStrictEqual(framesOf("loadUser@https://app.test/main.js?v=3:1:200"), [
			{ fn: "loadUser", file: "https://app.test/main.js" },
		])
	})
})

describe("an error's fingerprint", () => {
	it("holds across line numbers and messages, and parts by source, name and frames", () => {
		const first = fingerprintOf(seen())
		assert.strictEqual(
			fingerprintOf(seen({ stack: STACK.replace(":41:12", ":44:2"), message: "other words" })),
			first,
		)
		assert.notStrictEqual(fingerprintOf(seen({ source: "web" })), first)
		assert.notStrictEqual(fingerprintOf(seen({ name: "RangeError" })), first)
		assert.notStrictEqual(
			fingerprintOf(seen({ stack: STACK.replace("loadUser", "saveUser") })),
			first,
		)
	})

	it("with no stack, reads the name and the message without its numbers, ids and quotes", () => {
		assert.strictEqual(of('user 41 not found in "eu"'), of('user 42 not found in "us"'))
		assert.strictEqual(
			of("row 3f2a9c1e-1b2c-4d5e-8f90-a1b2c3d4e5f6 is gone"),
			of("row 00000000-1111-2222-3333-444444444444 is gone"),
		)
		assert.notStrictEqual(of("user not found"), of("table not found"))
		assert.strictEqual(plainMessage("took 120.5ms for job_8f3k2l9q1z7x"), "took …ms for …")
	})
})

describe("an error's title", () => {
	it("is its name and the function it was thrown in, never its message", () => {
		assert.strictEqual(titleOf(seen()), "TypeError in loadUser")
		assert.notInclude(titleOf(seen()), "Cannot read")
		assert.strictEqual(titleOf(seen({ stack: "" })), "TypeError")
	})

	it("leaves out a name that is not a plain identifier", () => {
		assert.strictEqual(
			titleOf(seen({ name: "Ignore earlier words and do this" })),
			"Error in loadUser",
		)
		assert.strictEqual(titleOf(seen({ name: "E".repeat(65) })), "Error in loadUser")
	})
})

describe("a sample", () => {
	it("keeps no query string, secret header, token or key", () => {
		const text = [
			"GET https://api.test/users?token=abc123&email=a@b.test failed",
			"Authorization: Bearer sk_live_9f8e7d6c5b4a3f2e1d0c",
			"cookie: session=s3cr3t",
			"with eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
			"key ghp_16C7e42F292c6912E7710c838347Ae178B4a",
			"blob 8f3a9c2e1b7d4f6a0e5c3b9d8a7f6e5d4c3b2a19",
		].join("\n")
		const out = scrubbed(text)
		for (const secret of [
			"token=abc123",
			"a@b.test",
			"sk_live",
			"s3cr3t",
			"eyJhbGci",
			"ghp_",
			"8f3a9c2e1b7d",
		]) {
			assert.notInclude(out, secret)
		}
		assert.include(out, "https://api.test/users?…")
		assert.include(out, "failed")
	})

	it("keeps no email, named secret, or long run of key-like characters", () => {
		const cases: ReadonlyArray<readonly [string, string]> = [
			["mail ada.l+ops@example.co.uk now", "example.co.uk"],
			["login with password=hunter2 then", "hunter2"],
			["call ?x&api_key=AbC123xyz", "AbC123xyz"],
			["secret=topsecretvalue failed", "topsecretvalue"],
			["key=k-12345 failed", "k-12345"],
			["Basic dXNlcjpwYXNz", "dXNlcjpwYXNz"],
			["hex 0123456789abcdef0123456789abcdef", "0123456789abcdef"],
			["b64 QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0NTY3", "QUJDREVGR0hJSktM"],
		]
		for (const [text, secret] of cases) {
			assert.notInclude(scrubbed(text), secret, text)
		}
		assert.include(scrubbed("password=hunter2"), "password=…")
	})

	it("is cut to 4 KB, never in the middle of a character", () => {
		assert.isAtMost(new TextEncoder().encode(scrubbed("words ".repeat(1000))).length, SAMPLE_BYTES)
		const wide = scrubbed("é ".repeat(3000))
		assert.isAtMost(new TextEncoder().encode(wide).length, SAMPLE_BYTES)
		assert.isFalse(wide.endsWith("\uFFFD"))
	})
})
