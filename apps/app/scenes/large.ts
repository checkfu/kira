import { placeBetween } from "@kira/board/Body"
import { FIRST_PAGE } from "@kira/board/CanvasStore"
import { CANVAS_OPS } from "@kira/board/Designs"
import type { CanvasChange } from "@kira/board/Designs"
import { bea } from "./scene.ts"
import type { Scene } from "./scene.ts"

// Designs of thousands of drawn layers, to measure the editor by (tools/DesignSpeed.ts). They are
// made of edits: a design written as HTML stops at 2,000 elements.

type Change = typeof CanvasChange.Type
type Home = { readonly page: string } | { readonly parent: string }
type Styles = Readonly<Record<string, string>>

/** The component a team repeats, and what it draws in each instance: itself and nine in it. */
const PERSON = "person"
const PERSON_DRAWS = 10
/** The component the screens repeat: itself, and instances of the other. */
const TEAM = "team"
const TEAM_HOLDS = 5
const TEAM_DRAWS = 1 + TEAM_HOLDS * PERSON_DRAWS

const layer = (
	id: string,
	kind: "frame" | "text",
	home: Home,
	place: string,
	name: string,
	styles: Styles,
	content?: string,
): Change => ({
	_tag: "AddLayer",
	layer: id,
	kind,
	home,
	place,
	name,
	styles,
	...(content === undefined ? {} : { content }),
})

const column = (gap: number): Styles => ({
	display: "flex",
	"flex-direction": "column",
	"row-gap": `${gap}px`,
})
const sides = (names: ReadonlyArray<string>, size: number): Styles =>
	Object.fromEntries(names.map((name) => [name, `${size}px`]))
const padded = (size: number) =>
	sides(["padding-top", "padding-right", "padding-bottom", "padding-left"], size)
const rounded = (size: number) =>
	sides(
		["top-left", "top-right", "bottom-right", "bottom-left"].map((each) => `border-${each}-radius`),
		size,
	)
const words = (size: number, color = "#18181b"): Styles => ({ "font-size": `${size}px`, color })

const instance = (id: string, home: Home, place: string, of: string): ReadonlyArray<Change> => [
	layer(id, "frame", home, place, "", {}),
	{ _tag: "SetLayer", layer: id, slot: "master", value: of },
]

const components: ReadonlyArray<Change> = [
	layer(PERSON, "frame", { page: FIRST_PAGE }, "a", "Person", {
		display: "flex",
		"align-items": "center",
		"column-gap": "12px",
		...padded(8),
		width: "360px",
		left: "0px",
		top: "-200px",
	}),
	{ _tag: "SetLayer", layer: PERSON, slot: "component", value: "1" },
	layer("face", "frame", { parent: PERSON }, "a", "Face", {
		width: "32px",
		height: "32px",
		...rounded(16),
		"background-color": "#c7d2fe",
		"flex-shrink": "0",
	}),
	layer("who", "frame", { parent: PERSON }, "b", "Who", { ...column(2), "flex-grow": "1" }),
	layer("name", "text", { parent: "who" }, "a", "Name", words(14), "Ada Byron"),
	layer("role", "text", { parent: "who" }, "b", "Role", words(12, "#71717a"), "Engineer"),
	layer("mark", "frame", { parent: PERSON }, "c", "Mark", {
		display: "flex",
		"align-items": "center",
		"column-gap": "4px",
		...padded(4),
		...rounded(6),
		"background-color": "#ecfdf5",
	}),
	layer("dot", "frame", { parent: "mark" }, "a", "Dot", {
		width: "6px",
		height: "6px",
		...rounded(3),
		"background-color": "#10b981",
	}),
	layer("state", "text", { parent: "mark" }, "b", "State", words(11, "#047857"), "Active"),
	layer("more", "frame", { parent: PERSON }, "d", "More", { display: "flex" }),
	layer("open", "text", { parent: "more" }, "a", "Open", words(12, "#2563eb"), "Open"),
	layer(TEAM, "frame", { page: FIRST_PAGE }, "aa", "Team", {
		...column(4),
		width: "360px",
		left: "480px",
		top: "-400px",
	}),
	{ _tag: "SetLayer", layer: TEAM, slot: "component", value: "1" },
	...Array.from({ length: TEAM_HOLDS }, (_, nth) =>
		instance(`member${nth}`, { parent: TEAM }, `a${nth + 1}`, PERSON),
	).flat(),
]

/** What one screen draws: itself, its title, its cards of six and its teams. */
const CARDS = 5
const CARD_DRAWS = 6
const drawnBy = (teams: number) => 2 + CARDS * CARD_DRAWS + teams * TEAM_DRAWS

const COLUMNS = 12

const screen = (at: number, teams: number): ReadonlyArray<Change> => {
	const id = `s${at}`
	let last = ""
	const next = () => (last = placeBetween(last, null))
	return [
		layer(
			id,
			"frame",
			{ page: FIRST_PAGE },
			`b${String(at).padStart(4, "0")}`,
			`Screen ${at + 1}`,
			{
				...column(12),
				...padded(24),
				width: "408px",
				left: `${(at % COLUMNS) * 480}px`,
				top: `${Math.floor(at / COLUMNS) * (700 + teams * 280)}px`,
				"background-color": "#ffffff",
			},
		),
		layer(`${id}t`, "text", { parent: id }, next(), "Title", words(24), `Team ${at + 1}`),
		...Array.from({ length: CARDS }, (_, nth) => nth).flatMap((nth) => {
			const card = `${id}c${nth}`
			return [
				layer(card, "frame", { parent: id }, next(), `Card ${nth + 1}`, {
					...column(8),
					...padded(12),
					...rounded(8),
					"background-color": "#f4f4f5",
				}),
				layer(`${card}h`, "text", { parent: card }, "a", "Heading", words(16), `Goal ${nth + 1}`),
				layer(
					`${card}p`,
					"text",
					{ parent: card },
					"b",
					"Words",
					words(13),
					"Two things are left.",
				),
				layer(`${card}f`, "frame", { parent: card }, "c", "Foot", { display: "flex" }),
				layer(`${card}b`, "frame", { parent: `${card}f` }, "a", "Button", {
					...padded(6),
					...rounded(6),
					"background-color": "#2563eb",
				}),
				layer(
					`${card}w`,
					"text",
					{ parent: `${card}b` },
					"a",
					"Label",
					words(12, "#ffffff"),
					"Open",
				),
			]
		}),
		...Array.from({ length: teams }, (_, nth) =>
			instance(`${id}p${nth}`, { parent: id }, next(), TEAM),
		).flat(),
	]
}

/** A design that draws about so many layers, on screens that each repeat so many teams. */
const large = (drawn: number, teams: number): Scene => {
	const id = `look_design_large_${drawn}`
	const screens = Math.floor((drawn - PERSON_DRAWS - TEAM_DRAWS) / drawnBy(teams))
	return {
		path: `/design/${id}`,
		ready: "[data-plane] [data-layer]",
		seed: (board) => {
			board.docs.create({ id, kind: "design", title: `${drawn} layers` }, bea(1), id)
			const changes = [
				...components,
				...Array.from({ length: screens }, (_, at) => at).flatMap((at) => screen(at, teams)),
			]
			for (let from = 0; from < changes.length; from += CANVAS_OPS) {
				const part = changes.slice(from, from + CANVAS_OPS)
				const { outcomes } = board.designs.edit(
					id,
					0,
					part.map((change, at) => ({ id: `${id}-${from + at}`, ...change })),
					bea(2),
				)
				if (outcomes.some((each) => each !== "applied")) {
					throw new Error(`The large design was not made: ${outcomes.join(" ").slice(0, 200)}`)
				}
			}
		},
	}
}

export const large2000 = large(2_000, 2)
export const large8000 = large(8_000, 2)
/** Just under what a design may draw, most of it by instances */
export const large19000 = large(19_000, 8)
