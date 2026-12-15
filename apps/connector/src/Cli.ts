import type * as Effect from "effect/Effect"
import { Argument, Command, Flag } from "effect/cli"
import * as Option from "effect/Option"
import type { ArrangingOptions } from "./Arranging.ts"
import { VERSION } from "./Version.ts"

// What a person types after `kira-connector`, and nothing of what each command does (main.ts): help,
// the version, and a refusal of what is misspelled or missing come with it.

type Models = ArrangingOptions["usual"]

/** Where sessions start, and the models their tools start on until their owner sets another. */
export interface Going {
	/** null: the folder this was run from */
	readonly dir: string | null
	readonly models: Models
}

export interface Doing<E, R> {
	readonly connect: (
		address: string,
		/** what this machine is called in Kira; null for its own name */
		name: string | null,
		going: Going,
	) => Effect.Effect<void, E, R>
	readonly run: (going: Going) => Effect.Effect<void, E, R>
	readonly folder: (project: string, folder: string) => Effect.Effect<void, E, R>
	readonly setup: Effect.Effect<void, E, R>
	/** Puts the newest version in place of this one. */
	readonly update: Effect.Effect<void, E, R>
}

const going = {
	dir: Flag.Directory("dir", { mustExist: true }).pipe(
		Flag.withDescription("The folder sessions start in. Left out, the folder this is run from."),
		Flag.optional,
	),
	claude: Flag.String("claude-model").pipe(
		Flag.withDescription("The model Claude Code starts on here, until you set one in Kira."),
		Flag.optional,
	),
	codex: Flag.String("codex-model").pipe(
		Flag.withDescription("The model Codex starts on here, until you set one in Kira."),
		Flag.optional,
	),
}
const goingOf = (typed: {
	readonly dir: Option.Option<string>
	readonly claude: Option.Option<string>
	readonly codex: Option.Option<string>
}): Going => ({
	dir: Option.getOrNull(typed.dir),
	models: {
		...(Option.isNone(typed.claude) ? {} : { "claude-code": typed.claude.value }),
		...(Option.isNone(typed.codex) ? {} : { codex: typed.codex.value }),
	},
})

/** Runs the command these words name. `words` are what was typed after the program's name. */
export const runCli = <E, R>(doing: Doing<E, R>) => {
	const connect = Command.make(
		"connect",
		{
			address: Argument.String("address").pipe(
				Argument.withDescription("Kira's door address, as its Machines page shows it."),
			),
			name: Flag.String("name").pipe(
				Flag.withDescription("What this machine is called in Kira. Left out, its own name."),
				Flag.optional,
			),
			...going,
		},
		({ address, name, ...rest }) => doing.connect(address, Option.getOrNull(name), goingOf(rest)),
	).pipe(Command.withDescription("Sign this machine in to Kira, then hold the line to it."))
	const run = Command.make("run", going, (typed) => doing.run(goingOf(typed))).pipe(
		Command.withDescription("Hold the line to Kira with the sign-in kept from before."),
	)
	const folder = Command.make(
		"folder",
		{
			project: Argument.String("project").pipe(
				Argument.withDescription("The project's name in Kira."),
			),
			folder: Argument.String("folder").pipe(
				Argument.withDescription("The folder on this machine its sessions start in."),
			),
		},
		(typed) => doing.folder(typed.project, typed.folder),
	).pipe(Command.withDescription("Keep a folder on this machine for one project."))
	const setup = Command.make("setup", {}, () => doing.setup).pipe(
		Command.withDescription(
			"Read what your projects would run and copy on this machine, and say whether they may.",
		),
	)
	const update = Command.make("update", {}, () => doing.update).pipe(
		Command.withDescription("Put the newest version of this program in place of this one."),
	)
	const all = Command.make("kira-connector").pipe(
		Command.withDescription("Lets Kira show and steer the coding sessions on this computer."),
		Command.withSubcommands([connect, run, folder, setup, update]),
	)
	return Command.runWith(all, { version: VERSION })
}
