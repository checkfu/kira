import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"

export const CopySettled = Schema.TaggedStruct("CopySettled", {
	title: Schema.String,
	copied: Schema.Boolean,
})

/** What the toast of any copy says when the browser would not. */
export const NOT_COPIED = "Couldn't copy to the clipboard"

/** What a copied link's toast says, wherever it was copied: whose link it is. */
export const linkCopied = (of: string): string => `Copied the link to ${of}`

export class CopyText extends AppCommand.Service<CopyText>()("kira/CopyText", {
	args: {
		text: Schema.String,
		title: Schema.String,
		/** the text is a path on this site: its whole address is what's copied */
		here: Schema.optional(Schema.Boolean),
		/** the page now, at this #hash: its whole address, then, is what's copied (the text is not used) */
		atHash: Schema.optional(Schema.String),
	},
	success: CopySettled,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(({ text, title, here, atHash }) =>
			Effect.tryPromise({
				try: () =>
					navigator.clipboard.writeText(
						atHash !== undefined
							? `${location.origin}${location.pathname}${location.search}${atHash}`
							: here === true
								? `${location.origin}${text}`
								: text,
					),
				catch: () => "clipboard refused" as const,
			}).pipe(
				Effect.match({
					onSuccess: () => CopySettled.make({ title, copied: true }),
					onFailure: () => CopySettled.make({ title: NOT_COPIED, copied: false }),
				}),
			),
		),
	)
}

// What a canvas's menu Paste reads: the browser gives the paste key its clipboard, but a menu has to
// ask for it, and the browser may ask the person first or refuse.

/** Why a read of the clipboard fails: the browser, or the person it asked, would not. */
export const refused = () => "refused" as const

/** The clipboard's items, as the browser gives them to a menu that asks. */
export const clipboardItems = Effect.tryPromise({
	try: () => navigator.clipboard.read(),
	catch: refused,
})

/** The clipboard's text of one type, or nothing when it holds none. */
export const textOf = (items: ReadonlyArray<ClipboardItem>, type: string) => {
	const item = items.find((each) => each.types.includes(type))
	return item === undefined
		? Effect.succeed("")
		: Effect.tryPromise({
				try: () => item.getType(type).then((blob) => blob.text()),
				catch: refused,
			})
}
