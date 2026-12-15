import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"

/** Opens a page of this site in a new browser tab, as a middle click on its link does. */
export class OpenTab extends AppCommand.Service<OpenTab>()("kira/OpenTab", {
	args: { href: Schema.String },
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(({ href }) =>
			Effect.sync(() => {
				window.open(href, "_blank", "noopener")
			}),
		),
	)
}
