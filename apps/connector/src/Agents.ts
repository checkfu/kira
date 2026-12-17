import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as FileSystem from "effect/FileSystem"
import * as Schema from "effect/Schema"
import { join, dirname } from "node:path"
import { keptPath } from "./SignIn.ts"

/** Where the agents are kept: `agents.json`, beside the sign-in. */
const agentsPath = () => join(dirname(keptPath()), "agents.json")

/**
 * The usual agents, offered the first time: the person picks and edits from here. Each command is
 * the one the ACP registry (agentclientprotocol/registry) or the tool's own documentation gives
 * for speaking the protocol over stdio.
 */
const AGENT_PRESETS: ReadonlyArray<{
	readonly id: string
	readonly name: string
	readonly command: string
}> = [
	{
		id: "claude-acp",
		name: "Claude Code",
		command: "npx -y @agentclientprotocol/claude-agent-acp",
	},
	{ id: "codex-acp", name: "Codex", command: "npx -y @agentclientprotocol/codex-acp" },
	{ id: "gemini", name: "Gemini CLI", command: "npx -y @google/gemini-cli --acp" },
	{ id: "antigravity-acp", name: "Google Antigravity", command: "agy acp" },
	{ id: "factory-droid", name: "Factory Droid", command: "droid exec --output-format acp" },
	{ id: "opencode", name: "OpenCode", command: "opencode acp" },
	{ id: "github-copilot-cli", name: "GitHub Copilot", command: "npx -y @github/copilot --acp" },
	{ id: "omp", name: "omp", command: "omp acp" },
]

const AgentEntry = Schema.Struct({ id: Schema.String, name: Schema.String, command: Schema.String })
export type AgentEntry = typeof AgentEntry.Type

/** The agents file as kept; one that cannot be read is none, and the presets stand. */
const readEntries = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(AgentEntry)))

const readAgentsFile = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const stored = yield* Effect.option(files.readFileString(agentsPath()))
	return Option.isSome(stored) ? Option.getOrNull(readEntries(stored.value)) : null
})

/** The agents this machine runs: the ones its owner set, then the presets it hasn't replaced.
 * A preset whose id was saved as a custom entry is the owner's word now, not the preset's. */
export const readAgents = Effect.gen(function* () {
	const saved = yield* readAgentsFile
	if (saved === null) {
		return AGENT_PRESETS
	}
	const savedIds = new Set(saved.map((each) => each.id))
	return [...saved, ...AGENT_PRESETS.filter((each) => !savedIds.has(each.id))]
})

export const writeAgents = (agents: ReadonlyArray<AgentEntry>) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		yield* files.makeDirectory(dirname(agentsPath()), { recursive: true }).pipe(Effect.ignore)
		yield* files.writeFileString(agentsPath(), `${JSON.stringify(agents, null, "\t")}\n`)
	})
