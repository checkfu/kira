import { Option, Schema } from "effect"
import { refusal } from "./Refused.ts"
import type { Shape } from "./Whiteboards.ts"

/**
 * How a shape an agent draws looks: the choices the whiteboard's style panel gives a person, by
 * plain names, and how each is kept in the fields the screen draws from (style.ts and Sketch.ts in
 * the app, which this package cannot import).
 */

/** How round the whiteboard's round corners are. */
export const ROUND = 32

/** The fonts the whiteboard writes in. */
const FONTS = {
	hand: '"Comic Neue", "Chalkboard SE", "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive',
	normal: '"Nunito Variable", Nunito, Inter, ui-sans-serif, system-ui, sans-serif',
	code: '"Comic Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace',
} as const

/** What an arrow can end in: `dot` is a filled circle, and from `one` on they say how many. */
const Head = Schema.Literals([
	"none",
	"arrow",
	"triangle",
	"triangle-outline",
	"dot",
	"circle-outline",
	"diamond",
	"diamond-outline",
	"bar",
	"one",
	"many",
	"one-or-many",
	"exactly-one",
	"zero-or-one",
	"zero-or-many",
])

/** The looks an agent may give a shape. */
export const look = {
	strokeWidth: Schema.optional(
		Schema.Finite.check(Schema.isBetween({ minimum: 0.5, maximum: 16 })).annotate({
			description: "How thick its line is: 1 thin, 2 bold (what a new shape has), 4 extra bold",
		}),
	),
	dash: Schema.optional(Schema.Literals(["solid", "dashed", "dotted"])),
	fillStyle: Schema.optional(
		Schema.Literals(["solid", "hachure", "cross-hatch"]).annotate({
			description: "How fill is drawn: solid, slanted lines, or crossed lines",
		}),
	),
	roughness: Schema.optional(
		Schema.Literals([0, 1, 2]).annotate({
			description: "How much the hand wobbles: 0 ruled, 1 drawn by hand (a new shape's), 2 wild",
		}),
	),
	corners: Schema.optional(
		Schema.Literals(["round", "sharp"]).annotate({
			description: "A rect's or a diamond's. A new one's are round",
		}),
	),
	route: Schema.optional(
		Schema.Literals(["straight", "curved", "elbow"]).annotate({
			description: "How a line or an arrow runs between its places. An elbow turns only squarely",
		}),
	),
	startHead: Schema.optional(
		Head.annotate({
			description:
				"An arrow's start. none when new. dot is a filled circle; one to zero-or-many say how many, between tables",
		}),
	),
	endHead: Schema.optional(Head.annotate({ description: "An arrow's end. arrow when new" })),
	font: Schema.optional(
		Schema.Literals(["hand", "normal", "code"]).annotate({
			description: "What its words are written in. hand when new",
		}),
	),
	fontSize: Schema.optional(
		Schema.Finite.check(Schema.isBetween({ minimum: 8, maximum: 200 })).annotate({
			description: "How large its words are: 16, 20, 28 and 36 are what a person picks from",
		}),
	),
	align: Schema.optional(
		Schema.Literals(["left", "center", "right"]).annotate({
			description: "Where the lines of a text, or of a label inside a shape, sit",
		}),
	),
	opacity: Schema.optional(
		Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })).annotate({
			description: "0 unseen, 1 solid",
		}),
	),
	rotation: Schema.optional(
		Schema.Finite.check(Schema.isBetween({ minimum: -360, maximum: 360 })).annotate({
			description: "Degrees it is turned about its middle, clockwise. Not for a line or an arrow",
		}),
	),
}
const Look = Schema.Struct(look)
export type Look = typeof Look.Type

const OUTLINED = ["rect", "ellipse", "diamond"]
const CONNECTORS = ["line", "arrow"]
const WORDED = ["text", "sticky"]

/** The kinds each look is for: given to another, it is refused, since nothing would show. */
const FITS: Readonly<Record<keyof Look, ReadonlyArray<string>>> = {
	strokeWidth: [...OUTLINED, ...CONNECTORS],
	dash: [...OUTLINED, ...CONNECTORS],
	fillStyle: [...OUTLINED, "line"],
	roughness: [...OUTLINED, ...CONNECTORS],
	corners: ["rect", "diamond"],
	route: CONNECTORS,
	startHead: ["arrow"],
	endHead: ["arrow"],
	font: [...OUTLINED, ...CONNECTORS, ...WORDED],
	fontSize: [...OUTLINED, ...CONNECTORS, ...WORDED],
	align: [...OUTLINED, "text"],
	opacity: [...OUTLINED, ...CONNECTORS, ...WORDED],
	rotation: [...OUTLINED, ...WORDED],
}

const LOOKS = Object.keys(FITS).filter((each): each is keyof Look => each in FITS)

/** The look as the screen keeps it, without its words' (`handOf`). */
export const lookFromDoor = (kind: string, given: Look): Shape => {
	const stray = LOOKS.find((field) => given[field] !== undefined && !FITS[field].includes(kind))
	if (stray !== undefined) {
		throw refusal("BadInput", `${stray} is not for a ${kind}: it is for ${FITS[stray].join(", ")}.`)
	}
	const { corners, font: _font, fontSize: _size, align: _align, ...kept } = given
	return {
		...Object.fromEntries(
			LOOKS.flatMap((field) =>
				field in kept && given[field] !== undefined ? [[field, given[field]]] : [],
			),
		),
		...(corners === undefined ? {} : { radius: corners === "round" ? ROUND : 0 }),
	}
}

/** How words are written, as the screen keeps it. */
export interface Hand {
	readonly family?: string
	readonly size?: number
	readonly align?: string
}

/** What is said of how a shape's words are written, or undefined when nothing is. */
export const handOf = ({ font, fontSize, align }: Look): Hand | undefined =>
	font === undefined && fontSize === undefined && align === undefined
		? undefined
		: {
				...(font === undefined ? {} : { family: FONTS[font] }),
				...(fontSize === undefined ? {} : { size: fontSize }),
				...(align === undefined ? {} : { align }),
			}

/** The whiteboard's own hand, at a size. */
export const handAt = (size: number, lineHeight: number) => ({
	family: FONTS.hand,
	size,
	weight: 400,
	lineHeight,
	letterSpacing: 0,
	align: "left",
})

const readFont = Schema.decodeUnknownOption(
	Schema.Struct({ size: Schema.Finite, lineHeight: Schema.Finite }),
)

/** How large a kept shape's words are, and how far apart its lines sit. */
export const sizeOf = (shape: Shape, otherwise: { size: number; lineHeight: number }) =>
	Option.getOrElse(readFont(shape["font"]), () => otherwise)
