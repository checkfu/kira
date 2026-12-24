import { Subscription } from "effect/ui"
import { Context, Effect, Queue, Schema, Stream } from "effect"
import { AppCommand } from "./AppCommand.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"

// What the keys do in Code and in Bots, as one table each: the section binds each row (CodeKeys.ts,
// bots/BotKeys.ts), the keys sheet lists each row, and Search offers each row that has a label. So
// a key cannot be bound there without being listed and found. Search asks for a row by its id, and
// the section's keys, which know the open session or bot, hear it and do it.

/** What a row may do in Code. */
export const CodeAct = Schema.Literals([
	"new",
	"next",
	"previous",
	"needs",
	"stop",
	"reviewed",
	"changes",
	"pull",
	"archive",
])
export type CodeAct = typeof CodeAct.Type

/** What a row may do in Bots. */
export const BotAct = Schema.Literals(["needs", "write", "stop"])
export type BotAct = typeof BotAct.Type

/** A key as the page binds it, without its message. */
type Press =
	| { readonly key: string; readonly shift?: boolean }
	| { readonly keys: readonly [string, ...Array<string>]; readonly whileTyping?: boolean }

interface Act<Id extends string> {
	readonly id: Id
	/** names its key for a person who changes it (OwnKeys.ts); Escape twice has none */
	readonly shortcut?: string
	/** the keys as a list of keys writes them */
	readonly keys: ReadonlyArray<string>
	readonly press: Press
	/** what the keys sheet says it does */
	readonly does: string
	/** how Search offers it; left out, Search has it another way */
	readonly offered?: { readonly label: string; readonly icon: FrameIconName }
	/** whether it is about the session or bot that is open, so offered only there */
	readonly onOpen: boolean
}

/** Escape, then Escape again: it answers in the composer too, where a person is when they want it to stop. */
const TWICE = { keys: ["Escape", "Escape"], whileTyping: true } as const

export const CODE_ACTS: ReadonlyArray<Act<CodeAct>> = [
	{
		id: "new",
		shortcut: "code.new",
		keys: ["n"],
		press: { key: "n" },
		does: "New session",
		onOpen: false,
	},
	{
		id: "next",
		shortcut: "move.next",
		keys: ["j"],
		press: { key: "j" },
		does: "Next session",
		onOpen: false,
	},
	{
		id: "previous",
		shortcut: "move.previous",
		keys: ["k"],
		press: { key: "k" },
		does: "Previous session",
		onOpen: false,
	},
	{
		id: "needs",
		shortcut: "code.needs",
		keys: ["u"],
		press: { key: "u" },
		does: "Next session that needs you",
		offered: { label: "Next session that needs you", icon: "branch" },
		onOpen: false,
	},
	{
		id: "stop",
		keys: ["escape", "escape"],
		press: TWICE,
		does: "Stop the agent (Escape twice)",
		offered: { label: "Stop the agent", icon: "close" },
		onOpen: true,
	},
	{
		id: "reviewed",
		shortcut: "code.reviewed",
		keys: ["r"],
		press: { key: "r" },
		does: "Mark it reviewed, or not, once it has ended",
		offered: { label: "Mark session reviewed", icon: "check" },
		onOpen: true,
	},
	{
		id: "changes",
		shortcut: "code.changes",
		keys: ["d"],
		press: { key: "d" },
		does: "Open its changes",
		offered: { label: "Open session changes", icon: "doc" },
		onOpen: true,
	},
	{
		id: "pull",
		shortcut: "code.pull",
		keys: ["o"],
		press: { key: "o" },
		does: "Open its pull request",
		offered: { label: "Open its pull request", icon: "branch" },
		onOpen: true,
	},
	{
		id: "archive",
		shortcut: "code.archive",
		keys: ["shift+a"],
		press: { key: "A", shift: true },
		does: "Archive it",
		offered: { label: "Archive session", icon: "archive" },
		onOpen: true,
	},
]

/** What the message box itself takes, as the keys sheet lists it. */
export const RECALL_KEY = {
	keys: ["↑"],
	does: "In an empty message: what you sent before",
} as const

export const BOT_ACTS: ReadonlyArray<Act<BotAct>> = [
	{
		id: "needs",
		shortcut: "bots.needs",
		keys: ["u"],
		press: { key: "u" },
		does: "Next bot that needs you",
		offered: { label: "Next bot that needs you", icon: "bot" },
		onOpen: false,
	},
	{
		id: "write",
		shortcut: "bots.write",
		keys: ["m"],
		press: { key: "m" },
		does: "Write to the bot",
		offered: { label: "Write to the bot", icon: "chat" },
		onOpen: true,
	},
	{
		id: "stop",
		keys: ["escape", "escape"],
		press: TWICE,
		does: "Stop the bot (Escape twice)",
		offered: { label: "Stop the bot", icon: "close" },
		onOpen: true,
	},
]

/** The bots a number opens: the first nine, as the sidebar lists them. */
export const BOT_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const

/** The numbers as the keys sheet lists them: one row for the nine. */
export const BOT_NUMBERS_KEY = {
	keys: ["mod+1", "mod+9"],
	does: "Open the first bot in the list, to the ninth",
} as const

/** An act asked for from Search: which section's, and which. */
export const PageAct = Schema.Union([
	Schema.TaggedStruct("Code", { act: CodeAct }),
	Schema.TaggedStruct("Bots", { act: BotAct }),
])
export type PageAct = typeof PageAct.Type

/** Where asks go, and who hears them: one for the whole app. */
interface PageActAsksShape {
	readonly ask: (act: PageAct) => void
	readonly listen: (listener: (act: PageAct) => void) => () => void
}

const makeAsks = (): PageActAsksShape => {
	const listeners = new Set<(act: PageAct) => void>()
	return {
		ask: (act) => {
			for (const listener of listeners) {
				listener(act)
			}
		},
		listen: (listener) => {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		},
	}
}

const PageActAsks: Context.Reference<PageActAsksShape> = Context.Reference<PageActAsksShape>(
	"kira/PageActAsks",
	{ defaultValue: makeAsks },
)

/** Ask the open section to do one of its acts. */
export const AskPageAct = AppCommand.make("AskPageAct", { args: { act: PageAct } }, ({ act }) =>
	Effect.map(Effect.service(PageActAsks), (asks) => {
		asks.ask(act)
	}),
)

/** Hears the acts asked for, for as long as the subscription is asked for; `message` takes its own. */
export const onPageActAsked = <Msg>(message: (act: PageAct) => Msg | undefined) =>
	Subscription.make("page-act-asked", "page", () =>
		Stream.callback<Msg>((queue) =>
			Effect.flatMap(Effect.service(PageActAsks), (asks) =>
				Effect.acquireRelease(
					Effect.sync(() =>
						asks.listen((act) => {
							const heard = message(act)
							if (heard !== undefined) {
								Queue.offerUnsafe(queue, heard)
							}
						}),
					),
					(stop) => Effect.sync(stop),
				),
			),
		),
	)
