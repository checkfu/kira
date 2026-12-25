import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { FoldersError } from "./Folders.ts"
import { paths } from "./Paths.ts"
import { keptPath } from "./SignIn.ts"

const { dirname, join } = paths

// What this machine's owner may turn on here for kira, each off until they do: `bun connector setup`
// alone asks, and kira has no word for it, so no page, server or teammate can.

const Kept = Schema.fromJsonString(Schema.Struct({ allowed: Schema.Boolean }))

interface Switch {
	/** where it is kept, beside the sign-in */
	readonly file: string
	readonly name: string
	/** what it means to turn it on */
	readonly means: ReadonlyArray<string>
	/** what turning it off does, as the question and the answer after it say it */
	readonly off: { readonly asks: string; readonly done: string }
}

const makeSwitch = ({ file, name, means, off }: Switch) => {
	const path = () => join(dirname(keptPath()), file)

	/** A file that is not there, or can't be read, allows none. */
	const allowed = Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const stored = yield* Effect.option(files.readFileString(path()))
		return Option.match(Option.flatMap(stored, Schema.decodeOption(Kept)), {
			onNone: () => false,
			onSome: (kept) => kept.allowed,
		})
	})

	const keep = (to: boolean) =>
		Effect.gen(function* () {
			const files = yield* FileSystem.FileSystem
			yield* files.makeDirectory(dirname(path()), { recursive: true, mode: 0o700 })
			yield* files.writeFileString(path(), `${JSON.stringify({ allowed: to })}\n`, {
				mode: 0o600,
			})
		}).pipe(Effect.mapError(() => new FoldersError({ message: `Could not write ${path()}` })))

	return {
		allowed,
		/** Says how it stands and what it means, and keeps what its owner types: anything else leaves it. */
		asking: ({
			say,
			ask,
		}: {
			readonly say: (line: string) => Effect.Effect<void>
			/** says this and answers the line typed after it */
			readonly ask: (line: string) => Effect.Effect<string>
		}) =>
			Effect.gen(function* () {
				const on = yield* allowed
				yield* say(["", `${name}: ${on ? "on" : "off"}`, ...means].join("\n"))
				const typed = (yield* ask(
					on
						? `Type off to ${off.asks}, or press Enter to leave them on: `
						: "Type on to turn them on, or press Enter to leave them off: ",
				))
					.trim()
					.toLowerCase()
				if (typed !== (on ? "off" : "on")) {
					return yield* say(`Left ${on ? "on" : "off"}.`)
				}
				yield* keep(!on)
				yield* say(on ? off.done : "Turned on.")
			}),
	}
}

/** Whether this machine's owner may type on it from kira: in terminals, and in a browser an agent has here. */
export const terminals = makeSwitch({
	file: "terminals.json",
	name: "Terminals from kira",
	means: [
		"When on, you can open a terminal from the page of a session on this machine. It is a shell on",
		"this computer, as you, in the session's folder, and can do all that you can here. Only you can",
		"open one, signed in to kira on its page. What is typed and shown passes through kira's server,",
		"which keeps none of it. One ends with its session, or when its page was closed for 30 minutes.",
		"It also lets you take over a browser you gave an agent here: you click and type in it from",
		"the session's page, in the same way.",
	],
	off: {
		asks: "turn them off and end the open ones",
		done: "Turned off. Open ones end within half a minute.",
	},
})

/** Whether bots of this machine's owner may run commands on it. */
export const botCommands = makeSwitch({
	file: "bot-commands.json",
	name: "Commands from your bots",
	means: [
		"When on, a bot of yours can ask to run a command in a folder you gave it on its page in kira. It",
		"runs on this computer, as you, and can reach all that you can here, not that folder alone. Each",
		"one waits for your own yes in kira, where you read it first. What it prints goes to kira's",
		"server, which keeps it for a day. Reading and writing files in such a folder needs no switch.",
	],
	off: {
		asks: "turn them off",
		done: "Turned off. One under way ends within two minutes.",
	},
})
