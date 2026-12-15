import { Command } from "effect/ui"
import { Effect, Schema } from "effect"

/** Opens a page of this site in a new browser tab, as a middle click on its link does. */
export class OpenTab extends Command.Service<OpenTab>()("kira/OpenTab", {
	args: { href: Schema.String },
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(({ href }) =>
			Effect.sync(() => {
				window.open(href, "_blank", "noopener")
			}),
		),
	)
}
