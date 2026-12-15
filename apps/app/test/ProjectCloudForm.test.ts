import { cloudOf, NO_CLOUD } from "@kira/board/CloudEnvironment"
import { assert, describe, it } from "vitest"
import {
	cloudFrom,
	cloudSummary,
	draftOf,
	linesOf,
	NO_DRAFT,
	sizeWords,
} from "../src/ProjectCloudForm.ts"

// A project's cloud environment as its form holds it, and what the form says is wrong.

describe("the cloud environment form", () => {
	it("shows a value in its boxes, one package or host a line, and makes the same value back", () => {
		const cloud = {
			...NO_CLOUD,
			apt: ["ripgrep", "jq"],
			npm: ["@scope/cli@1.2.3"],
			setup: "echo ready",
			size: "standard-3" as const,
			idleMinutes: 15,
			network: { _tag: "Listed" as const, hosts: ["github.com", "api.example.com"] },
			browser: true,
		}
		const draft = draftOf(cloud)
		assert.strictEqual(draft.apt, "ripgrep\njq")
		assert.strictEqual(draft.network, "listed")
		assert.deepStrictEqual(cloudFrom(draft), { _tag: "Valid", cloud })
		assert.deepStrictEqual(cloudFrom(NO_DRAFT), { _tag: "Valid", cloud: NO_CLOUD })
	})

	it("reads lines and commas, trimmed, none empty or twice", () => {
		assert.deepStrictEqual(linesOf(" jq,\n git \n\njq, ,curl"), ["jq", "git", "curl"])
	})

	it("says the first thing wrong, in words a person can act on", () => {
		const why = (change: Partial<typeof NO_DRAFT>) => {
			const made = cloudFrom({ ...NO_DRAFT, ...change })
			return made._tag === "Invalid" ? made.why : "valid"
		}
		assert.include(why({ apt: "good\n--allow-unauthenticated" }), '"--allow-unauthenticated"')
		assert.include(why({ npm: "left pad" }), "npm packages")
		assert.include(why({ pip: "tool.whl" }), "pip packages")
		assert.include(why({ npm: "react@18" }), "exact version")
		assert.include(why({ pip: "requests>=2" }), "no range")
		assert.include(
			why({ apt: Array.from({ length: 65 }, (_, n) => `p${n}`).join("\n") }),
			"at most 64",
		)
		assert.include(why({ setup: "x".repeat(16_385) }), "16,384")
		assert.include(why({ idle: "0" }), "from 1 to 60")
		assert.include(why({ idle: "ten" }), "from 1 to 60")
		assert.include(why({ idle: "61" }), "from 1 to 60")
		assert.include(why({ network: "listed", hosts: "*.example.com" }), "exact host name")
		assert.include(why({ network: "listed", hosts: "https://example.com/x" }), "exact host name")
		// hosts typed but the network is the default: they are not sent, so they are not wrong
		assert.strictEqual(why({ network: "default", hosts: "*.example.com" }), "valid")
	})

	it("says what a size is, and what the project's row says of what it holds", () => {
		assert.strictEqual(sizeWords("standard-2"), "standard-2: 1 vCPU, 6 GiB of memory")
		assert.strictEqual(cloudSummary(cloudOf(null)), "Not set")
		assert.strictEqual(cloudSummary(cloudOf("{}")), "Could not be read")
		const stored = JSON.stringify({
			cloud: {
				...NO_CLOUD,
				apt: ["jq"],
				pip: ["httpie"],
				setup: "x",
				network: { _tag: "Listed", hosts: ["github.com"] },
			},
			env: "env_1",
		})
		assert.strictEqual(
			cloudSummary(cloudOf(stored)),
			"standard-1 · 2 packages · setup script · limited network",
		)
	})
})
