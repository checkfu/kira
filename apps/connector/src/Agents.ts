import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as FileSystem from "effect/FileSystem"
import { join, dirname } from "node:path"
import { keptPath } from "./SignIn.ts"

/** Where the agents are kept: `agents.json`, beside the sign-in. */
export const agentsPath = () => join(dirname(keptPath()), "agents.json")

/** The usual agents, offered the first time: the person picks and edits from here. */
export const AGENT_PRESETS: ReadonlyArray<{
	readonly id: string
	readonly name: string
	readonly command: string
}> = [
	{ id: "omp", name: "omp", command: "omp acp" },
	{
		id: "claude-code-acp",
		name: "Claude Code (ACP)",
		command: "npx -y @zed-industries/claude-code-acp",
	},
	{ id: "codex-acp", name: "Codex (ACP)", command: "npx -y codex-acp" },
]

export interface AgentEntry {
	readonly id: string
	readonly name: string
	readonly command: string
}

const readAgentsFile = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const stored = yield* Effect.option(files.readFileString(agentsPath()))
	return Option.isSome(stored) ? (JSON.parse(stored.value) as ReadonlyArray<AgentEntry>) : null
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
