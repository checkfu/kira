import { assert, describe, it } from "vitest"
import { SAMPLE_BYTES, scrubbed, withoutKeys } from "../src/Scrubbed.ts"

describe("a text from outside, before it is kept", () => {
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

describe("a person's own words, before they leave in a file", () => {
	it("keep no key or address", () => {
		for (const [text, secret] of [
			["ask ada.l+ops@example.co.uk", "example.co.uk"],
			["use sk-ant-REDACTED", "abc123"],
			["key AKIAIOSFODNN7EXAMPLE1", "AKIA"],
			["get https://ada:pa55@host.test/x", "pa55"],
			["Authorization: Bearer abcdefgh12345", "abcdefgh"],
			["The password: hunter22", "hunter22"],
			["post to https://hooks.test/services/T0/B0/a1B2c3D4e5F6g7H8i9J0k1", "a1B2c3"],
			["id 0b7e7f3a-3c1b-4c52-9a53-0d3a7f1c2b4d", "4c52"],
		] as const) {
			const out = withoutKeys(text)
			assert.notInclude(out.text, secret, text)
			assert.isTrue(out.keys || out.addresses, text)
			assert.isAtMost(out.text.length, text.length)
		}
	})

	it("keep what closes the words a key stands in, and are the same gone through again", () => {
		for (const [text, left] of [
			[
				"Sign in with `password: madeup0123`, then go on.",
				"Sign in with `password: …`, then go on.",
			],
			["**token: madeup0123** (key: madeup0123).", "**token: …** (key: …)."],
			[
				"[the page](https://x.example/?token=madeup0123) it is",
				"[the page](https://x.example/?token=…) it is",
			],
			['{"note":"api key: madeup0123"}', '{"note":"api key: …"}'],
			// an address with a port is no sign-in, whoever is named after it
			[
				'{"url":"https://x.example:8080","by":"ada@x.example"}',
				'{"url":"https://x.example:8080","by":"…"}',
			],
			["password=)))))) and on", "password=… and on"],
		] as const) {
			const out = withoutKeys(text).text
			assert.strictEqual(out, left)
			assert.deepStrictEqual(withoutKeys(out), { text: left, keys: false, addresses: false })
		}
	})

	it("are otherwise left as they are", () => {
		for (const text of [
			"Read https://code.test/Acme/Project2026/blob/main/README.md?tab=readme#top at 09:30.",
			"Clone git@code.test:team/app.git, then run the 2026-12-24-launch-plan-for-everyone script.",
			"Key: ask before anything big. Password: never ask for one.",
			"Priority = urgent, 12345678901234567890 rows, a basic understanding of internationalization",
		]) {
			assert.deepStrictEqual(withoutKeys(text), { text, keys: false, addresses: false })
		}
	})
})
