import { Command } from "effect/ui"
import { Context, Effect, Layer, Schema } from "effect"

// The clipboard copy actions write to, with no view and no host: pieces that copy bring their host's
// (the browser's in ./BrowserClipboard.ts, the phone's in ./native/Clipboard.ts), so nothing needs
// wiring. An app or a test swaps it with `clipboardLayer`.

export interface ClipboardShape {
	/** Puts text on the clipboard; fails when the platform refuses. */
	readonly write: (text: string) => Effect.Effect<void, ClipboardUnavailable>
	/** The text on the clipboard, where the host lets an app read it. */
	readonly read?: () => Effect.Effect<string, ClipboardUnavailable>
}

export class ClipboardUnavailable extends Schema.TaggedError<ClipboardUnavailable>()(
	"ClipboardUnavailable",
	{ cause: Schema.Unknown },
) {}

/** A clipboard from a function that writes text. */
export const writeWith = (write: (text: string) => Promise<unknown> | unknown): ClipboardShape => ({
	write: (text) =>
		Effect.tryPromise({
			try: async () => {
				await write(text)
			},
			catch: (cause) => new ClipboardUnavailable({ cause }),
		}),
})

/** No clipboard: every write fails, and a copy says it couldn't. */
const noClipboard: ClipboardShape = {
	write: () => Effect.fail(new ClipboardUnavailable({ cause: "No clipboard" })),
}

/** The clipboard below: the host's that a piece brings, unless a component above provides another. */
export const Clipboard: Context.Reference<ClipboardShape> =
	/* @__PURE__ */ Context.Reference<ClipboardShape>("uicontext/Clipboard", {
		defaultValue: () => noClipboard,
	})

/** Provides a host's clipboard where nothing above swapped in another. */
export const hostClipboard = (host: ClipboardShape): Layer.Layer<never> =>
	Layer.effect(
		Clipboard,
		Effect.gen(function* () {
			const above = yield* Clipboard
			return above === noClipboard ? host : above
		}),
	)

/** A clipboard from a function that writes text, such as a test's fake or a clipboard module's. */
export const clipboardLayer = (
	write: (text: string) => Promise<unknown> | unknown,
): Layer.Layer<never> => Layer.succeed(Clipboard, writeWith(write)) as Layer.Layer<never>

/** Writes text to the clipboard below; fails when the platform refuses. */
export const writeClipboard = (text: string): Effect.Effect<void, ClipboardUnavailable> =>
	Effect.gen(function* () {
		const clipboard = yield* Clipboard
		return yield* clipboard.write(text)
	})

/** Reads the clipboard below's text; fails when the host can't or won't. */
export const readClipboard: Effect.Effect<string, ClipboardUnavailable> =
	/* @__PURE__ */ Effect.gen(function* () {
		const clipboard = yield* Clipboard
		return clipboard.read === undefined
			? yield* Effect.fail(new ClipboardUnavailable({ cause: "Can't read" }))
			: yield* clipboard.read()
	})

/** Reads the clipboard's text, succeeding with it, or null when there's none or it can't be read. */
export const ReadText = /* @__PURE__ */ Command.make(
	"uicontext/ReadText",
	{ args: {}, mode: "switch" },
	() =>
		readClipboard.pipe(
			Effect.match({ onSuccess: (text): string | null => text, onFailure: () => null }),
		),
)

/** Writes text to the clipboard, succeeding with whether it took. Map it to a message with `Command.map`. */
export const CopyText = /* @__PURE__ */ Command.make(
	"uicontext/CopyText",
	{ args: { text: Schema.String }, mode: "switch" },
	({ text }) =>
		writeClipboard(text).pipe(Effect.match({ onSuccess: () => true, onFailure: () => false })),
)
