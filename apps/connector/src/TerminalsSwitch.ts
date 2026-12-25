import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { FoldersError } from "./Folders.ts"
import { paths } from "./Paths.ts"
import { keptPath } from "./SignIn.ts"

const { dirname, join } = paths

// Whether this machine's owner may type on it from kira: in terminals, and in a browser an agent has
// here. Off until they turn it on here, by `bun connector setup` alone: kira has no word for it, so no
// page, server or teammate can.

const Kept = Schema.fromJsonString(Schema.Struct({ allowed: Schema.Boolean }))

const switchPath = () => join(dirname(keptPath()), "terminals.json")

/** A file that is not there, or can't be read, allows none. */
export const terminalsAllowed = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const stored = yield* Effect.option(files.readFileString(switchPath()))
	return Option.match(Option.flatMap(stored, Schema.decodeOption(Kept)), {
		onNone: () => false,
		onSome: ({ allowed }) => allowed,
	})
})

const keepTerminals = (allowed: boolean) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const to = switchPath()
		yield* files.makeDirectory(dirname(to), { recursive: true, mode: 0o700 })
		yield* files.writeFileString(to, `${JSON.stringify({ allowed })}\n`, { mode: 0o600 })
	}).pipe(Effect.mapError(() => new FoldersError({ message: `Could not write ${switchPath()}` })))

/** Says how it stands and what it means, and keeps what its owner types: anything else leaves it. */
export const switching = ({
	say,
	ask,
}: {
	readonly say: (line: string) => Effect.Effect<void>
	/** says this and answers the line typed after it */
	readonly ask: (line: string) => Effect.Effect<string>
}) =>
	Effect.gen(function* () {
		const on = yield* terminalsAllowed
		yield* say(
			[
				"",
				`Terminals from kira: ${on ? "on" : "off"}`,
				"When on, you can open a terminal from the page of a session on this machine. It is a shell on",
				"this computer, as you, in the session's folder, and can do all that you can here. Only you can",
				"open one, signed in to kira on its page. What is typed and shown passes through kira's server,",
				"which keeps none of it. One ends with its session, or when its page was closed for 30 minutes.",
				"It also lets you take over a browser you gave an agent here: you click and type in it from",
				"the session's page, in the same way.",
			].join("\n"),
		)
		const typed = (yield* ask(
			on
				? "Type off to turn them off and end the open ones, or press Enter to leave them on: "
				: "Type on to turn them on, or press Enter to leave them off: ",
		))
			.trim()
			.toLowerCase()
		if (typed !== (on ? "off" : "on")) {
			return yield* say(`Left ${on ? "on" : "off"}.`)
		}
		yield* keepTerminals(!on)
		yield* say(on ? "Turned off. Open ones end within half a minute." : "Turned on.")
	})
