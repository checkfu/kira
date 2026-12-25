import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"

export const Width = Schema.Literals(["fit", "phone", "tablet", "desktop"])
export type Width = typeof Width.Type

/** What a session's preview shows. */
export const Looked = Schema.Struct({
	/** the port picked; null for the first the app answers on */
	port: Schema.NullOr(Schema.Int),
	/** the paths opened from the bar, oldest first, and which of them is shown */
	trail: Schema.NonEmptyArray(Schema.String),
	at: Schema.Int,
	width: Width,
	/** from localhost, though kira could show it from anywhere */
	here: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type Looked = typeof Looked.Type

export const keptFor = (id: string): KeptValue<Looked, null> => ({
	key: `session-preview:${id}`,
	where: "tab",
	as: Schema.fromJsonString(Looked),
	otherwise: null,
})

/** Keeps what a session's preview shows, while its tab is open. */
export class KeepPreview extends AppCommand.Service<KeepPreview>()("kira/KeepPreview", {
	args: { id: Schema.String, looked: Looked },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ id, looked }) =>
					store.keep(keptFor(id), looked),
		),
	)
}
