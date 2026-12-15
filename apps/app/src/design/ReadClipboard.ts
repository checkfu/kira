import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { heldPictures, pastedHtml, pastesPictures } from "./Pictures.ts"

// The menu's Paste. The paste key is given the clipboard by the browser; a menu has to ask for it,
// and the browser may ask the person first, or refuse.

/** What the clipboard holds that a design takes. */
export const Clipped = UiSchema.TaggedEnum({
	Html: { html: Schema.String },
	Pictures: { pictures: Schema.Array(Schema.instanceOf(globalThis.File)) },
	/** nothing a design takes */
	Nothing: {},
	/** the browser would not say */
	Refused: {},
})
export type Clipped = typeof Clipped.Type

/** Why a read of the clipboard fails: the browser, or the person it asked, would not. */
const refused = () => "refused" as const

const textOf = (items: ReadonlyArray<ClipboardItem>, type: string) => {
	const item = items.find((each) => each.types.includes(type))
	return item === undefined
		? Effect.succeed("")
		: Effect.tryPromise({
				try: () => item.getType(type).then((blob) => blob.text()),
				catch: refused,
			})
}

const picturesIn = (items: ReadonlyArray<ClipboardItem>) =>
	Effect.forEach(
		items.flatMap((item) => {
			const type = item.types.find((each) => each.startsWith("image/"))
			return type === undefined ? [] : [{ item, type }]
		}),
		({ item, type }) =>
			Effect.tryPromise({
				try: () => item.getType(type).then((blob) => new File([blob], "Picture", { type })),
				catch: refused,
			}),
	)

const read = Effect.gen(function* () {
	const items = yield* Effect.tryPromise({
		try: () => navigator.clipboard.read(),
		catch: refused,
	})
	const plain = yield* textOf(items, "text/plain")
	const rich = yield* textOf(items, "text/html")
	const pictures = pastesPictures({ plain, rich }) ? heldPictures(yield* picturesIn(items)) : []
	const html = pastedHtml({ plain, rich })
	return pictures.length > 0
		? Clipped.Pictures({ pictures: [...pictures] })
		: html === ""
			? Clipped.Nothing()
			: Clipped.Html({ html })
})

/** Reads the clipboard's plain words, whatever is in them; null when the browser would not say. */
export const ReadWords = AppCommand.make("design/ReadWords", {}, () =>
	Effect.tryPromise({ try: () => navigator.clipboard.readText(), catch: refused }).pipe(
		Effect.orElseSucceed(() => null),
	),
)

/** Reads the clipboard, as the paste key is given it. */
export const ReadClipboard = AppCommand.make("design/ReadClipboard", {}, () =>
	read.pipe(Effect.orElseSucceed(() => Clipped.Refused())),
)
