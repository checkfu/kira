import { CONNECTOR_VERSION } from "@kira/wire/ConnectorInstall"
import * as Effect from "effect/Effect"
import { Argument, CliError, Command, Flag } from "effect/cli"
import * as Option from "effect/Option"
import type { Adding } from "./Agents.ts"
import type { Starting } from "./Sessions.ts"

// What a person types after `bun connector`, and nothing of what each command does (main.ts): help,
// the version, and a refusal of what is misspelled or missing come with it.

/** Where sessions start. */
export interface Going {
	/** null: the folder this was run from */
	readonly dir: string | null
}

export interface Doing<E, R> {
	readonly connect: (
		address: string,
		/** what this machine is called in kira; null for its own name */
		name: string | null,
		going: Going,
	) => Effect.Effect<void, E, R>
	readonly run: (going: Going) => Effect.Effect<void, E, R>
	readonly folder: (project: string, folder: string) => Effect.Effect<void, E, R>
	readonly setup: Effect.Effect<void, E, R>
	readonly agents: Effect.Effect<void, E, R>
	readonly agentAdd: (
		agent: Adding & {
			/** the names whose values are asked for, and not typed among the words */
			readonly asks: ReadonlyArray<string>
		},
	) => Effect.Effect<void, E, R>
	readonly mcp: (address: string, name: string | null) => Effect.Effect<void, E, R>
	/** the tool server the connector starts for an agent it gave a browser */
	readonly browser: Effect.Effect<void, E, R>
	/** the tool server the connector starts for a bot's agent, in place of a program its person gave it */
	readonly program: Effect.Effect<void, E, R>
	readonly key: (address: string) => Effect.Effect<void, E, R>
	readonly bots: (json: boolean) => Effect.Effect<void, E, R>
	readonly say: (said: {
		/** a bot, by its name or id, or a conversation, by its id */
		readonly to: string
		readonly message: string
		/** the message's own key; null for a new one */
		readonly once: string | null
		readonly json: boolean
	}) => Effect.Effect<void, E, R>
	readonly wait: (
		chat: string,
		/** null: from the beginning */
		after: string | null,
		json: boolean,
	) => Effect.Effect<void, E, R>
	readonly sessionStart: (
		start: Omit<Starting, "dir" | "once"> & {
			/** null: the folder this was run from */
			readonly dir: string | null
			/** null for a new one */
			readonly once: string | null
			readonly json: boolean
		},
	) => Effect.Effect<void, E, R>
	readonly sessionSay: (said: {
		readonly session: string
		readonly message: string
		readonly once: string | null
		readonly json: boolean
	}) => Effect.Effect<void, E, R>
	readonly sessionStop: (session: string, json: boolean) => Effect.Effect<void, E, R>
	readonly sessions: (json: boolean) => Effect.Effect<void, E, R>
	readonly sessionShow: (
		session: string,
		/** goes on until its agent rests, printing each reply as it comes */
		follow: boolean,
		json: boolean,
	) => Effect.Effect<void, E, R>
}

const going = {
	dir: Flag.Directory("dir", { mustExist: true }).pipe(
		Flag.withDescription("The folder sessions start in. Left out, the folder this is run from."),
		Flag.optional,
	),
}
const goingOf = (typed: { readonly dir: Option.Option<string> }): Going => ({
	dir: Option.getOrNull(typed.dir),
})

const json = Flag.Boolean("json").pipe(
	Flag.withDescription("Answer in JSON, for a script to read."),
	Flag.withDefault(false),
)

const words = (name: string, description: string) =>
	Flag.String(name).pipe(Flag.withDescription(description), Flag.optional)

/** Runs the command these words name. `words` are what was typed after the program's name. */
export const runCli = <E, R>(doing: Doing<E, R>) => {
	const connect = Command.make(
		"connect",
		{
			address: Argument.String("address").pipe(
				Argument.withDescription("kira's door address, as its Machines page shows it."),
			),
			name: Flag.String("name").pipe(
				Flag.withDescription("What this machine is called in kira. Left out, its own name."),
				Flag.optional,
			),
			...going,
		},
		({ address, name, ...rest }) => doing.connect(address, Option.getOrNull(name), goingOf(rest)),
	).pipe(Command.withDescription("Sign this machine in to kira, then hold the line to it."))
	const run = Command.make("run", going, (typed) => doing.run(goingOf(typed))).pipe(
		Command.withDescription("Hold the line to kira with the sign-in kept from before."),
	)
	const folder = Command.make(
		"folder",
		{
			project: Argument.String("project").pipe(
				Argument.withDescription("The project's name in kira."),
			),
			folder: Argument.String("folder").pipe(
				Argument.withDescription("The folder on this machine its sessions start in."),
			),
		},
		(typed) => doing.folder(typed.project, typed.folder),
	).pipe(Command.withDescription("Keep a folder on this machine for one project."))
	const setup = Command.make("setup", {}, () => doing.setup).pipe(
		Command.withDescription(
			"Read what your projects would run, copy and use on this machine, and say whether they may. Then a browser for agents, terminals from kira, and commands from your bots.",
		),
	)
	const mcp = Command.make(
		"mcp",
		{
			address: Argument.String("address").pipe(
				Argument.withDescription("kira's door address, as Settings, Connect an AI app shows it."),
			),
			name: Flag.String("name").pipe(
				Flag.withDescription("What the agent is called in kira. Left out, this machine's name."),
				Flag.optional,
			),
		},
		({ address, name }) => doing.mcp(address, Option.getOrNull(name)),
	).pipe(
		Command.withDescription(
			"Give kira's tools to an agent that only starts local programs. Run it in a terminal once to sign in.",
		),
	)
	const browser = Command.make("browser", {}, () => doing.browser).pipe(
		Command.withDescription(
			"The tools of a session's browser. The connector starts it for an agent, with what it needs.",
		),
	)
	const program = Command.make("program", {}, () => doing.program).pipe(
		Command.withDescription(
			"The tools of a program you gave a bot. The connector starts it for the bot's agent, with what it needs.",
		),
	)
	const key = Command.make(
		"key",
		{
			address: Argument.String("address").pipe(
				Argument.withDescription("kira's door address, as Settings, Connect an AI app shows it."),
			),
		},
		({ address }) => doing.key(address),
	).pipe(
		Command.withDescription(
			"Keep a key for scripts, for the bot and session commands. It is asked for, or read from standard input. KIRA_DOOR and KIRA_KEY do instead of a kept one.",
		),
	)
	const list = Command.make("list", { json }, (typed) => doing.bots(typed.json)).pipe(
		Command.withDescription("The bots you may talk to."),
	)
	const say = Command.make(
		"say",
		{
			to: Argument.String("to").pipe(
				Argument.withDescription(
					"The bot's name or id, which starts a conversation, or a conversation's id to say more in it.",
				),
			),
			message: Argument.String("message").pipe(Argument.withDescription("What to say to it.")),
			once: Flag.String("once").pipe(
				Flag.withDescription(
					"A key of your own for this message: sent again with the same key, it is not said twice.",
				),
				Flag.optional,
			),
			json,
		},
		({ once, ...typed }) => doing.say({ ...typed, once: Option.getOrNull(once) }),
	).pipe(Command.withDescription("Send a bot a message. Prints the conversation's id."))
	const wait = Command.make(
		"wait",
		{
			chat: Argument.String("chat").pipe(
				Argument.withDescription("The conversation's id, as bot say printed it."),
			),
			after: Flag.String("after").pipe(
				Flag.withDescription("Read only what was said after this position, as --json gives it."),
				Flag.optional,
			),
			json,
		},
		(typed) => doing.wait(typed.chat, Option.getOrNull(typed.after), typed.json),
	).pipe(
		Command.withDescription(
			"Wait until the bot is done, and print its answer. Fails when it stopped for you to answer it in kira.",
		),
	)
	const bot = Command.make("bot").pipe(
		Command.withDescription("Talk to your bots in kira, on a key for scripts."),
		Command.withSubcommands([list, say, wait]),
	)
	const onceFlag = (what: string) =>
		words(
			"once",
			`A key of your own for this ${what}: sent again with the same key, it is ${what === "start" ? "not started" : "not said"} twice.`,
		)
	const session = Argument.String("session").pipe(
		Argument.withDescription("The session's id, as session start and session list print it."),
	)
	const start = Command.make(
		"start",
		{
			prompt: Argument.String("prompt").pipe(
				Argument.withDescription("What its agent is asked first."),
			),
			title: words("title", "What it is called. Left out, the prompt's first line."),
			project: words(
				"project",
				"The project's name in kira. Left out, the one that keeps its folder here (see folder).",
			),
			dir: Flag.Directory("dir", { mustExist: true }).pipe(
				Flag.withDescription(
					"The folder whose project it is for. Left out, the folder this is run from.",
				),
				Flag.optional,
			),
			tool: words(
				"tool",
				"The coding tool that starts it on a machine, such as claude. Left out, the only one here.",
			),
			machine: words(
				"machine",
				"Another of your machines, by its name in kira. Left out, this one.",
			),
			host: Flag.Boolean("host").pipe(
				Flag.withDescription(
					"Run it in the cloud, on the agent service and the workspace's model keys.",
				),
				Flag.withDefault(false),
			),
			model: words(
				"model",
				"With --host: the model it runs on. Left out, the agent service's first.",
			),
			branch: words("branch", "The branch it starts from. Left out, the project's own."),
			pull: Flag.Int("pull").pipe(
				Flag.withDescription("The open pull request it starts from, by its number."),
				Flag.optional,
			),
			issue: words("issue", "The issue it works on, such as KIR-12."),
			once: onceFlag("start"),
			json,
		},
		({
			branch,
			host,
			machine,
			model,
			pull,
			tool,
			...typed
		}): Effect.Effect<void, E | CliError.UserError, R> => {
			const onMachine = Option.isSome(machine) || Option.isSome(tool)
			const wrong =
				host && onMachine
					? "--host runs it in the cloud: leave --machine and --tool out."
					: !host && Option.isSome(model)
						? "--model is for --host: on a machine its coding tool picks its own."
						: Option.isSome(branch) && Option.isSome(pull)
							? "Give --branch or --pull, not both."
							: null
			if (wrong !== null) {
				return Effect.fail(new CliError.UserError({ cause: wrong }))
			}
			return doing.sessionStart({
				prompt: typed.prompt,
				title: Option.getOrNull(typed.title),
				project: Option.getOrNull(typed.project),
				dir: Option.getOrNull(typed.dir),
				place: host
					? { _tag: "Host", model: Option.getOrNull(model) }
					: onMachine
						? {
								_tag: "Machine",
								name: Option.getOrNull(machine),
								tool: Option.getOrNull(tool),
							}
						: { _tag: "Unsaid" },
				from: Option.isSome(branch)
					? { kind: "branch", name: branch.value }
					: Option.isSome(pull)
						? { kind: "pull", number: pull.value }
						: null,
				issue: Option.getOrNull(typed.issue),
				once: Option.getOrNull(typed.once),
				json: typed.json,
			})
		},
	).pipe(
		Command.withDescription(
			"Start a coding session. Prints its id. Fails, saying where to answer, when it waits for your yes in kira.",
		),
	)
	const tell = Command.make(
		"say",
		{
			session,
			message: Argument.String("message").pipe(
				Argument.withDescription("What to say to its agent."),
			),
			once: onceFlag("message"),
			json,
		},
		({ once, ...typed }) => doing.sessionSay({ ...typed, once: Option.getOrNull(once) }),
	).pipe(
		Command.withDescription(
			"Say more to a session. Its agent reads it once it rests. Waits for your yes in kira as a start does.",
		),
	)
	const stop = Command.make("stop", { session, json }, (typed) =>
		doing.sessionStop(typed.session, typed.json),
	).pipe(
		Command.withDescription(
			"Stop what a session's agent is doing. It keeps its work and can be told more. Only for a session this key started.",
		),
	)
	const sessions = Command.make("list", { json }, (typed) => doing.sessions(typed.json)).pipe(
		Command.withDescription("Your newest coding sessions, and how each stands."),
	)
	const show = Command.make(
		"show",
		{
			session,
			follow: Flag.Boolean("follow").pipe(
				Flag.withDescription(
					"Print each reply as it comes, until its agent rests. Fails when it stopped for you to answer it in kira.",
				),
				Flag.withDefault(false),
			),
			json,
		},
		(typed) => doing.sessionShow(typed.session, typed.follow, typed.json),
	).pipe(Command.withDescription("How a session stands, and its agent's latest reply."))
	const coding = Command.make("session").pipe(
		Command.withDescription("Start and follow your coding sessions in kira, on a key for scripts."),
		Command.withSubcommands([start, tell, stop, sessions, show]),
	)
	const agentAdd = Command.make(
		"add",
		{
			name: Argument.String("name").pipe(
				Argument.withDescription('What it is called in kira, such as "Claude Code (work)".'),
			),
			like: words("like", "Start it as this agent is started, by its id, such as claude."),
			command: words("command", "Or the command that starts it speaking the agent protocol."),
			set: Flag.String("set").pipe(
				Flag.withDescription(
					"NAME=value, set for this agent as it starts. May be given more than once.",
				),
				Flag.atLeast(0),
			),
			ask: Flag.String("ask").pipe(
				Flag.withDescription(
					"NAME, for a value to keep out of what you type, such as a key: it is asked for. May be given more than once.",
				),
				Flag.atLeast(0),
			),
		},
		({ name, like, command, set, ask }): Effect.Effect<void, E | CliError.UserError, R> => {
			const env = set.map((pair) => {
				const at = pair.indexOf("=")
				return [pair.slice(0, Math.max(at, 0)), pair.slice(at + 1)] as const
			})
			const names = [...env.map(([variable]) => variable), ...ask]
			const runs = Option.isSome(like)
				? ({ _tag: "Like", id: like.value } as const)
				: Option.isSome(command)
					? ({ _tag: "Command", command: command.value } as const)
					: undefined
			return runs === undefined || (Option.isSome(like) && Option.isSome(command))
				? Effect.fail(new CliError.UserError({ cause: "Give --like or --command, one of them." }))
				: names.includes("")
					? Effect.fail(new CliError.UserError({ cause: "--set takes NAME=value." }))
					: new Set(names).size < names.length
						? Effect.fail(new CliError.UserError({ cause: "Set each name once." }))
						: doing.agentAdd({ name, runs, env, asks: ask })
		},
	).pipe(
		Command.withDescription(
			"Add an agent beside those here, as for a second account of one. What is set for it stays on this machine: kira is shown the names only.",
		),
	)
	const agents = Command.make("list", {}, () => doing.agents).pipe(
		Command.withDescription("The agents this machine runs, and the names of what is set for each."),
	)
	const agent = Command.make("agent").pipe(
		Command.withDescription("The coding agents this machine runs."),
		Command.withSubcommands([agents, agentAdd]),
	)
	const all = Command.make("connector").pipe(
		Command.withDescription("Lets kira show and steer the coding sessions on this computer."),
		Command.withSubcommands([
			connect,
			run,
			folder,
			setup,
			agent,
			mcp,
			browser,
			program,
			key,
			bot,
			coding,
		]),
	)
	return Command.runWith(all, { version: CONNECTOR_VERSION })
}
