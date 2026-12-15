import { Command } from "effect/ui"
import { Effect, Schema } from "effect"

export const CopySettled = Schema.TaggedStruct("CopySettled", {
	title: Schema.String,
	copied: Schema.Boolean,
})

export class CopyText extends Command.Service<CopyText>()("kira/CopyText", {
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
					onFailure: () =>
						CopySettled.make({ title: "Couldn't copy to the clipboard", copied: false }),
				}),
			),
		),
	)
}
