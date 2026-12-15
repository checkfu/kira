import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import {
	cloudOf,
	CloudEnvironment,
	CloudText,
	configOf,
	isCloudText,
	NO_CLOUD,
} from "../src/CloudEnvironment.ts"

// A project's cloud environment: what the form may hold, and what the agent service is sent for it.

const valid = Schema.is(CloudEnvironment)

describe("a project's cloud environment", () => {
	it("holds packages by their registry names, and not options or archive files", () => {
		assert.isTrue(
			valid({ ...NO_CLOUD, apt: ["ripgrep"], npm: ["@scope/cli@1.2.3"], pip: ["httpie==3.2.4"] }),
		)
		assert.isFalse(valid({ ...NO_CLOUD, apt: ["--allow-unauthenticated"] }))
		assert.isFalse(valid({ ...NO_CLOUD, npm: ["left pad"] }))
		assert.isFalse(valid({ ...NO_CLOUD, pip: ["./local/pkg.whl"] }))
		assert.isFalse(valid({ ...NO_CLOUD, npm: ["tool.tgz"] }))
		assert.isFalse(valid({ ...NO_CLOUD, apt: Array.from({ length: 65 }, (_, n) => `p${n}`) }))
	})

	// SEEN by reading: the form took what the agent service refuses when the environment is made, with no reason given
	it("holds packages to the agent service's own patterns: an exact version, never a range or a tag", () => {
		assert.isFalse(valid({ ...NO_CLOUD, npm: ["typescript@latest"] }))
		assert.isFalse(valid({ ...NO_CLOUD, npm: ["react@18"] }))
		assert.isFalse(valid({ ...NO_CLOUD, npm: ["React"] }))
		assert.isTrue(valid({ ...NO_CLOUD, npm: ["typescript@5.6.2"] }))
		assert.isFalse(valid({ ...NO_CLOUD, pip: ["requests>=2"] }))
		assert.isFalse(valid({ ...NO_CLOUD, pip: ["numpy<2"] }))
		assert.isTrue(valid({ ...NO_CLOUD, pip: ["requests==2.32.0", "Flask"] }))
		assert.isFalse(valid({ ...NO_CLOUD, apt: ["Curl"] }))
		assert.isFalse(valid({ ...NO_CLOUD, apt: ["curl=7.0"] }))
		assert.isFalse(valid({ ...NO_CLOUD, apt: ["libc6:amd64"] }))
		assert.isTrue(valid({ ...NO_CLOUD, apt: ["g++", "libssl-dev"] }))
	})

	it("limits the script, the idle time and the hosts to what the service takes", () => {
		assert.isTrue(valid({ ...NO_CLOUD, setup: "x".repeat(16_384) }))
		assert.isFalse(valid({ ...NO_CLOUD, setup: "x".repeat(16_385) }))
		assert.isTrue(valid({ ...NO_CLOUD, idleMinutes: 1 }))
		assert.isTrue(valid({ ...NO_CLOUD, idleMinutes: 60 }))
		assert.isFalse(valid({ ...NO_CLOUD, idleMinutes: 0 }))
		assert.isFalse(valid({ ...NO_CLOUD, idleMinutes: 61 }))
		assert.isFalse(valid({ ...NO_CLOUD, size: "standard-5" }))
		assert.isTrue(
			valid({
				...NO_CLOUD,
				network: { _tag: "Listed", hosts: ["api.example.com", "cdn.example.com"] },
			}),
		)
		// exact names: no wildcard
		assert.isFalse(valid({ ...NO_CLOUD, network: { _tag: "Listed", hosts: ["*.example.com"] } }))
		assert.isFalse(
			valid({ ...NO_CLOUD, network: { _tag: "Listed", hosts: ["https://api.example.com/x"] } }),
		)
		assert.isFalse(valid({ ...NO_CLOUD, network: { _tag: "Listed", hosts: ["has space.com"] } }))
	})

	it("is kept with the host's environment made for it, as one JSON text, and read back", () => {
		const stored = {
			cloud: { ...NO_CLOUD, apt: ["jq"], size: "standard-3" as const, browser: true },
			env: "env_1",
		}
		const text = Schema.encodeSync(CloudText)(stored)
		assert.isString(text)
		assert.deepStrictEqual(cloudOf(text), { _tag: "Set", stored })
		assert.isTrue(isCloudText(text))
	})

	it("says what it cannot read, and never takes it for none", () => {
		assert.deepStrictEqual(cloudOf(null), { _tag: "None" })
		assert.deepStrictEqual(cloudOf(undefined), { _tag: "None" })
		for (const bad of [
			"not json",
			"{}",
			'{"cloud":{"apt":[]},"env":"e"}',
			'{"cloud":null,"env":"e"}',
		]) {
			assert.deepStrictEqual(cloudOf(bad), { _tag: "Unreadable" })
			assert.isFalse(isCloudText(bad))
		}
	})

	it("is sent to the service as only what is set, its network narrower than the default, never wider", () => {
		assert.deepStrictEqual(configOf(NO_CLOUD), {
			type: "cloud",
			machine: { instance_type: "standard-1", idle_timeout_seconds: 600 },
		})
		assert.deepStrictEqual(
			configOf({
				apt: ["jq"],
				npm: [],
				pip: ["httpie"],
				setup: "echo ready",
				size: "standard-2",
				idleMinutes: 5,
				network: { _tag: "Listed", hosts: ["api.example.com"] },
				browser: true,
			}),
			{
				type: "cloud",
				networking: {
					type: "limited",
					allow_mcp_servers: false,
					allow_package_managers: true,
					allowed_hosts: ["api.example.com"],
				},
				packages: { apt: ["jq"], pip: ["httpie"] },
				setup: { script: "echo ready" },
				browser: { type: "cloud" },
				machine: { instance_type: "standard-2", idle_timeout_seconds: 300 },
			},
		)
		// a script of only spaces is none
		assert.notProperty(configOf({ ...NO_CLOUD, setup: "  \n " }), "setup")
		// a release that takes no machine is sent none
		assert.deepStrictEqual(configOf({ ...NO_CLOUD, size: "standard-4" }, false), { type: "cloud" })
	})
})
