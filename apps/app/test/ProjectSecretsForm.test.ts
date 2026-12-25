import { assert, describe, it } from "vitest"
import { accessWords, hostsOf, secretFrom, setBy, valueFrom } from "../src/ProjectSecretsForm.ts"
import { SECRET_HOSTS_MOST } from "@kira/board/ProjectSecrets"

// What the forms for a project's repository access and secrets accept, in the words a person can act
// on. The limits are the agent service's own.

const GOOD = {
	name: "NPM_TOKEN",
	value: "npm-9e22-secret",
	hosts: "registry.npmjs.org",
	header: "",
}

describe("a token or a value", () => {
	it("is eight characters or more with no spaces, and a line break pasted on the end is dropped", () => {
		assert.deepStrictEqual(valueFrom("ghp-4d7a1c-0000\n"), {
			_tag: "Valid",
			value: "ghp-4d7a1c-0000",
		})
		for (const typed of ["", "short", "has a space in it", "   "]) {
			assert.strictEqual(valueFrom(typed)._tag, "Invalid", typed)
		}
	})
})

/** What is wrong with the good secret once some of it is changed. */
const why = (change: Partial<typeof GOOD>) => {
	const made = secretFrom({ ...GOOD, ...change })
	assert.strictEqual(made._tag, "Invalid")
	return made._tag === "Invalid" ? made.why : ""
}

describe("a secret", () => {
	it("travels in a header of its own where one is named, and in none another thing uses", () => {
		assert.deepInclude(secretFrom({ ...GOOD, header: " X-Api-Key " }), { header: "X-Api-Key" })
		for (const header of ["Host", "Cookie", "two words"]) {
			assert.include(why({ header }), "can't carry a secret")
		}
	})

	it("is a name, a value and its exact hosts", () => {
		assert.deepStrictEqual(secretFrom(GOOD), {
			_tag: "Valid",
			name: "NPM_TOKEN",
			value: "npm-9e22-secret",
			hosts: ["registry.npmjs.org"],
		})
		assert.deepStrictEqual(hostsOf("Registry.npmjs.org, npm.pkg.example.com\nregistry.npmjs.org"), [
			"registry.npmjs.org",
			"npm.pkg.example.com",
		])
	})

	it("says the first thing wrong, in its own terms, and never repeats the value", () => {
		assert.match(why({ name: "npm token" }), /^Name: capitals, digits and underscores/u)
		assert.match(why({ name: "1TOKEN" }), /^Name:/u)
		assert.match(why({ name: "PATH" }), /is set by the machine itself/u)
		assert.match(why({ name: "GIT_ASKPASS" }), /is set by the machine itself/u)
		assert.match(why({ value: "short" }), /8 characters or more/u)
		assert.match(why({ hosts: "" }), /^Hosts: at least one/u)
		assert.match(why({ hosts: "*.npmjs.org" }), /is not an exact host name/u)
		assert.match(why({ hosts: "https://registry.npmjs.org" }), /is not an exact host name/u)
		assert.match(why({ hosts: "registry.npmjs.org/path" }), /is not an exact host name/u)
		const many = Array.from(
			{ length: SECRET_HOSTS_MOST + 1 },
			(_, at) => `h${at}.example.com`,
		).join("\n")
		assert.match(why({ hosts: many }), new RegExp(`at most ${SECRET_HOSTS_MOST}`, "u"))
		for (const bad of ["short", "npm token", ""]) {
			assert.notInclude(why({ value: bad, name: "OK_NAME" }), bad === "" ? "\u0000" : bad)
		}
	})
})

describe("what the sheet says of a repository's access", () => {
	const REPO = "https://github.com/acme/api"

	it("says who set it and when, and never what the token was", () => {
		const set = accessWords(
			{ _tag: "Set", repo: REPO, by: "Ada", at: "2026-12-15T10:00:00.000Z" },
			REPO,
		)
		assert.match(set, /^Access to https:\/\/github.com\/acme\/api was set by Ada on 15 Dec 2026\./u)
		assert.strictEqual(setBy(null, null), "by a teammate")
	})

	it("says when it was for another address, so that it is not used, and asks again", () => {
		const words = accessWords(
			{ _tag: "ForAnother", was: "https://github.com/acme/old", by: "Ada", at: null },
			REPO,
		)
		assert.include(words, "for https://github.com/acme/old")
		assert.include(words, "so it is not used")
		assert.include(words, `Give a token for ${REPO}`)
	})

	it("says there is none yet, and that a private repository cannot be pushed to", () => {
		assert.match(accessWords({ _tag: "None" }, REPO), /cannot push/u)
		assert.match(accessWords(undefined, REPO), /cannot push/u)
	})
})
