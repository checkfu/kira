import { Effect } from "effect"
import { AppCommand } from "../AppCommand.ts"
import { readPaste } from "../ui/uicontext/components/canvas/Clipboard.ts"
import type { PasteAsk } from "../ui/uicontext/components/canvas/PasteAsk.ts"
import { readImage } from "../ui/uicontext/components/canvas/Viewport.ts"
import type { ReadImage } from "../ui/uicontext/components/canvas/Viewport.ts"
import { BoardMessage } from "./BoardMessages.ts"

// The menu's Paste. Mod+V is given the clipboard by the browser; a menu has to ask for it, and the
// browser may ask the person first, or refuse. Refused, or with nothing a board can take on it, the
// board's own last copy is pasted, as Mod+V does.

const OWN: PasteAsk["what"] = { _tag: "Own" }

/** Why a read of the clipboard fails: the browser, or the person it asked, would not. */
const refused = () => "refused" as const

/** The clipboard's text of one type, or nothing when it holds none. */
const textOf = (items: ReadonlyArray<ClipboardItem>, type: string) => {
	const item = items.find((each) => each.types.includes(type))
	return item === undefined
		? Effect.succeed("")
		: Effect.tryPromise({
				try: () => item.getType(type).then((blob) => blob.text()),
				catch: refused,
			})
}

/** The clipboard's picture as a file, or null. */
const pictureIn = (items: ReadonlyArray<ClipboardItem>) => {
	for (const item of items) {
		const type = item.types.find((each) => each.startsWith("image/") && each !== "image/svg+xml")
		if (type !== undefined) {
			return Effect.tryPromise({
				try: () => item.getType(type).then((blob) => new File([blob], "image.png", { type })),
				catch: refused,
			})
		}
	}
	return Effect.succeed(null)
}

/** A picture with its own size, drawn from where the browser holds it until it is kept. */
const measured = (file: File) =>
	Effect.callback<PasteAsk["what"]>((resume) => {
		const done = (image: ReadImage) => resume(Effect.succeed({ _tag: "Picture", ...image }))
		readImage(file, true, done, () => resume(Effect.succeed(OWN)))
	})

const read = Effect.gen(function* () {
	const items = yield* Effect.tryPromise({
		try: () => navigator.clipboard.read(),
		catch: refused,
	})
	const pasted = readPaste({
		html: yield* textOf(items, "text/html"),
		text: yield* textOf(items, "text/plain"),
		svg: yield* textOf(items, "image/svg+xml"),
	})
	// as Mod+V reads it: shapes win over a picture of them, and a picture over the words beside it
	if (pasted?._tag === "Layers") {
		return pasted
	}
	const picture = yield* pictureIn(items)
	return picture === null ? (pasted ?? OWN) : yield* measured(picture)
})

/** Reads the clipboard for the menu's Paste. */
export const ReadClipboard = AppCommand.make("whiteboard/ReadClipboard", { args: {} }, () =>
	read.pipe(
		Effect.orElseSucceed(() => OWN),
		Effect.map((what) => BoardMessage.ReadClipboard({ what })),
	),
)
