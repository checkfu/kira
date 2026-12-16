import { placeBetween } from "@kira/board/Body"
import type { CanvasChange } from "@kira/board/Designs"
import type { FlatEntry, MenuEvents } from "../ui/uicontext/components/Menu.core.ts"
import { copiesOf } from "./Copies.ts"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { byPlace } from "./Layers.ts"
import type { Layer, Where } from "./Stage.ts"

// A design's pages as its list changes them: put in another order, copied whole, named and taken
// away. Plain functions of the pages, and the menu a page's row opens.

type Change = typeof CanvasChange.Type
interface Page {
	readonly id: string
	readonly name: string
	readonly place: string
	readonly background?: string | undefined
	readonly guides?: string | undefined
}

const NAME_LIMIT = 256

/** A page carried onto another's row goes above it or below it; undefined where it already is. */
export const pageMoved = (
	pages: ReadonlyArray<Page>,
	page: string,
	over: string,
	side: "above" | "below",
): Change | undefined => {
	const order = pages.toSorted(byPlace)
	const rest = order.filter((each) => each.id !== page)
	const at = rest.findIndex((each) => each.id === over)
	const was = order.findIndex((each) => each.id === page)
	const to = side === "above" ? at : at + 1
	return at === -1 || was === -1 || to === was
		? undefined
		: {
				_tag: "SetPage",
				page,
				slot: "place",
				value: placeBetween(rest[to - 1]?.place ?? "", rest[to]?.place ?? null),
			}
}

/** The list reads top to bottom, where the layers' tree reads front to back: "after" is above. */
export const sideOf = (where: Where): "above" | "below" => (where === "after" ? "above" : "below")

/** A page's copy, and the changes that add it. */
export interface PageCopy {
	readonly page: string
	readonly changes: ReadonlyArray<Change>
}

/**
 * The changes that put a copy of a page straight after it, with all that is on it. Links between
 * the page's own frames go between the copies. `stem` begins the copies' ids, new to the design.
 */
export const pageCopied = (
	pages: ReadonlyArray<Page>,
	layers: ReadonlyArray<Layer>,
	page: Page,
	stem: string,
): PageCopy => {
	const order = pages.toSorted(byPlace)
	const next = order[order.findIndex((each) => each.id === page.id) + 1]
	const id = `page-${stem}`
	const { changes, ids } = copiesOf(
		layers,
		layers
			.filter((each) => each.page === page.id && each.parent === null && !each.deleted)
			.toSorted(byPlace)
			.map((layer) => ({ layer, spot: { home: { page: id }, place: layer.place } })),
		`copy-${stem}`,
	)
	return {
		page: id,
		changes: [
			{
				_tag: "AddPage",
				page: id,
				name: `${page.name.slice(0, NAME_LIMIT - " copy".length)} copy`,
				place: placeBetween(page.place, next?.place ?? null),
			},
			// the copy is the same color behind its layers
			...(page.background === undefined || page.background === ""
				? []
				: [
						{
							_tag: "SetPage" as const,
							page: id,
							slot: "background" as const,
							value: page.background,
						},
					]),
			// and has the same ruler guides
			...(page.guides === undefined || page.guides === ""
				? []
				: [
						{
							_tag: "SetPage" as const,
							page: id,
							slot: "guides" as const,
							value: page.guides,
						},
					]),
			...changes.map((change) =>
				change._tag === "SetLayer" && change.slot === "link"
					? { ...change, value: ids.get(change.value) ?? change.value }
					: change,
			),
		],
	}
}

/** The page to show once one is taken away: the one before it, or for the first the next. */
export const pageBeside = (pages: ReadonlyArray<Page>, page: string): string | null => {
	const order = pages.toSorted(byPlace)
	const at = order.findIndex((each) => each.id === page)
	return order[at === 0 ? 1 : at - 1]?.id ?? null
}

// ---- The menu of a page's row -----------------------------------------------------------------

const MENU_PAGE = "menu-page:"

/** The id a page's row opens its menu from, and the page it is the row of; null for another's id. */
export const menuPageId = (page: string) => `${MENU_PAGE}${page}`
export const pageOfMenu = (id: string | null): string | null =>
	id?.startsWith(MENU_PAGE) === true ? id.slice(MENU_PAGE.length) : null

/** A design keeps one page at least: its last is there to be renamed or copied, not deleted. */
export const pageEntries = (count: number): ReadonlyArray<FlatEntry> => [
	{ _tag: "Item", value: "Rename", label: "Rename", disabled: false, shortcut: "f2" },
	{ _tag: "Item", value: "Duplicate", label: "Duplicate", disabled: false },
	{ _tag: "Item", value: "Delete", label: "Delete", disabled: count < 2, tone: "danger" },
]

export const pageAsked = (event: typeof MenuEvents.Type, page: string) => {
	switch (event._tag === "RequestedPick" ? event.value : null) {
		case "Rename":
			return DesignPageMessage.RenamingPage({ page })
		case "Duplicate":
			return DesignPageMessage.DuplicatedPage({ page })
		case "Delete":
			return DesignPageMessage.RemovedPage({ page })
		default:
			return undefined
	}
}
