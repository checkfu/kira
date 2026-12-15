import { Effect, Schema } from "effect"
import { Mount } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { Kept } from "../Kept.ts"
import type { KeptValue } from "../Kept.ts"

// Whether a doc's details are open beside its text. A doc is its words, so they start closed; a
// person who opens them has them open on every doc, kept by this browser.

const DETAILS: KeptValue<"open" | "closed", "closed"> = {
	key: "doc-details",
	where: "browser",
	as: Schema.Literals(["open", "closed"]),
	otherwise: "closed",
}

/** Reads whether this person keeps the details open. */
export const ReadDetailsOpen = Mount.make("DocDetailsOpen.Read", {}, () =>
	Effect.service(Kept).pipe(
		Effect.flatMap((store) => store.read(DETAILS)),
		Effect.map((details) => details === "open"),
	),
)

/** Keeps the choice for this person's next docs. */
export class KeepDetailsOpen extends AppCommand.Service<KeepDetailsOpen>()("doc/KeepDetailsOpen", {
	args: { open: Schema.Boolean },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ open }) =>
					store.keep(DETAILS, open ? "open" : "closed"),
		),
	)
}
