import { Option, Redacted, Schema } from "effect"
import { assert, describe, it } from "vitest"
import {
	GivenSecret,
	ProjectSecretName,
	REPO_ACCESS_HELP,
	SecretHosts,
} from "../src/ProjectSecrets.ts"
import { SentSecret } from "../src/SecretRefs.ts"

// What a person may give for a project's secret: a variable's name, a value, and the exact hosts it
// is sent to; none without a host.

describe("a project's secret", () => {
	it("is named as a variable is, and not one the machine sets itself", () => {
		const named = Schema.is(ProjectSecretName)
		assert.isTrue(named("NPM_TOKEN"))
		assert.isTrue(named("_X1"))
		assert.isFalse(named("npm_token"))
		assert.isFalse(named("1TOKEN"))
		assert.isFalse(named("PATH"))
		assert.isFalse(named("GIT_ASKPASS"))
		assert.isFalse(named("LD_PRELOAD"))
		assert.isFalse(named("A".repeat(65)))
	})

	it("says what a token does: it opens no pull request, which is a secret for api.github.com", () => {
		assert.include(REPO_ACCESS_HELP.push, "GH_TOKEN")
		assert.include(REPO_ACCESS_HELP.push, "api.github.com")
		assert.notInclude(REPO_ACCESS_HELP.push, "and open pull requests")
	})

	it("may be sent to exact hosts, at least one and none twice", () => {
		const hosts = Schema.is(SecretHosts)
		assert.isTrue(hosts(["registry.npmjs.org"]))
		assert.isTrue(hosts(["api.example.com", "files.example.com"]))
		assert.isFalse(hosts([]))
		// the agent service holds a credential to eight targets at most: more would be refused when it is kept
		assert.isTrue(hosts(Array.from({ length: 8 }, (_, at) => `h${at}.example.com`)))
		assert.isFalse(hosts(Array.from({ length: 9 }, (_, at) => `h${at}.example.com`)))
		assert.isFalse(hosts(["*.example.com"]))
		assert.isFalse(hosts(["https://api.example.com"]))
		assert.isFalse(hosts(["api.example.com/v1"]))
		assert.isFalse(hosts(["api.example.com", "API.example.com"]))
		assert.isFalse(hosts(Array.from({ length: 11 }, (_, n) => `h${n}.example.com`)))
	})

	it("is a value the service takes and hosts, and a secret without a host is not one", () => {
		const read = Schema.decodeUnknownOption(GivenSecret)
		const given = (sent: unknown) => Option.isSome(read(sent))
		assert.isTrue(given({ value: "tok-12345678", hosts: ["api.example.com"] }))
		assert.isFalse(given({ value: "short", hosts: ["api.example.com"] }))
		assert.isFalse(given({ value: "has space 1234", hosts: ["api.example.com"] }))
		assert.isFalse(given({ value: "tok-12345678", hosts: [] }))
	})

	it("is wrapped as a route reads it: nothing written of what was sent says the value", () => {
		const read = Schema.decodeSync(GivenSecret)({
			value: "tok-12345678",
			hosts: ["api.example.com"],
		})
		assert.strictEqual(Redacted.value(read.value), "tok-12345678")
		assert.notInclude(`${JSON.stringify(read)} ${String(read.value)}`, "tok-12345678")
		// nor does what is thrown of one that could not be read
		const refused = Schema.decodeExit(SentSecret)("has space 1234")
		assert.notInclude(`${JSON.stringify(refused)} ${String(refused)}`, "has space 1234")
	})
})
