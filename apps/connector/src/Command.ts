import { CommandLine } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Schema from "effect/Schema"
import { FoldersError } from "./Folders.ts"
import { paths } from "./Paths.ts"
import { keptPath } from "./SignIn.ts"

const { dirname, join } = paths

// The command line this machine's owner set for a coding tool of their own ("Other command"): in
// `command.json`, beside the folders and models. Kira passes the words and keeps none. A line is checked
// as it is read, not only as it is set: it is run by a shell.

const Command = Schema.Struct({ command: Schema.optionalKey(CommandLine) })

export const commandPath = () => join(dirname(keptPath()), "command.json")

const notKept = () => new FoldersError({ message: `Could not read or write ${commandPath()}` })

/** The command line kept, to change it: a file that can't be read fails, and is never written over. */
export const keptCommand = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	if (!(yield* files.exists(commandPath()))) {
		return null
	}
	const kept = yield* Schema.decodeEffect(Schema.fromJsonString(Command))(
		yield* files.readFileString(commandPath()),
	)
	return kept.command ?? null
}).pipe(Effect.mapError(notKept))

/** The command line kept. A file that can't be read is none: the tool is then not offered. */
export const readCommand = Effect.orElseSucceed(keptCommand, (): string | null => null)

/** Keeps a command line, or none. */
export const keepCommand = (command: string | null) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		// read first: a file that can't be read is not written over
		yield* keptCommand
		const to = commandPath()
		yield* files.makeDirectory(dirname(to), { recursive: true, mode: 0o700 })
		yield* files.writeFileString(
			`${to}.new`,
			`${JSON.stringify(command === null ? {} : { command }, null, "\t")}\n`,
			{ mode: 0o600 },
		)
		yield* files.rename(`${to}.new`, to)
	}).pipe(Effect.mapError(notKept))
