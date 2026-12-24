import { DARK, DEFAULT_MODE, isModeName, MODE_LIMIT, valueIn } from "@kira/board/TokenKinds"
import type { Themed } from "@kira/board/ThemeCss"
import type { Value } from "../ui/uicontext/components/canvas/Kiwi.ts"
import {
	guidOf,
	hex8,
	num,
	r2,
	rec,
	recs,
	str,
} from "../ui/uicontext/components/canvas/DesignPaste.ts"
import type { Rec } from "../ui/uicontext/components/canvas/DesignPaste.ts"
import { fontStack } from "./Fonts.ts"

// The variables in a paste of another design app's layers, as a design's tokens (LayersPaste.ts).
//
// A layer says both the value it is drawn with and the variable that gave it. It names the token
// only where the token, in the mode the layer is drawn in, comes to that same value: so what is
// pasted looks as it did, whatever the archive leaves out of its variables.

type Styles = ReadonlyArray<readonly [string, string]>

/** How a number of one of a layer's fields is written, and what its token's name starts with. */
interface Field {
	readonly prefix: string
	readonly unit: "px" | "part" | "number" | "family"
	readonly props: ReadonlyArray<string>
}

const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"]
const radius = (...corners: ReadonlyArray<string>): Field => ({
	prefix: "radius",
	unit: "px",
	props: corners.map((corner) => `border-${corner}-radius`),
})
const spacing = (...props: ReadonlyArray<string>): Field => ({
	prefix: "spacing",
	unit: "px",
	props,
})
const FIELDS: ReadonlyMap<string, Field> = new Map([
	["CORNER_RADIUS", radius(...CORNERS)],
	["RECTANGLE_TOP_LEFT_CORNER_RADIUS", radius("top-left")],
	["RECTANGLE_TOP_RIGHT_CORNER_RADIUS", radius("top-right")],
	["RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS", radius("bottom-right")],
	["RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS", radius("bottom-left")],
	["STACK_SPACING", spacing("row-gap", "column-gap")],
	["STACK_COUNTER_SPACING", spacing("row-gap", "column-gap")],
	["STACK_PADDING_TOP", spacing("padding-top")],
	["STACK_PADDING_RIGHT", spacing("padding-right")],
	["STACK_PADDING_BOTTOM", spacing("padding-bottom")],
	["STACK_PADDING_LEFT", spacing("padding-left")],
	["WIDTH", spacing("width")],
	["HEIGHT", spacing("height")],
	["OPACITY", { prefix: "opacity", unit: "part", props: ["opacity"] }],
	["FONT_SIZE", { prefix: "text", unit: "px", props: ["font-size"] }],
	["FONT_WEIGHT", { prefix: "font-weight", unit: "number", props: ["font-weight"] }],
	["FONT_FAMILY", { prefix: "font", unit: "family", props: ["font-family"] }],
	["LINE_HEIGHT", { prefix: "leading", unit: "px", props: ["line-height"] }],
	["LETTER_SPACING", { prefix: "tracking", unit: "px", props: ["letter-spacing"] }],
])

/** A guid, as itself or in an id that holds one; "" when it says none. */
const idIn = (value: Value | undefined): string => {
	const held = rec(value)
	return held === undefined ? "" : guidOf(held["guid"] ?? held)
}

/** The variable a field's data names; "" for a value of its own. */
const aliasIn = (data: Value | undefined): string =>
	idIn(rec(rec(rec(data)?.["value"])?.["alias"]) ?? undefined)

const NAME_LIMIT = 40
const hyphened = (words: string) =>
	words
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/gu, "-")
		.replaceAll(/^-+|-+$/gu, "")

interface Mode {
	readonly id: string
	/** what a design calls it; the set's own values are the default */
	readonly name: string
}

/** A set's modes by a design's names: the light one, or else the first, is the default. */
const modesIn = (set: Rec): ReadonlyArray<Mode> => {
	const all = recs(set["variableSetModes"])
		.toSorted((one, other) =>
			str(one["sortPosition"]) < str(other["sortPosition"])
				? -1
				: str(one["sortPosition"]) > str(other["sortPosition"])
					? 1
					: 0,
		)
		.map((mode) => ({ id: guidOf(mode["id"]), name: hyphened(str(mode["name"])) }))
	const first = all.find((mode) => mode.name === "light" || mode.name === DEFAULT_MODE) ?? all[0]
	return all
		.map((mode) => (mode === first ? { ...mode, name: DEFAULT_MODE } : mode))
		.filter((mode) => mode.name === DEFAULT_MODE || isModeName(mode.name))
		.slice(0, MODE_LIMIT)
}

export const readVariables = (nodes: ReadonlyArray<Rec>) => {
	const variables = new Map(
		nodes.flatMap((node) =>
			str(node["type"]) === "VARIABLE" ? [[guidOf(node["guid"]), node] as const] : [],
		),
	)
	const sets = new Map(
		nodes.flatMap((node) =>
			str(node["type"]) === "VARIABLE_SET" ? [[guidOf(node["guid"]), modesIn(node)] as const] : [],
		),
	)
	const names = new Set<string>()
	/** each token made, by the variable it was and the way its value is written */
	const made = new Map<string, Themed | undefined>()
	/** variables what is drawn is tied to, that it could not name */
	const plain = new Set<string>()

	const nameOf = (path: string, prefix: string): string => {
		const words = hyphened(path)
		const whole =
			words === prefix || words.startsWith(`${prefix}-`)
				? words
				: [prefix, words].filter((each) => each !== "").join("-")
		for (let at = 1; ; at += 1) {
			const ending = at === 1 ? "" : `-${at}`
			const name = `${whole.slice(0, NAME_LIMIT - ending.length).replace(/-+$/u, "")}${ending}`
			if (!names.has(name)) {
				names.add(name)
				return name
			}
		}
	}

	/** One of a variable's values as CSS; undefined for one that is no such value. */
	const written = (data: Value | undefined, field: Pick<Field, "prefix" | "unit">) => {
		const target = aliasIn(data)
		if (target !== "") {
			const token = tokenOf(target, field)
			return token === undefined ? undefined : `var(--${token.name})`
		}
		const value = rec(rec(data)?.["value"])
		const color = rec(value?.["colorValue"])
		if (field.prefix === "color") {
			return color === undefined ? undefined : hex8(color)
		}
		if (field.unit === "family") {
			const family = str(value?.["textValue"]).replaceAll(/["'\\;{}<>]/gu, "")
			return family === "" ? undefined : fontStack(family)
		}
		const number = num(value?.["floatValue"], Number.NaN)
		if (Number.isNaN(number)) {
			return undefined
		}
		return field.unit === "px"
			? `${r2(number)}px`
			: String(r2(field.unit === "part" ? number / 100 : number))
	}

	const tokenOf = (id: string, field: Pick<Field, "prefix" | "unit">): Themed | undefined => {
		const key = `${id} ${field.prefix === "color" ? "color" : field.unit}`
		if (made.has(key)) {
			return made.get(key)
		}
		// one that names itself, by way of others, finds none here and is no token
		made.set(key, undefined)
		const variable = variables.get(id)
		if (variable === undefined) {
			return undefined
		}
		const values = recs(rec(variable["variableDataValues"])?.["entries"])
		const said = (mode: string | undefined) =>
			values.find((entry) => mode === undefined || guidOf(entry["modeID"]) === mode)?.[
				"variableData"
			]
		const modes = sets.get(idIn(variable["variableSetID"])) ?? []
		const value = written(said(modes.find((mode) => mode.name === DEFAULT_MODE)?.id), field)
		if (value === undefined) {
			return undefined
		}
		const others = modes.flatMap((mode) => {
			const own = mode.name === DEFAULT_MODE ? undefined : written(said(mode.id), field)
			return own === undefined || own === value ? [] : [[mode.name, own] as const]
		})
		const dark = others.find(([mode]) => mode === DARK)?.[1]
		const rest = others.filter(([mode]) => mode !== DARK)
		const token: Themed = {
			name: nameOf(str(variable["name"]), field.prefix),
			value,
			...(dark !== undefined && { dark }),
			...(rest.length > 0 && { modes: Object.fromEntries(rest) }),
		}
		made.set(key, token)
		return token
	}

	const tokens = () => [...made.values()].flatMap((token) => (token === undefined ? [] : [token]))

	/** What a token comes to in a mode, through the tokens it names. */
	const comesTo = (token: Themed, mode: string): string => {
		const value = valueIn(token, mode) ?? token.value
		const named = /^var\(--([a-z0-9-]+)\)$/u.exec(value)?.[1]
		const next = named === undefined ? undefined : tokens().find((each) => each.name === named)
		return next === undefined ? value : comesTo(next, mode)
	}

	/** A value drawn in a mode as the token of the variable it is tied to, while that is the same. */
	const tied = (
		id: string,
		literal: string,
		field: Pick<Field, "prefix" | "unit">,
		mode: string,
	): string => {
		if (id === "") {
			return literal
		}
		const token = tokenOf(id, field)
		if (token !== undefined && comesTo(token, mode) === literal) {
			return `var(--${token.name})`
		}
		plain.add(id)
		return literal
	}

	return {
		/** The color of a paint, a gradient's stop or a shadow, `data` being what ties it to a variable. */
		color: (
			data: Value | undefined,
			color: Rec | undefined,
			opacity: number,
			mode: string,
		): string =>
			tied(aliasIn(data), hex8(color, opacity), { prefix: "color", unit: "number" }, mode),
		/** A layer's styles, each that a variable gave naming its token. */
		styles: (node: Rec, styles: Styles, mode: string): Styles => {
			const ties = recs(rec(node["variableConsumptionMap"])?.["entries"]).flatMap((entry) => {
				const field = FIELDS.get(str(entry["variableField"]))
				const id = aliasIn(entry["variableData"])
				return field === undefined || id === "" ? [] : [{ field, id }]
			})
			return ties.length === 0
				? styles
				: styles.map(([prop, value]) => {
						const tie = ties.find(({ field }) => field.props.includes(prop))
						return tie === undefined || value === ""
							? ([prop, value] as const)
							: ([prop, tied(tie.id, value, tie.field, mode)] as const)
					})
		},
		/** The mode a layer is drawn in: one it is set to, or that of what it is in. */
		modeOf: (node: Rec, around: string): string => {
			const set = recs(rec(node["variableModeBySetMap"])?.["entries"]).flatMap((entry) => {
				const mode = guidOf(entry["variableModeID"])
				return (sets.get(idIn(entry["variableSetID"])) ?? []).flatMap((each) =>
					each.id === mode ? [each.name] : [],
				)
			})
			return set.find((name) => name !== DEFAULT_MODE) ?? set[0] ?? around
		},
		/** The tokens some HTML names, and those they name. */
		namedIn: (html: string): ReadonlyArray<Themed> => {
			const found = new Set<Themed>()
			const look = (text: string) => {
				for (const token of tokens()) {
					if (!found.has(token) && text.includes(`var(--${token.name})`)) {
						found.add(token)
						look([token.value, token.dark, ...Object.values(token.modes ?? {})].join(" "))
					}
				}
			}
			look(html)
			return [...found]
		},
		/** how many variables what is drawn is tied to and does not name */
		plain: () => plain.size,
	}
}
export type Variables = ReturnType<typeof readVariables>
