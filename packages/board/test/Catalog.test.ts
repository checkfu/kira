import { assert, describe, it } from "vitest"
import { addressOf, canConnect, howOf, isHttpsAddress, whyNot } from "../src/Catalog.ts"

// How an app signs in is told before anyone picks it, and an address is only made once what it
// needs is given. The names here are made up: the list is the agent service's, never ours.

describe("how an app signs in", () => {
	it("is a key when it takes one, even beside a sign-in", () => {
		assert.strictEqual(howOf([{ kind: "header", header: "X-Token" }]), "key")
		assert.strictEqual(howOf([{ kind: "oauth" }, { kind: "header" }]), "key")
	})

	it("is a sign-in when that is all it offers, none when it names no way, and other for the rest", () => {
		assert.strictEqual(howOf([{ kind: "oauth" }]), "sign_in")
		assert.strictEqual(howOf([]), "open")
		assert.strictEqual(howOf([{ kind: "basic" }]), "other")
		assert.strictEqual(howOf([{ kind: "manual" }]), "other")
	})

	it("can be connected from here by a key, by a sign-in or with neither, and says why not otherwise", () => {
		assert.deepStrictEqual((["key", "open", "sign_in", "other"] as const).map(canConnect), [
			true,
			true,
			true,
			false,
		])
		assert.isNull(whyNot("key"))
		assert.isNull(whyNot("open"))
		assert.isNull(whyNot("sign_in"))
		assert.match(whyNot("other") ?? "", /setup kira can't do/u)
	})
})

describe("an app's address", () => {
	it("is its url with each setting put in, and says which is missing or can't go in an address", () => {
		assert.deepStrictEqual(addressOf("https://{region}.tools.example/mcp", { region: "eu-west" }), {
			_tag: "Address",
			url: "https://eu-west.tools.example/mcp",
		})
		// a value is a name: never a path, another host or a port
		for (const value of ["eu west", "a/b", "evil.example/x", "a:443", "@x", "a?b"]) {
			assert.deepStrictEqual(addressOf("https://{region}.tools.example/mcp", { region: value }), {
				_tag: "Unfit",
				setting: "region",
			})
		}
		assert.deepStrictEqual(addressOf("https://{region}.tools.example/{team}", { region: "eu" }), {
			_tag: "Missing",
			setting: "team",
		})
		assert.deepStrictEqual(addressOf("https://tools.example/mcp", {}), {
			_tag: "Address",
			url: "https://tools.example/mcp",
		})
	})

	it("is one kira connects to only over https", () => {
		assert.isTrue(isHttpsAddress("https://tools.example/mcp"))
		assert.isFalse(isHttpsAddress("http://tools.example/mcp"))
		assert.isFalse(isHttpsAddress("not a url"))
	})
})
