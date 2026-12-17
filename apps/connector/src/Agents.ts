import { MachineAgent } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { dirname, join } from "node:path"
import { keptPath } from "./SignIn.ts"

// The agents a machine runs, each by the command that starts it speaking the protocol. They are
// kept in the machine's own file beside its sign-in: the usual ones until its owner keeps a
// list, and exactly their list after.

/** Where the agents are kept: `agents.json`, beside the sign-in. */
const agentsPath = () => join(dirname(keptPath()), "agents.json")

/**
 * The usual agents, offered until its owner keeps a list. Each command is the one the protocol's
 * registry, or the tool's own documentation, gives for speaking it over stdio.
 */
const AGENT_PRESETS: ReadonlyArray<MachineAgent> = [
	{ id: "claude", name: "Claude Code", command: "npx -y @agentclientprotocol/claude-agent-acp" },
	{ id: "codex", name: "Codex", command: "npx -y @agentclientprotocol/codex-acp" },
	{ id: "gemini", name: "Gemini CLI", command: "gemini --acp" },
	{ id: "antigravity", name: "Google Antigravity", command: "agy acp" },
	{ id: "droid", name: "Factory Droid", command: "droid exec --output-format acp" },
	{ id: "opencode", name: "OpenCode", command: "opencode acp" },
	{ id: "copilot", name: "GitHub Copilot", command: "copilot --acp" },
	{ id: "omp", name: "omp", command: "omp acp" },
]

/** The agents file as kept: a list of the machine's agents. */
const Kept = Schema.fromJsonString(Schema.Array(MachineAgent))

const readKept = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const stored = yield* Effect.option(files.readFileString(agentsPath()))
	// none, or one that cannot be read: the usual ones stand until the next save replaces it
	return Option.flatMap(stored, Schema.decodeOption(Kept))
})

/**
 * The agents this machine runs: what its owner kept, or the usual ones until they keep any. A list
 * once kept is the whole of it, so an agent its owner took out stays out.
 */
export const readAgents = Effect.gen(function* () {
	const kept = yield* readKept
	return Option.getOrElse(kept, () => AGENT_PRESETS)
})

export const writeAgents = (agents: ReadonlyArray<MachineAgent>) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		yield* files.makeDirectory(dirname(agentsPath()), { recursive: true })
		yield* files.writeFileString(agentsPath(), `${JSON.stringify(agents, null, "\t")}\n`)
	})
