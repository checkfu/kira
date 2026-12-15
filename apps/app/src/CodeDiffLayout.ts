import { Effect, Schema } from "effect"
import { Command, Mount } from "effect/ui"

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

const KEY = "code-diff-layout"

/** A kept word as a layout: the first one for anything else. */
export const layoutNamed = (kept: string | null): DiffLayout =>
	DIFF_LAYOUTS.find((each) => each.value === kept)?.value ?? FIRST_LAYOUT

/** Reads what this person chose before. A browser that refuses storage: as at first. */
export const ReadDiffLayout = Mount.make("CodeDiffLayout.Read", {}, () =>
	Effect.sync(() => {
		try {
			return layoutNamed(localStorage.getItem(KEY))
		} catch {
			return FIRST_LAYOUT
		}
	}),
)

/** Keeps it for the next change they read. */
export const KeepDiffLayout = Command.make(
	"code/KeepDiffLayout",
	{ args: { layout: DiffLayout } },
	({ layout }) =>
		Effect.sync(() => {
			try {
				localStorage.setItem(KEY, layout)
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
