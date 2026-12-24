import { Subscription } from "effect/ui"
import { Context, Effect, Queue, Stream } from "effect"
import { AppCommand } from "./AppCommand.ts"

/** The keys that open this sheet: bound by KeysSheet.ts, and listed with what works anywhere. */
export const SHEET_KEYS = {
	/** names ? for a person who changes it; ⌘/ stays, so the sheet always opens */
	id: "app.keys",
	keys: ["?", "mod+/"],
	does: "Show these keys",
	// ⌘/ is ⌘? on most layouts once Shift is down
	presses: [
		{ id: "app.keys", key: "?" },
		{ key: "/", mod: true, whileTyping: true },
		{ key: "?", mod: true, whileTyping: true },
	],
} as const

// The keys sheet opens from its keys, and from a button a page has for it. The sheet is the
// shell's, so the page asks here and the sheet hears it, as Search asks for a new issue
// (NewIssueAsked).

/** Where asks for the keys go, and who hears them: one for the whole app. */
interface KeysAsksShape {
	/** asks the sheet, if it is listening */
	readonly ask: () => void
	readonly listen: (listener: () => void) => () => void
}

const makeAsks = (): KeysAsksShape => {
	const listeners = new Set<() => void>()
	return {
		ask: () => {
			for (const listener of listeners) {
				listener()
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

export const KeysAsks: Context.Reference<KeysAsksShape> = Context.Reference<KeysAsksShape>(
	"kira/KeysAsks",
	{ defaultValue: makeAsks },
)

/** Ask the keys sheet to open. */
export const AskKeys = AppCommand.make("AskKeys", { args: {} }, () =>
	Effect.map(Effect.service(KeysAsks), (asks) => {
		asks.ask()
	}),
)

/** Hears an ask for the keys as `message`, for as long as the subscription is asked for. */
export const onKeysAsked = <Msg>(message: Msg) =>
	Subscription.make("keys-asked", "page", () =>
		Stream.callback<Msg>((queue) =>
			Effect.flatMap(Effect.service(KeysAsks), (asks) =>
				Effect.acquireRelease(
					Effect.sync(() => asks.listen(() => Queue.offerUnsafe(queue, message))),
					(stop) => Effect.sync(stop),
				),
			),
		),
	)
