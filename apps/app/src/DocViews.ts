import { CHART_BLOCK, chartAsked } from "@kira/board/Questions"
import type { Question } from "@kira/board/Questions"
import { Option } from "effect"
import { soleLink } from "./DocCards.ts"
import type { Chosen } from "./FilterBar.ts"
import { chosenOf, narrows } from "./ListAddress.ts"
import { AppRoute } from "./routes.ts"
import type { MineTab } from "@kira/board/Views"
import { CARD } from "./ui/uicontext/components/Blocks.ts"
import type { Block } from "./ui/uicontext/components/Blocks.ts"

// A live list in a doc: a line that is nothing but a link to one of this workspace's issue lists,
// filtered, or to a saved view, is drawn as that list as it is now, read as whoever is reading the
// doc. The doc keeps the line, never a row; the filter is read from the address the way the list
// page reads it, or for a saved view from the view itself, so changing the view changes the doc.
// A line that is a link to a table is drawn as the first rows of the view it names, read when drawn.

/** What a list's address asks for: which list, whose project, and what is chosen. */
interface ListAsked {
	readonly list: "all" | MineTab
	readonly project: string | null
	readonly chosen: Chosen
	/** a saved view's id: then what it asks for is the view's, read when drawn */
	readonly saved: string | null
	/** a table's id: then the line is drawn as the table's rows, not a list of issues */
	readonly table: string | null
	/** the table's view its address names; null for its first */
	readonly tableView: string | null
}

/**
 * The list an address is, when it is one of this workspace's issue lists with a filter, or a saved
 * view: a path of this app or a whole address on `origin`. A list with no filter, or any other
 * address, is a link.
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
	if (route._tag === "View") {
		return {
			list: "all",
			project: null,
			chosen: chosenOf({}),
			saved: route.params.id,
			table: null,
			tableView: null,
		}
	}
	if (route._tag === "Table") {
		return {
			list: "all",
			project: null,
			chosen: chosenOf({}),
			saved: null,
			table: route.params.id,
			tableView: route.search.view ?? null,
		}
	}
	const asked: ListAsked | undefined =
		route._tag === "Issues"
			? {
					list: "all",
					project: null,
					chosen: chosenOf(route.search),
					saved: null,
					table: null,
					tableView: null,
				}
			: route._tag === "MyIssues"
				? {
						list: route.search.tab ?? "assigned",
						project: null,
						chosen: chosenOf(route.search),
						saved: null,
						table: null,
						tableView: null,
					}
				: route._tag === "ProjectIssues"
					? {
							list: "all",
							project: route.params.id,
							chosen: chosenOf(route.search),
							saved: null,
							table: null,
							tableView: null,
						}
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

/** A live chart in a doc: its block, and what the block's text asks for. */
interface DocChart {
	readonly block: string
	readonly title: string
	readonly question: Question
}

const chartOf = (block: Block): DocChart | undefined => {
	const [only, ...more] = block.content
	return block.type === "code" &&
		block.language === CHART_BLOCK &&
		only !== undefined &&
		more.length === 0
		? Option.getOrUndefined(
				Option.map(chartAsked(only.text), (chart) => ({ block: block.id, ...chart })),
			)
		: undefined
}

/**
 * The live charts a doc's `kira-chart` code blocks ask for, but for the one being read or written as
 * text. One that can't be read stays the code it is.
 */
export const chartsIn = (
	blocks: ReadonlyArray<Block>,
	asText: string | null,
): ReadonlyArray<DocChart> =>
	blocks.flatMap((block) => (block.id === asText ? [] : (chartOf(block) ?? [])))

/** The blocks to draw, each such chart's a space the page draws it over; its text is kept as `withViews` keeps a line's. */
export const withCharts = (
	blocks: ReadonlyArray<Block>,
	asText: string | null,
): ReadonlyArray<Block> =>
	blocks.map((block): Block => {
		const chart = block.id === asText ? undefined : chartOf(block)
		return chart === undefined
			? block
			: {
					...block,
					type: "database",
					content: [],
					embed: {
						kind: "Chart",
						id: `${CARD}${block.content.map((run) => run.text).join("")}`,
						title: chart.title,
					},
				}
	})
