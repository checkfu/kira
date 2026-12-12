import { Option } from "effect"
import { CARD, soleLink } from "./DocCards.ts"
import type { Chosen } from "./FilterBar.ts"
import { chosenOf, narrows } from "./ListAddress.ts"
import { AppRoute } from "./routes.ts"
import type { Block } from "./ui/uicontext/components/Blocks.ts"

// A live list in a doc: a line that is nothing but a link to one of this workspace's issue lists,
// filtered, is drawn as that list as it is now, read as whoever is reading the doc. The doc keeps
// the line, never a row; the filter is read from the address the way the list page reads it.

/** What a list's address asks for: which list, whose project, and what is chosen. */
export interface ListAsked {
	readonly list: "all" | "mine"
	readonly project: string | null
	readonly chosen: Chosen
}

/**
 * The list an address is, when it is one of this workspace's issue lists with a filter: a path of
 * this app or a whole address on `origin`. A list with no filter, or any other address, is a link.
 */
export const listOf = (href: string, origin: string): ListAsked | undefined => {
	const trimmed = href.trim()
	const path = trimmed.startsWith(`${origin}/`) ? trimmed.slice(origin.length) : trimmed
	if (!path.startsWith("/") || path.startsWith("//")) {
		return undefined
	}
	const route = Option.getOrUndefined(AppRoute.parse(path))
	if (route === undefined) {
		return undefined
	}
	const asked: ListAsked | undefined =
		route._tag === "Issues"
			? { list: "all", project: null, chosen: chosenOf(route.search) }
			: route._tag === "MyIssues"
				? { list: "mine", project: null, chosen: chosenOf(route.search) }
				: route._tag === "ProjectIssues"
					? { list: "all", project: route.params.id, chosen: chosenOf(route.search) }
					: undefined
	return asked !== undefined && narrows(asked.chosen) ? asked : undefined
}

/** One live list in a doc: its block, the line's words and address, and what it asks for. */
export interface DocView extends ListAsked {
	readonly block: string
	readonly label: string
	readonly href: string
}

/** The live lists a doc's lines ask for, in the order they come. */
export const viewsIn = (blocks: ReadonlyArray<Block>, origin: string): ReadonlyArray<DocView> =>
	blocks.flatMap((block) => {
		const link = soleLink(block)
		const asked = link === undefined ? undefined : listOf(link.href, origin)
		return link === undefined || asked === undefined
			? []
			: [{ ...asked, block: block.id, label: link.label, href: link.href }]
	})

/**
 * The blocks to draw: each line that is a filtered list's link becomes the editor's database
 * block, which the page draws the list over. The block keeps the line's words, for `withoutCards`.
 */
export const withViews = (blocks: ReadonlyArray<Block>, origin: string): ReadonlyArray<Block> => {
	const views = new Set(viewsIn(blocks, origin).map((view) => view.block))
	return blocks.map((block): Block => {
		const link = views.has(block.id) ? soleLink(block) : undefined
		return link === undefined
			? block
			: {
					...block,
					type: "database",
					content: [],
					embed: { kind: "View", id: `${CARD}${link.label}`, title: link.label, href: link.href },
				}
	})
}
