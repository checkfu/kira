import { CONNECTOR_VERSION } from "@kira/wire/ConnectorInstall"
import type * as Effect from "effect/Effect"
import { Argument, Command, Flag } from "effect/cli"
import * as Option from "effect/Option"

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
	readonly mcp: (address: string, name: string | null) => Effect.Effect<void, E, R>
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
			"Read what your projects would run and copy on this machine, and say whether they may. Turn terminals from kira on or off.",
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
	const all = Command.make("connector").pipe(
		Command.withDescription("Lets kira show and steer the coding sessions on this computer."),
		Command.withSubcommands([connect, run, folder, setup, mcp]),
	)
	return Command.runWith(all, { version: CONNECTOR_VERSION })
}
