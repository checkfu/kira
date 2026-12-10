import { Command } from "effect/ui"
import { Effect, Schema } from "effect"

export const CopySettled = Schema.TaggedStruct("CopySettled", {
	title: Schema.String,
	copied: Schema.Boolean,
})

export class CopyText extends Command.Service<CopyText>()("kira/CopyText", {
	args: { text: Schema.String, title: Schema.String },
	success: CopySettled,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(({ text, title }) =>
			Effect.tryPromise({
				try: () => navigator.clipboard.writeText(text),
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
