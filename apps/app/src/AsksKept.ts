import { Mount } from "effect/ui"
import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"

/**
 * Whether a session on the host asks first, as its person left it: never chosen, so it does (a
 * person's first session waits for their yes), or chosen on or off, kept for their next ones.
 */
export const AsksChoice = Schema.Union([
	Schema.TaggedStruct("NeverChosen", {}),
	Schema.TaggedStruct("Chosen", { on: Schema.Boolean }),
])
export type AsksChoice = typeof AsksChoice.Type

/** The choice as this browser keeps it: a word, none for a person who never chose. */
const ASKS: KeptValue<"on" | "off", null> = {
	key: "code-asks-first",
	where: "browser",
	as: Schema.Literals(["on", "off"]),
	otherwise: null,
}

/** Reads what this person chose before, if they ever did. */
export const ReadAsks = Mount.make("CodeStart.ReadAsks", {}, () =>
	Effect.service(Kept).pipe(
		Effect.flatMap((store) => store.read(ASKS)),
		Effect.map((kept): AsksChoice =>
			kept === null ? { _tag: "NeverChosen" } : { _tag: "Chosen", on: kept === "on" },
		),
	),
)

/** Keeps the choice for this person's next sessions. */
export class KeepAsks extends AppCommand.Service<KeepAsks>()("code/KeepAsks", {
	args: { on: Schema.Boolean },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ on }) =>
					store.keep(ASKS, on ? "on" : "off"),
		),
	)
}
