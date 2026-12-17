import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { vi } from "vitest"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readAgents, writeAgents } from "../src/Agents.ts"

// The agents a machine runs, kept in its own file beside the sign-in: the usual ones until its
// owner keeps a list, and exactly their list after, so one they take out stays out.

/** The usual agents, each with the command that starts it speaking the protocol. */
const PRESETS = [
	{ id: "claude", name: "Claude Code", command: "npx -y @agentclientprotocol/claude-agent-acp" },
	{ id: "codex", name: "Codex", command: "npx -y @agentclientprotocol/codex-acp" },
	{ id: "gemini", name: "Gemini CLI", command: "gemini --acp" },
	{ id: "antigravity", name: "Google Antigravity", command: "agy acp" },
	{ id: "droid", name: "Factory Droid", command: "droid exec --output-format acp" },
	{ id: "opencode", name: "OpenCode", command: "opencode acp" },
	{ id: "copilot", name: "GitHub Copilot", command: "copilot --acp" },
	{ id: "omp", name: "omp", command: "omp acp" },
]

/** A folder of this machine's own for a test, which is its config dir. */
const setUp = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-agents-")))
	vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	return join(root, "config", "agents.json")
}

describe("the agents a machine runs", () => {
	it.effect(
		"are the usual ones, each by the command that starts it speaking the protocol, until a list is kept",
		() =>
			Effect.gen(function* () {
				setUp()
				assert.deepStrictEqual(yield* readAgents, PRESETS)
			}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("are exactly what its owner kept once a list is kept: one taken out stays out", () =>
		Effect.gen(function* () {
			const file = setUp()
			// the owner keeps two of the usual ones and one of their own: the other six are gone
			const kept = [
				...PRESETS.filter((each) => each.id === "claude" || each.id === "omp"),
				{ id: "mine", name: "Mine", command: "mine --acp" },
			]
			yield* writeAgents(kept)
			assert.deepStrictEqual(yield* readAgents, kept)
			assert.deepStrictEqual(
				JSON.parse(readFileSync(file, "utf8")),
				kept,
				"the file holds what was kept, and nothing beside",
			)
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("a list that cannot be read is none: the usual ones stand until the next save", () =>
		Effect.gen(function* () {
			const file = setUp()
			mkdirSync(join(file, ".."), { recursive: true })
			writeFileSync(file, "{ half")
			assert.deepStrictEqual(yield* readAgents, PRESETS)
			writeFileSync(file, '[{"id": 5, "name": "Mine"}]')
			assert.deepStrictEqual(yield* readAgents, PRESETS)
			// the next save replaces what could not be read
			yield* writeAgents([{ id: "mine", name: "Mine", command: "mine --acp" }])
			assert.deepStrictEqual(yield* readAgents, [
				{ id: "mine", name: "Mine", command: "mine --acp" },
			])
		}).pipe(Effect.provide(NodeServices.layer)),
	)
})
