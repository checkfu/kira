import { Context } from "effect"

// One hand-off between two components that do not draw each other: the docs list, where someone
// presses Enter on a doc, and that doc's page, which then takes the caret in its title. A click
// leaves no mark, so focus stays where the pointer left it.

export interface OpenedByKeyShape {
	/** Enter was pressed on this doc in the list */
	readonly mark: (id: string) => void
	/** whether this doc was the one marked; asking takes the mark away, so it holds for one opening */
	readonly take: (id: string) => boolean
}

const cell = (): OpenedByKeyShape => {
	let marked: string | null = null
	return {
		mark: (id) => {
			marked = id
		},
		take: (id) => {
			const mine = marked === id
			if (mine) {
				marked = null
			}
			return mine
		},
	}
}

/** The doc last opened with Enter from the docs list, until its page asks. */
export const OpenedByKey: Context.Reference<OpenedByKeyShape> = Context.Reference<OpenedByKeyShape>(
	"kira/doc/OpenedByKey",
	{ defaultValue: cell },
)
