import { Schema } from "effect"

// The kit's empty-state drawings, on any host: quiet line art on a 120 by 80 grid, each shape in a
// tone the theme colors: `outline` strokes, `surface` fills, the accent's fill or stroke, and a mark
// drawn on the accent. The browser draws them in EmptyArt.ts, the phone in native/EmptyArt.ts.

export type EmptyArtTone = "outline" | "surface" | "accent" | "accentLine" | "onAccent"

export interface EmptyArtShape {
	readonly d: string
	readonly tone: EmptyArtTone
}

export const EMPTY_ART_GRID = { width: 120, height: 80 } as const

const both = (d: string): ReadonlyArray<EmptyArtShape> => [
	{ d, tone: "surface" },
	{ d, tone: "outline" },
]
const card = (x: number, y: number, w: number, h: number) =>
	`M${x + 4} ${y} H${x + w - 4} Q${x + w} ${y} ${x + w} ${y + 4} V${y + h - 4} Q${x + w} ${y + h} ${x + w - 4} ${y + h} H${x + 4} Q${x} ${y + h} ${x} ${y + h - 4} V${y + 4} Q${x} ${y} ${x + 4} ${y} Z`
const circle = (cx: number, cy: number, r: number) =>
	`M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`

export const emptyArt = {
	/** an inbox with nothing new: a tray, a card dropping in */
	tray: [
		...both("M46 8 H74 Q77 8 77 11 V36 H43 V11 Q43 8 46 8 Z"),
		{ d: "M49 16 H71", tone: "accentLine" },
		{ d: "M49 23 H64", tone: "outline" },
		...both("M18 46 L30 26 H90 L102 46 V62 Q102 66 98 66 H22 Q18 66 18 62 Z"),
		{
			d: "M18 46 H42 Q46 46 46 50 Q46 54 50 54 H70 Q74 54 74 50 Q74 46 78 46 H102",
			tone: "outline",
		},
	],
	/** saved views: cards stacked */
	views: [
		...both(card(38, 10, 60, 40)),
		...both(card(30, 20, 60, 40)),
		...both(card(22, 30, 60, 40)),
		{ d: "M30 41 H50", tone: "accentLine" },
		{ d: "M30 49 H70 M30 57 H60", tone: "outline" },
	],
	/** work by status: four rings filling up */
	statuses: [
		{ d: circle(44, 24, 10), tone: "outline" },
		{ d: "M76 14 A10 10 0 0 1 76 34 Z", tone: "accent" },
		{ d: circle(76, 24, 10), tone: "outline" },
		{ d: "M44 46 A10 10 0 1 1 34 56 L44 56 Z", tone: "accent" },
		{ d: circle(44, 56, 10), tone: "outline" },
		{ d: circle(76, 56, 10), tone: "accent" },
		{ d: "M71.5 56.5 L74.5 59.5 L80.5 52.5", tone: "onAccent" },
	],
	/** drafts: a page and a pencil */
	drafts: [
		...both("M36 10 H72 L86 24 V66 Q86 70 82 70 H36 Q32 70 32 66 V14 Q32 10 36 10 Z"),
		{ d: "M72 10 V20 Q72 24 76 24 H86", tone: "outline" },
		{ d: "M40 34 H74 M40 42 H70 M40 50 H56", tone: "outline" },
		{ d: "M78 62 L96 44 L102 50 L84 68 L76 70 Z", tone: "accent" },
		{ d: "M78 62 L96 44 L102 50 L84 68 L76 70 Z M92 48 L98 54", tone: "accentLine" },
	],
	/** documents: two pages side by side */
	docs: [
		...both(card(16, 14, 42, 54)),
		...both(card(62, 14, 42, 54)),
		{ d: "M23 23 H37 M69 23 H83", tone: "accentLine" },
		{ d: "M23 33 H51 M23 40 H47 M23 47 H51 M69 33 H97 M69 40 H91", tone: "outline" },
	],
	/** a board to draw on: a box and a note joined by an arrow, and a stroke */
	board: [
		...both(card(12, 8, 96, 64)),
		...both(card(22, 20, 30, 22)),
		{ d: "M54 31 H70 M66 27 L70 31 L66 35", tone: "accentLine" },
		{ d: card(74, 18, 24, 26), tone: "accent" },
		{ d: "M79 26 H93 M79 32 H89", tone: "onAccent" },
		{ d: "M24 60 Q32 50 40 58 T56 56", tone: "outline" },
	],
	/** a design: a frame on a canvas, a heading and a button in it */
	canvas: [
		...both(card(28, 8, 64, 64)),
		{ d: "M28 18 H92", tone: "outline" },
		{ d: "M36 28 H70", tone: "accentLine" },
		{ d: "M36 36 H80 M36 43 H74", tone: "outline" },
		{ d: card(36, 52, 22, 10), tone: "accent" },
	],
	/** reviews: changes poured into a funnel, one coming out approved */
	review: [
		...both(
			"M26 10 H94 Q97 10 95 13 L70 40 V58 Q70 61 67 62 L55 67 Q52 68 52 65 V40 L25 13 Q23 10 26 10 Z",
		),
		{ d: "M38 18 H62", tone: "accentLine" },
		{ d: "M66 18 H82 M46 26 H74 M54 33 H66", tone: "outline" },
		{ d: circle(86, 60, 10), tone: "accent" },
		{ d: "M81.5 60.5 L84.5 63.5 L90.5 56.5", tone: "onAccent" },
	],
} as const satisfies Record<string, ReadonlyArray<EmptyArtShape>>

export type EmptyArtName = keyof typeof emptyArt

/** The drawings by name, for a piece's props: `art: Schema.optional(EmptyArtName)`. */
export const EmptyArtName = /* @__PURE__ */ Schema.Literals([
	"tray",
	"views",
	"statuses",
	"drafts",
	"docs",
	"review",
] as const satisfies ReadonlyArray<keyof typeof emptyArt>)
