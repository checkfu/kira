import type { MachineAgent } from "@kira/wire/MachineApi"
import * as Config from "effect/Config"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { homedir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { keptPath } from "./SignIn.ts"

// The agents a machine runs, each by the command that starts it speaking the protocol. They are
// kept in the machine's own file beside its sign-in: the usual ones until its owner keeps a
// list, and exactly their list after.

/**
 * An agent as it is kept here: beside what kira is shown, what is set for it when it starts, as for a
 * second account of the same agent. Those values may be keys: they are given to the agent and to
 * nothing else, and only `shownAgent` makes what is said of one to kira.
 */
export const KeptAgent = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	command: Schema.String,
	env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
})
export type KeptAgent = typeof KeptAgent.Type

/** An agent as kira is shown it: the names of what is set for it, and none of the values. */
export const shownAgent = ({ id, name, command, env }: KeptAgent): MachineAgent => ({
	id,
	name,
	command,
	...(env === undefined ? {} : { variables: Object.keys(env) }),
})

/**
 * The list its owner sent from kira, each with what is set for it here. What is set was given for one
 * command, so it goes to no other. One that is sent as having something set which is not here any more
 * is left out: it would start on another account.
 */
export const withWhatIsSet = (
	sent: ReadonlyArray<MachineAgent>,
	kept: ReadonlyArray<KeptAgent>,
): ReadonlyArray<KeptAgent> =>
	sent.flatMap(({ id, name, command, variables = [] }) => {
		const env = kept.find((each) => each.id === id && each.command === command)?.env
		return env !== undefined
			? [{ id, name, command, env }]
			: variables.length > 0
				? []
				: [{ id, name, command }]
	})

/** Where the agents are kept: `agents.json`, beside the sign-in. */
const agentsPath = () => join(dirname(keptPath()), "agents.json")

/**
 * The usual agents, offered until its owner keeps a list. Each command is the one the protocol's
 * registry, or the tool's own documentation, gives for speaking it over stdio.
 */
const AGENT_PRESETS: ReadonlyArray<KeptAgent> = [
	{ id: "claude", name: "Claude Code", command: "npx -y @agentclientprotocol/claude-agent-acp" },
	{ id: "codex", name: "Codex", command: "npx -y @agentclientprotocol/codex-acp" },
	{ id: "gemini", name: "Gemini CLI", command: "gemini --acp" },
	{ id: "antigravity", name: "Google Antigravity", command: "agy acp" },
	{ id: "droid", name: "Factory Droid", command: "droid exec --output-format acp" },
	{ id: "opencode", name: "OpenCode", command: "opencode acp" },
	{ id: "copilot", name: "GitHub Copilot", command: "copilot --acp" },
	{ id: "omp", name: "omp", command: "omp acp" },
]

/** The one whose "default" way of working asks before each command. Of the others none is known to have one. */
const ASKS_BEFORE_EACH = /(?:^|[\s/])claude-(?:agent|code)-acp(?:@\S*)?(?:\s|$)/u

/** Whether a bot may be offered an agent: one that can't be told to ask first turns every bot away as it starts. */
export const canRunBots = ({ command }: KeptAgent): boolean => ASKS_BEFORE_EACH.test(command)

/**
 * What that agent's session is opened with for a bot, in its adapter's own words. None of its person's
 * own settings are read: what they let it do unasked, a hook that answers for them and the tool servers
 * they set up are for words of their own, and a bot reads words others wrote. The servers of their
 * account and the agent's own notes come without those settings, so each is turned off by its name.
 *
 * The tools are the ones a bot may have, by name: one a later release adds is not among them. Left out
 * are those that start something nobody is asked about, such as a helper elsewhere, a timer, or a word
 * to another session. Of the ones it has, each that runs or changes something, or asks the web, has a
 * rule to ask, which goes before any that allows, one of the machine's own managed settings too. A read
 * outside its folder is asked about as no rule allows it, but the agent's makers say so of most files
 * only: so files that usually hold keys have a rule, wherever they are, and so do the folders agents
 * keep their other conversations in, which are their person's. A sandbox would let a command past the
 * rule for the shell, so it doesn't here.
 */
export const BOT_SESSION = {
	claudeCode: {
		options: {
			settingSources: [],
			strictMcpConfig: true,
			allowDangerouslySkipPermissions: false,
			tools: [
				"Bash",
				"PowerShell",
				"TaskOutput",
				"TaskStop",
				"Read",
				"Grep",
				"Glob",
				"Edit",
				"Write",
				"NotebookEdit",
				"WebFetch",
				"WebSearch",
				"TodoWrite",
				"TaskCreate",
				"TaskGet",
				"TaskList",
				"TaskUpdate",
				"ToolSearch",
				"WaitForMcpServers",
			],
			settings: {
				disableAllHooks: true,
				disableClaudeAiConnectors: true,
				autoMemoryEnabled: false,
				permissions: {
					ask: [
						"Bash",
						"PowerShell",
						"Edit",
						"Write",
						"NotebookEdit",
						"WebFetch",
						"WebSearch",
						"mcp__*",
						"Read(~/.ssh/**)",
						"Read(~/.aws/**)",
						"Read(~/.gnupg/**)",
						"Read(~/.kube/**)",
						"Read(~/.docker/**)",
						"Read(~/.config/gh/**)",
						"Read(~/.config/kira/*.json)",
						"Read(~/.netrc)",
						"Read(~/.npmrc)",
						"Read(~/.git-credentials)",
						"Read(~/.claude/**)",
						"Read(~/.claude.json)",
						"Read(~/.codex/**)",
						"Read(//tmp/**)",
						"Read(//private/tmp/**)",
						"Read(//**/.env)",
						"Read(//**/.env.*)",
						"Read(//**/.dev.vars*)",
					],
				},
				sandbox: { autoAllowBashIfSandboxed: false },
			},
		},
	},
}

/** The first release of that adapter seen to put these words before its own; an older one may pass over them. */
const HEEDS_FROM = [0, 119, 2] as const

/** Whether an adapter of this version, as it says it, opens a session as `BOT_SESSION` has it. */
export const opensApart = (version: string | null): boolean => {
	const found = /^(\d+)\.(\d+)\.(\d+)$/u.exec(version ?? "")
	if (found === null) {
		return false
	}
	const parts = found.slice(1).map(Number)
	const at = HEEDS_FROM.findIndex((least, index) => parts[index] !== least)
	return at === -1 || (parts[at] ?? 0) > (HEEDS_FROM[at] ?? 0)
}

/** The agents file as kept: a list of the machine's agents. */
const Kept = Schema.fromJsonString(Schema.Array(KeptAgent))

const readKept = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const stored = yield* Effect.option(files.readFileString(agentsPath()))
	// none, or one that cannot be read: the usual ones stand until the next save replaces it
	return Option.flatMap(stored, Schema.decodeOption(Kept))
})

/** Whether a command's program is found on this machine's PATH, as a shell would find it. */
const isInstalled = (command: string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const program = command.trim().split(/\s+/u)[0] ?? ""
		if (program === "") {
			return false
		}
		if (program.includes("/")) {
			return yield* files.exists(program).pipe(Effect.orElseSucceed(() => false))
		}
		const path = yield* Config.String("PATH").pipe(Effect.orElseSucceed(() => ""))
		const folders = path.split(delimiter).filter((folder) => folder !== "")
		for (const folder of folders) {
			if (yield* files.exists(join(folder, program)).pipe(Effect.orElseSucceed(() => false))) {
				return true
			}
		}
		return false
	})

/**
 * The agents this machine runs: what its owner kept, or, until they keep any, the usual ones whose
 * program is installed here, so a session is never offered an agent the machine can't start. A
 * list once kept is the whole of it, so an agent its owner took out stays out.
 */
export const readAgents = Effect.gen(function* () {
	const kept = yield* readKept
	return Option.isSome(kept)
		? kept.value
		: yield* Effect.filter(AGENT_PRESETS, (agent) => isInstalled(agent.command))
})

/** Keeps the list, in a file only this account can read, whole or not at all. */
export const writeAgents = (agents: ReadonlyArray<KeptAgent>) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const path = agentsPath()
		const next = `${path}.new`
		yield* files.makeDirectory(dirname(path), { recursive: true, mode: 0o700 })
		yield* files.writeFileString(next, `${JSON.stringify(agents, null, "\t")}\n`, { mode: 0o600 })
		yield* files.chmod(next, 0o600)
		yield* files.rename(next, path)
	})

/** Why an agent was not added. */
class AgentNotAdded extends Data.TaggedError("AgentNotAdded")<{ readonly message: string }> {}

const VARIABLE = /^[A-Za-z_]\w*$/u

/** An id from a name that none of these has. */
const idFor = (name: string, taken: ReadonlyArray<string>): string => {
	const plain =
		name
			.toLowerCase()
			.replaceAll(/[^a-z0-9]+/gu, "-")
			.replaceAll(/^-|-$/gu, "") || "agent"
	let id = plain
	for (let next = 2; taken.includes(id); next += 1) {
		id = `${plain}-${next}`
	}
	return id
}

/** What is typed for a folder in the home folder, which only a shell would read so. */
const whole = (value: string) =>
	value === "~" || value.startsWith("~/") ? join(homedir(), value.slice(1)) : value

/** An agent as its owner adds it at the machine. */
export interface Adding {
	readonly name: string
	/** the command of one that is here, or a usual one, by its id; or a command of its own */
	readonly runs:
		| { readonly _tag: "Like"; readonly id: string }
		| { readonly _tag: "Command"; readonly command: string }
	readonly env: ReadonlyArray<readonly [name: string, value: string]>
}

/** Adds an agent beside those here, with what is set for it: a second account of one, for example. */
export const addAgent = ({ name: typed, runs, env }: Adding) =>
	Effect.gen(function* () {
		const no = (message: string) => new AgentNotAdded({ message })
		const here = yield* readAgents
		const name = typed.trim()
		if (name === "" || name.length > 80) {
			return yield* no("Give the agent a name of 80 letters or fewer.")
		}
		if (here.some((each) => each.name === name)) {
			return yield* no(
				`There is an agent called "${name}" here already. Give this one another name.`,
			)
		}
		const wrong = env.find(([variable]) => !VARIABLE.test(variable) || variable.startsWith("KIRA_"))
		if (wrong !== undefined) {
			return yield* no(`"${wrong[0]}" can't be set for an agent. Nothing was kept.`)
		}
		const command =
			runs._tag === "Command"
				? runs.command.trim()
				: [...here, ...AGENT_PRESETS].find(({ id }) => id === runs.id)?.command
		if (
			command === undefined ||
			command === "" ||
			command.length > 400 ||
			/\p{Cc}/u.test(command)
		) {
			return yield* no(
				runs._tag === "Like"
					? `There is no agent "${runs.id}" here. bun connector agent list shows them.`
					: "The command is one line of 400 letters or fewer.",
			)
		}
		const added: KeptAgent = {
			id: idFor(
				name,
				here.map(({ id }) => id),
			),
			name,
			command,
			...(env.length === 0
				? {}
				: { env: Object.fromEntries(env.map(([key, value]) => [key, whole(value)])) }),
		}
		yield* writeAgents([...here, added]).pipe(
			Effect.mapError(() => no(`Could not write ${agentsPath()}.`)),
		)
		return shownAgent(added)
	})
