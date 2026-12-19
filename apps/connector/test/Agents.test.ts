import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as ConfigProvider from "effect/ConfigProvider"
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

/** Every program the usual agents start with. */
const ALL_PROGRAMS = ["npx", "gemini", "agy", "droid", "opencode", "copilot", "omp"]

/**
 * A folder of this machine's own for a test, which is its config dir, and a PATH holding only
 * these programs.
 */
const setUp = (programs: ReadonlyArray<string> = ALL_PROGRAMS) => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-agents-")))
	vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	const bin = join(root, "bin")
	mkdirSync(bin)
	for (const program of programs) {
		writeFileSync(join(bin, program), "#!/bin/sh\n", { mode: 0o755 })
	}
	return { file: join(root, "config", "agents.json"), bin }
}

/** Runs with this machine's PATH as the test's own folder of programs. */
const onPath =
	(bin: string) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>) =>
		effect.pipe(
			Effect.provideService(
				ConfigProvider.ConfigProvider,
				ConfigProvider.fromEnvRecord({ PATH: bin }),
			),
		)

describe("the agents a machine runs", () => {
	it.effect(
		"are the usual ones, each by the command that starts it speaking the protocol, until a list is kept",
		() =>
			Effect.gen(function* () {
				const { bin } = setUp()
				assert.deepStrictEqual(yield* readAgents.pipe(onPath(bin)), PRESETS)
			}).pipe(Effect.provide(NodeServices.layer)),
	)

	// KIR-741: a session is offered only an agent this machine can start
	it.effect("until a list is kept, are only the usual ones whose program is installed", () =>
		Effect.gen(function* () {
			const { bin } = setUp(["npx", "gemini"])
			assert.deepStrictEqual(
				(yield* readAgents.pipe(onPath(bin))).map((agent) => agent.id),
				["claude", "codex", "gemini"],
			)
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("are exactly what its owner kept once a list is kept: one taken out stays out", () =>
		Effect.gen(function* () {
			const { file } = setUp()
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
			const { file, bin } = setUp()
			mkdirSync(join(file, ".."), { recursive: true })
			writeFileSync(file, "{ half")
			assert.deepStrictEqual(yield* readAgents.pipe(onPath(bin)), PRESETS)
			writeFileSync(file, '[{"id": 5, "name": "Mine"}]')
			assert.deepStrictEqual(yield* readAgents.pipe(onPath(bin)), PRESETS)
			// the next save replaces what could not be read
			yield* writeAgents([{ id: "mine", name: "Mine", command: "mine --acp" }])
			assert.deepStrictEqual(yield* readAgents, [
				{ id: "mine", name: "Mine", command: "mine --acp" },
			])
		}).pipe(Effect.provide(NodeServices.layer)),
	)
})
