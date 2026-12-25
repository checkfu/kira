import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import { vi } from "vitest"
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	statSync,
	writeFileSync,
} from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import {
	addAgent,
	canRunBots,
	opensApart,
	readAgents,
	shownAgent,
	withWhatIsSet,
	writeAgents,
} from "../src/Agents.ts"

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

	it("offers a bot only those known to ask before each command, by whatever command starts them", () => {
		const runs = (command: string) => canRunBots({ id: "a", name: "A", command })
		assert.deepStrictEqual(
			PRESETS.flatMap((preset) => (canRunBots(preset) ? [preset.id] : [])),
			["claude"],
		)
		assert.isTrue(runs("/opt/bin/claude-agent-acp"))
		assert.isTrue(runs("npx -y @agentclientprotocol/claude-agent-acp@0.4.1"))
		assert.isFalse(runs("npx -y @agentclientprotocol/codex-acp"))
		assert.isFalse(runs("my-claude-agent-acp-like"))
	})

	it("runs a bot on no adapter from before it heeds what a bot's session is opened with", () => {
		for (const version of ["0.119.2", "0.119.10", "0.120.0", "1.0.0"]) {
			assert.isTrue(opensApart(version), version)
		}
		for (const version of ["0.119.1", "0.9.99", "0.4.1", "0.119", "1.0.0-beta", "", null]) {
			assert.isFalse(opensApart(version), String(version))
		}
	})

	const WORK = {
		id: "claude-code-work",
		name: "Claude Code (work)",
		command: "npx -y @agentclientprotocol/claude-agent-acp",
		env: { CLAUDE_CONFIG_DIR: `${homedir()}/.claude-work`, MADE_UP_KEY: "made-up-value" },
	}

	it.effect("take a second account of one beside it, in a file only this account can read", () =>
		Effect.gen(function* () {
			const { file, bin } = setUp(["npx"])
			const add = addAgent({
				name: " Claude Code (work) ",
				runs: { _tag: "Like", id: "claude" },
				env: [
					["CLAUDE_CONFIG_DIR", "~/.claude-work"],
					["MADE_UP_KEY", "made-up-value"],
				],
			}).pipe(onPath(bin))
			const shown = yield* add
			assert.notInclude(JSON.stringify(shown), "made-up-value")
			assert.deepStrictEqual(shown.variables, ["CLAUDE_CONFIG_DIR", "MADE_UP_KEY"])
			// the usual ones that were offered are still there
			assert.deepStrictEqual(yield* readAgents, [
				...PRESETS.filter((each) => each.id === "claude" || each.id === "codex"),
				WORK,
			])
			assert.strictEqual(statSync(file).mode & 0o777, 0o600)
			// a name twice would be two in a list that nobody can tell apart
			assert.strictEqual((yield* Effect.exit(add))._tag, "Failure")
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("are not given a name that is kira's or no name at all, and nothing is kept", () =>
		Effect.gen(function* () {
			setUp()
			yield* writeAgents([WORK])
			for (const variable of ["KIRA_SESSION", "NOT A NAME", "1ST"]) {
				const exit = yield* Effect.exit(
					addAgent({ name: "Other", runs: { _tag: "Like", id: "codex" }, env: [[variable, "x"]] }),
				)
				assert.strictEqual(exit._tag, "Failure", variable)
			}
			assert.deepStrictEqual(yield* readAgents, [WORK])
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it("keep what is set for each when its owner changes the list in kira, for its own command alone", () => {
		const shown = shownAgent(WORK)
		const plain = { id: "omp", name: "omp", command: "omp acp" }
		assert.deepStrictEqual(withWhatIsSet([plain, shown], [WORK]), [plain, WORK])
		// a page from before it was shown them says no names
		const { variables: _, ...old } = shown
		assert.deepStrictEqual(withWhatIsSet([old], [WORK]), [WORK])
		// what is set goes to no command but the one it was given for, and not to a namesake
		assert.deepStrictEqual(withWhatIsSet([{ ...old, command: "printenv" }], [WORK]), [
			{ ...old, command: "printenv" },
		])
		// one whose values are gone would start on another account: it is left out
		assert.deepStrictEqual(withWhatIsSet([plain, shown], []), [plain])
	})
})
