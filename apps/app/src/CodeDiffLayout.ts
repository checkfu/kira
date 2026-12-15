import { Effect, Schema } from "effect"
import { Mount } from "effect/ui"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"

// How a person reads a change: in one column, or the old text beside the new. Kept in this
// browser, for every session opened in it.

export const DiffLayout = Schema.Literals(["unified", "split"])
export type DiffLayout = typeof DiffLayout.Type

/** Side by side, until its reader says otherwise: the diff shows one column where two do not fit. */
export const FIRST_LAYOUT: DiffLayout = "split"

/** The two, as a switch offers them. */
export const DIFF_LAYOUTS: ReadonlyArray<{ readonly value: DiffLayout; readonly label: string }> = [
	{ value: "unified", label: "Unified" },
	{ value: "split", label: "Split" },
]

const LAYOUT: KeptValue<DiffLayout, DiffLayout> = {
	key: "code-diff-layout",
	where: "browser",
	as: DiffLayout,
	otherwise: FIRST_LAYOUT,
}

/** A kept word as a layout: the first one for anything else. */
export const layoutNamed = (kept: string | null): DiffLayout =>
	DIFF_LAYOUTS.find((each) => each.value === kept)?.value ?? FIRST_LAYOUT

/** Reads what this person chose before. */
export const ReadDiffLayout = Mount.make("CodeDiffLayout.Read", {}, () =>
	Effect.flatMap(Effect.service(Kept), (store) => store.read(LAYOUT)),
)

/** Keeps it for the next change they read. */
export class KeepDiffLayout extends AppCommand.Service<KeepDiffLayout>()("code/KeepDiffLayout", {
	args: { layout: DiffLayout },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ layout }) =>
					store.keep(LAYOUT, layout),
		),
	)
}
