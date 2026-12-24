import { NAMED, PARTS, RADII, SIZES, TEXT_SIZES, LEADINGS, TRACKINGS } from "./TailwindTables.ts"
import { inKey } from "./States.ts"
import type { State, When } from "./States.ts"
import { tokenOfWidth, USUAL_WIDTHS } from "./Widths.ts"

/**
 * Tailwind v4 classes read back as styles: the other way round of what CanvasTailwind.ts writes, and
 * the names of its default theme people write by hand. Nothing is built or run: a class whose
 * meaning is not known here is told of, never guessed.
 *
 * Pure: no document, no clock.
 */

/** The default theme's colors, each from 50 to 950. */
const PALETTE: ReadonlyMap<string, string> = new Map(
	Object.entries({
		red: "fef2f2 ffe2e2 ffc9c9 ffa2a2 ff6467 fb2c36 e7000b c10007 9f0712 82181a 460809",
		orange: "fff7ed ffedd4 ffd6a7 ffb86a ff8904 ff6900 f54900 ca3500 9f2d00 7e2a0c 441306",
		amber: "fffbeb fef3c6 fee685 ffd230 ffb900 fe9a00 e17100 bb4d00 973c00 7b3306 461901",
		yellow: "fefce8 fef9c2 fff085 ffdf20 fdc700 f0b100 d08700 a65f00 894b00 733e0a 432004",
		lime: "f7fee7 ecfcca d8f999 bbf451 9ae600 7ccf00 5ea500 497d00 3c6300 35530e 192e03",
		green: "f0fdf4 dcfce7 b9f8cf 7bf1a8 05df72 00c950 00a63e 008236 016630 0d542b 032e15",
		emerald: "ecfdf5 d0fae5 a4f4cf 5ee9b5 00d492 00bc7d 009966 007a55 006045 004f3b 002c22",
		teal: "f0fdfa cbfbf1 96f7e4 46ecd5 00d5be 00bba7 009689 00786f 005f5a 0b4f4a 022f2e",
		cyan: "ecfeff cefafe a2f4fd 53eafd 00d3f2 00b8db 0092b8 007595 005f78 104e64 053345",
		sky: "f0f9ff dff2fe b8e6fe 74d4ff 00bcff 00a6f4 0084d1 0069a8 00598a 024a70 052f4a",
		blue: "eff6ff dbeafe bedbff 8ec5ff 51a2ff 2b7fff 155dfc 1447e6 193cb8 1c398e 162456",
		indigo: "eef2ff e0e7ff c6d2ff a3b3ff 7c86ff 615fff 4f39f6 432dd7 372aac 312c85 1e1a4d",
		violet: "f5f3ff ede9fe ddd6ff c4b4ff a684ff 8e51ff 7f22fe 7008e7 5d0ec0 4d179a 2f0d68",
		purple: "faf5ff f3e8ff e9d4ff dab2ff c27aff ad46ff 9810fa 8200db 6e11b0 59168b 3c0366",
		fuchsia: "fdf4ff fae8ff f6cfff f4a8ff ed6aff e12afb c800de a800b7 8a0194 721378 4b004f",
		pink: "fdf2f8 fce7f3 fccee8 fda5d5 fb64b6 f6339a e60076 c6005c a3004c 861043 510424",
		rose: "fff1f2 ffe4e6 ffccd3 ffa1ad ff637e ff2056 ec003f c70036 a50036 8b0836 4d0218",
		slate: "f8fafc f1f5f9 e2e8f0 cad5e2 90a1b9 62748e 45556c 314158 1d293d 0f172b 020618",
		gray: "f9fafb f3f4f6 e5e7eb d1d5dc 99a1af 6a7282 4a5565 364153 1e2939 101828 030712",
		zinc: "fafafa f4f4f5 e4e4e7 d4d4d8 9f9fa9 71717b 52525c 3f3f46 27272a 18181b 09090b",
		neutral: "fafafa f5f5f5 e5e5e5 d4d4d4 a1a1a1 737373 525252 404040 262626 171717 0a0a0a",
		stone: "fafaf9 f5f5f4 e7e5e4 d6d3d1 a6a09b 79716b 57534d 44403b 292524 1c1917 0c0a09",
	}),
)
const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"]

const SHADOWS: ReadonlyMap<string, string> = new Map([
	["2xs", "0 1px rgb(0 0 0 / 0.05)"],
	["xs", "0 1px 2px 0 rgb(0 0 0 / 0.05)"],
	["sm", "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)"],
	["", "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)"],
	["md", "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)"],
	["lg", "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)"],
	["xl", "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)"],
	["2xl", "0 25px 50px -12px rgb(0 0 0 / 0.25)"],
	["none", "none"],
])

/** The widths named for what holds text. */
const CONTAINERS: ReadonlyMap<string, string> = new Map([
	["3xs", "256px"],
	["2xs", "288px"],
	["xs", "320px"],
	["sm", "384px"],
	["md", "448px"],
	["lg", "512px"],
	["xl", "576px"],
	["2xl", "672px"],
	["3xl", "768px"],
	["4xl", "896px"],
	["5xl", "1024px"],
	["6xl", "1152px"],
	["7xl", "1280px"],
])

/** The line height each named text size brings, while no class says another. */
const LINES: ReadonlyMap<string, string> = new Map([
	["xs", "16px"],
	["sm", "20px"],
	["base", "24px"],
	["lg", "28px"],
	["xl", "28px"],
	["2xl", "32px"],
	["3xl", "36px"],
	["4xl", "40px"],
])

const EASES: ReadonlyMap<string, string> = new Map([
	["linear", "linear"],
	["in", "cubic-bezier(0.4, 0, 1, 1)"],
	["out", "cubic-bezier(0, 0, 0.2, 1)"],
	["in-out", "cubic-bezier(0.4, 0, 0.2, 1)"],
])

const FAMILIES: ReadonlyMap<string, string> = new Map([
	["sans", "ui-sans-serif, system-ui, sans-serif"],
	["serif", "ui-serif, Georgia, serif"],
	["mono", "ui-monospace, SFMono-Regular, Menlo, monospace"],
])

/** What each transition class goes over. */
const MOVES: ReadonlyMap<string, string> = new Map([
	[
		"",
		"color, background-color, border-color, fill, stroke, opacity, box-shadow, transform, translate, scale, rotate, filter",
	],
	["colors", "color, background-color, border-color, fill, stroke"],
	["opacity", "opacity"],
	["shadow", "box-shadow"],
	["transform", "transform, translate, scale, rotate"],
])

const flip = (map: ReadonlyMap<string, string>): ReadonlyMap<string, string> =>
	// the first value a name is written for is the one it is read as
	new Map([...map].toReversed().map(([value, name]) => [name, value]))

const PART_OF = flip(PARTS)
const SIZE_OF = flip(SIZES)
const RADIUS_OF = flip(RADII)
const TEXT_OF = flip(TEXT_SIZES)
const LEADING_OF = flip(LEADINGS)
const TRACKING_OF = flip(TRACKINGS)

type Styles = ReadonlyArray<readonly [prop: string, value: string]>

const all = (props: ReadonlyArray<string>, value: string | undefined): Styles | undefined =>
	value === undefined ? undefined : props.map((prop) => [prop, value])

/** The classes that are one word for one style, and those that are a word for several. */
const WHOLE: ReadonlyMap<string, Styles> = new Map<string, Styles>([
	...[...NAMED].flatMap(([prop, names]) =>
		Object.entries(names)
			.toReversed()
			.map(([value, name]) => [name, [[prop, value]]] as const),
	),
	[
		"flex-1",
		[
			["flex-grow", "1"],
			["flex-shrink", "1"],
			["flex-basis", "0%"],
		],
	],
	[
		"flex-auto",
		[
			["flex-grow", "1"],
			["flex-shrink", "1"],
			["flex-basis", "auto"],
		],
	],
	[
		"flex-none",
		[
			["flex-grow", "0"],
			["flex-shrink", "0"],
			["flex-basis", "auto"],
		],
	],
	["grow", [["flex-grow", "1"]]],
	["shrink", [["flex-shrink", "1"]]],
	["z-auto", [["z-index", "auto"]]],
	["bg-none", [["background-image", "none"]]],
	["fill-none", [["fill", "none"]]],
	["stroke-none", [["stroke", "none"]]],
	["aspect-square", [["aspect-ratio", "1 / 1"]]],
	["aspect-video", [["aspect-ratio", "16 / 9"]]],
	["aspect-auto", [["aspect-ratio", "auto"]]],
	["animate-none", [["animation-name", "none"]]],
	[
		"truncate",
		[
			["overflow-x", "hidden"],
			["overflow-y", "hidden"],
			["text-overflow", "ellipsis"],
			["white-space", "nowrap"],
		],
	],
	[
		"col-span-full",
		[
			["grid-column-start", "1"],
			["grid-column-end", "-1"],
		],
	],
	[
		"row-span-full",
		[
			["grid-row-start", "1"],
			["grid-row-end", "-1"],
		],
	],
])

/** Classes that change nothing a design draws. */
const UNSEEN =
	/^(?:group|peer|antialiased|subpixel-antialiased|container|sr-only|align-top|(?:group|peer)\/.+|(?:cursor|select|pointer-events|touch|scroll|snap|will-change|resize|appearance|outline|overscroll|caret|accent)(?:-.+)?)$/u

const sidesOf = (prefix: string, prop: (side: string) => string) =>
	(
		[
			["", ["top", "right", "bottom", "left"]],
			["x", ["left", "right"]],
			["y", ["top", "bottom"]],
			["t", ["top"]],
			["r", ["right"]],
			["b", ["bottom"]],
			["l", ["left"]],
			["s", ["left"]],
			["e", ["right"]],
		] as const
	).map(([edge, sides]) => [`${prefix}${edge}`, sides.map(prop)] as const)

const BOX = ["top", "right", "bottom", "left"]

/** The classes that take a length, and the properties each sets. */
const LENGTHS: ReadonlyMap<string, ReadonlyArray<string>> = new Map<string, ReadonlyArray<string>>([
	...sidesOf("p", (side) => `padding-${side}`),
	...sidesOf("m", (side) => `margin-${side}`),
	["inset", BOX],
	["inset-x", ["left", "right"]],
	["inset-y", ["top", "bottom"]],
	...BOX.map((side) => [side, [side]] as const),
	["gap", ["row-gap", "column-gap"]],
	["gap-x", ["column-gap"]],
	["gap-y", ["row-gap"]],
	["size", ["width", "height"]],
	["w", ["width"]],
	["h", ["height"]],
	["min-w", ["min-width"]],
	["min-h", ["min-height"]],
	["max-w", ["max-width"]],
	["max-h", ["max-height"]],
	["basis", ["flex-basis"]],
	["leading", ["line-height"]],
])
const CONTAINED: ReadonlySet<string> = new Set(["w", "min-w", "max-w", "basis"])

const EDGES = new Map(
	sidesOf("border", (side) => side).map(([name, sides]) => [
		name.length === "border".length ? name : `border-${name.slice("border".length)}`,
		sides,
	]),
)

const CORNERS: ReadonlyMap<string, ReadonlyArray<string>> = new Map([
	["rounded", ["top-left", "top-right", "bottom-right", "bottom-left"]],
	["rounded-t", ["top-left", "top-right"]],
	["rounded-b", ["bottom-left", "bottom-right"]],
	["rounded-l", ["top-left", "bottom-left"]],
	["rounded-r", ["top-right", "bottom-right"]],
	["rounded-tl", ["top-left"]],
	["rounded-tr", ["top-right"]],
	["rounded-br", ["bottom-right"]],
	["rounded-bl", ["bottom-left"]],
])

/** The classes that take a whole number, or any value in brackets. */
const NUMBERS: ReadonlyMap<string, string> = new Map([
	["z", "z-index"],
	["order", "order"],
	["grow", "flex-grow"],
	["shrink", "flex-shrink"],
	["col-start", "grid-column-start"],
	["col-end", "grid-column-end"],
	["row-start", "grid-row-start"],
	["row-end", "grid-row-end"],
])

const TIMES: ReadonlyMap<string, string> = new Map([
	["duration", "transition-duration"],
	["delay", "transition-delay"],
])

/** What follows a class's name: a word of its own, or any value, in brackets. */
type Said =
	| { readonly _tag: "Word"; readonly word: string; readonly part: string | undefined }
	| { readonly _tag: "Held"; readonly kind: string; readonly value: string }

/** What stands in a class's square brackets, as CSS: `_` is a space, and `\\_` an underscore. */
const unheld = (text: string): string =>
	text
		.split(/(url\([^)]*\))/u)
		.map((part) =>
			part.startsWith("url(")
				? part
				: part.replaceAll(/\\?_/gu, (each) => (each === "_" ? " " : "_")),
		)
		.join("")

const HELD = /^\[(?:([a-z-]+):(?!\/\/))?(.*)\]$/u
const NAMES = /^\((?:([a-z-]+):)?(--[\w-]+)\)$/u

const saidBy = (rest: string): Said => {
	const held = HELD.exec(rest)
	if (held !== null) {
		return { _tag: "Held", kind: held[1] ?? "", value: unheld(held[2] ?? "") }
	}
	const named = NAMES.exec(rest)
	if (named !== null) {
		return { _tag: "Held", kind: named[1] ?? "", value: `var(${named[2] ?? ""})` }
	}
	const [word = "", part] = /^\d+\/\d+$/u.test(rest) ? [rest] : rest.split("/")
	return { _tag: "Word", word, part }
}

const PLAIN_COLORS: ReadonlyMap<string, string> = new Map([
	["transparent", "transparent"],
	["current", "currentcolor"],
	["inherit", "inherit"],
	["white", "#ffffff"],
	["black", "#000000"],
])

/** A color at part of its strength: `50` of `bg-black/50`. */
const thinned = (color: string, part: string | undefined): string | undefined => {
	if (part === undefined) {
		return color
	}
	const held = HELD.exec(part)?.[2]
	const percent = held === undefined ? Number(part) : Number(held) * 100
	return !Number.isFinite(percent) || percent < 0 || percent > 100
		? undefined
		: color.startsWith("#")
			? `${color}${Math.round(percent * 2.55)
					.toString(16)
					.padStart(2, "0")}`
			: `color-mix(in oklab, ${color} ${percent}%, transparent)`
}

const LENGTH = /^(?:[\d.]+(?:px|rem|em|%|vw|vh)?|(?:calc|clamp|min|max)\(.*\))$/u
const PICTURE = /^(?:url|(?:repeating-)?(?:linear|radial|conic)-gradient)\(/u

/** The styles of one class with its states taken off; undefined when it is not known. */
const stylesOf = (name: string, theme: ReadonlySet<string>): Styles | undefined => {
	const token = (kind: string, word: string) =>
		theme.has(`${kind}-${word}`) ? `var(--${kind}-${word})` : undefined
	const color = (said: Said): string | undefined => {
		if (said._tag === "Held") {
			return said.kind === "" || said.kind === "color" ? said.value : undefined
		}
		const [, hue = "", shade = ""] = /^([a-z]+)-(\d+)$/u.exec(said.word) ?? []
		const step = PALETTE.get(hue)?.split(" ")[SHADES.indexOf(shade)]
		const found =
			token("color", said.word) ??
			PLAIN_COLORS.get(said.word) ??
			(step === undefined ? undefined : `#${step}`)
		return found === undefined ? undefined : thinned(found, said.part)
	}
	const length = (said: Said, contained: boolean): string | undefined => {
		if (said._tag === "Held") {
			return said.kind === "" || said.kind === "length" ? said.value : undefined
		}
		const { word } = said
		return (
			token("spacing", word) ??
			(contained ? token("container", word) : undefined) ??
			(word === "px"
				? "1px"
				: /^\d+(?:\.\d+)?$/u.test(word)
					? `${Number(word) * 4}px`
					: (PART_OF.get(word) ??
						SIZE_OF.get(word) ??
						(contained ? CONTAINERS.get(word) : undefined) ??
						(/^\d+\/\d+$/u.test(word) ? partOf(word) : undefined)))
		)
	}
	const own = /^\[((?:--)?[a-z][\w-]*|-[a-z][\w-]*):(.+)\]$/u.exec(name)
	if (own !== null) {
		return [[own[1] ?? "", unheld(own[2] ?? "")]]
	}
	const negative = name.startsWith("-")
	const bare = negative ? name.slice(1) : name
	const known = negative ? undefined : WHOLE.get(bare)
	/** the class as each name it may start with, the longest first */
	const ways: Array<readonly [prefix: string, said: Said]> = [
		[bare, { _tag: "Word", word: "", part: undefined }],
	]
	const bracket = bare.search(/-[[(]/u)
	for (
		let at = bracket === -1 ? bare.lastIndexOf("-") : bracket;
		at > 0;
		at = bare.lastIndexOf("-", at - 1)
	) {
		ways.push([bare.slice(0, at), saidBy(bare.slice(at + 1))])
	}
	const minus = (value: string | undefined) =>
		value === undefined || !negative
			? value
			: /^[\d.]/u.test(value)
				? value === "0px"
					? value
					: `-${value}`
				: `calc(${value} * -1)`
	const read = (prefix: string, said: Said): Styles | undefined => {
		const held = said._tag === "Held" ? said : undefined
		const its = said._tag === "Word" ? said.word : ""
		const lengths = LENGTHS.get(prefix)
		if (lengths !== undefined) {
			if (prefix === "leading") {
				const line = token("leading", its) ?? LEADING_OF.get(its)
				if (line !== undefined) {
					return all(lengths, line)
				}
			}
			return its === "" && held === undefined
				? undefined
				: all(lengths, minus(length(said, CONTAINED.has(prefix))))
		}
		const number = NUMBERS.get(prefix)
		if (number !== undefined) {
			return held !== undefined
				? [[number, held.value]]
				: /^\d+$/u.test(its)
					? [[number, negative ? `-${its}` : its]]
					: its === "auto"
						? [[number, its]]
						: undefined
		}
		if (prefix === "rotate" && /^\d+$/u.test(its)) {
			return [["rotate", `${negative ? "-" : ""}${its}deg`]]
		}
		if (negative) {
			return undefined
		}
		const edges = EDGES.get(prefix)
		if (edges !== undefined) {
			const width =
				held === undefined
					? its === ""
						? "1px"
						: /^\d+$/u.test(its)
							? `${its}px`
							: undefined
					: held.kind === "length" || (held.kind === "" && LENGTH.test(held.value))
						? held.value
						: undefined
			return width !== undefined
				? all(
						edges.map((side) => `border-${side}-width`),
						width,
					)
				: prefix === "border" && ["solid", "dashed", "dotted", "double", "none"].includes(its)
					? all(
							edges.map((side) => `border-${side}-style`),
							its,
						)
					: all(
							edges.map((side) => `border-${side}-color`),
							color(said),
						)
		}
		const corners = CORNERS.get(prefix)
		if (corners !== undefined) {
			return all(
				corners.map((corner) => `border-${corner}-radius`),
				held?.value ?? (its === "" ? "4px" : (token("radius", its) ?? RADIUS_OF.get(its))),
			)
		}
		const time = TIMES.get(prefix)
		if (time !== undefined) {
			return all([time], held?.value ?? (/^\d+$/u.test(its) ? `${its}ms` : undefined))
		}
		switch (prefix) {
			case "overflow":
			case "overflow-x":
			case "overflow-y":
				return ["visible", "hidden", "clip", "auto", "scroll"].includes(its)
					? all(prefix === "overflow" ? ["overflow-x", "overflow-y"] : [prefix], its)
					: undefined
			case "grid-cols":
			case "grid-rows": {
				const prop = prefix === "grid-cols" ? "grid-template-columns" : "grid-template-rows"
				return all(
					[prop],
					held?.value ??
						(/^\d+$/u.test(its)
							? `repeat(${its}, minmax(0, 1fr))`
							: its === "none"
								? its
								: undefined),
				)
			}
			case "col-span":
			case "row-span": {
				const prop = prefix === "col-span" ? "grid-column" : "grid-row"
				return /^\d+$/u.test(its)
					? [
							[`${prop}-start`, `span ${its}`],
							[`${prop}-end`, `span ${its}`],
						]
					: undefined
			}
			case "space-x":
				return all(["column-gap"], length(said, false))
			case "space-y":
				// a stack of blocks: its gaps, once it is one that has them
				return length(said, false) === undefined
					? undefined
					: [
							["display", "flex"],
							["flex-direction", "column"],
							["row-gap", length(said, false) ?? ""],
						]
			case "bg":
				return held !== undefined &&
					(held.kind === "image" || (held.kind === "" && PICTURE.test(held.value)))
					? [["background-image", held.value]]
					: all(["background-color"], color(said))
			case "fill":
			case "stroke":
				return prefix === "stroke" && /^\d+$/u.test(its)
					? [["stroke-width", its]]
					: all([prefix], color(said))
			case "shadow":
				return all(
					["box-shadow"],
					held === undefined
						? SHADOWS.get(its)
						: held.kind === "" || held.kind === "shadow"
							? held.value
							: undefined,
				)
			case "opacity":
				return all(
					["opacity"],
					held?.value ??
						token("opacity", its) ??
						(/^\d+$/u.test(its) ? String(Number(its) / 100) : undefined),
				)
			case "aspect":
				return all(["aspect-ratio"], held?.value)
			case "text": {
				if (held !== undefined) {
					return held.kind === "length" || (held.kind === "" && LENGTH.test(held.value))
						? [["font-size", held.value]]
						: all(["color"], color(said))
				}
				const size = token("text", its) ?? TEXT_OF.get(its)
				if (size === undefined) {
					return all(["color"], color(said))
				}
				const part = said._tag === "Word" ? said.part : undefined
				const line =
					part === undefined
						? TEXT_OF.has(its)
							? (LINES.get(its) ?? "1")
							: undefined
						: (LEADING_OF.get(part) ?? length(saidBy(part), false))
				return [
					["font-size", size],
					...(line === undefined ? [] : [["line-height", line] as const]),
				]
			}
			case "font": {
				if (held !== undefined) {
					return held.kind === "family-name" ||
						(held.kind === "" && !/^(?:\d+|normal|bold)$/u.test(held.value))
						? [["font-family", held.value]]
						: [["font-weight", held.value]]
				}
				const weight = token("font-weight", its)
				return weight === undefined
					? all(["font-family"], token("font", its) ?? FAMILIES.get(its))
					: [["font-weight", weight]]
			}
			case "tracking":
				return all(
					["letter-spacing"],
					held?.value ?? token("tracking", its) ?? TRACKING_OF.get(its),
				)
			case "transition": {
				const over = held?.value ?? (its === "all" || its === "none" ? its : MOVES.get(its))
				return over === undefined
					? undefined
					: its === "none"
						? [["transition-property", over]]
						: [
								["transition-property", over],
								["transition-duration", "150ms"],
								["transition-timing-function", EASES.get("in-out") ?? "ease"],
							]
			}
			case "ease":
				return all(
					["transition-timing-function"],
					held?.value ?? token("ease", its) ?? EASES.get(its),
				)
			case "animate":
				return all(["animation"], held?.value)
			default:
				return undefined
		}
	}
	// the theme's own name for something says it before Tailwind's does
	const themed = ways.some(
		([prefix, said]) =>
			said._tag === "Word" &&
			["text", "font", "leading", "tracking"].includes(prefix) &&
			theme.has(`${prefix === "font" ? "font-weight" : prefix}-${said.word}`),
	)
	if (known !== undefined && !themed) {
		return known
	}
	for (const [prefix, said] of ways) {
		const found = read(prefix, said)
		if (found !== undefined) {
			return found
		}
	}
	return known
}

const partOf = (word: string): string => {
	const [some = 0, whole = 1] = word.split("/").map(Number)
	return `${Number(((some / whole) * 100).toFixed(4))}%`
}

/** What a state is called before a class; one that only says a button can be pressed says nothing. */
const WHEN: ReadonlyMap<string, State | null> = new Map<string, State | null>([
	["enabled", null],
	["group-enabled", null],
	["placeholder", "placeholder"],
	["checked", "checked"],
	["group-checked", "checked"],
	["hover", "hover"],
	["group-hover", "hover"],
	["focus", "focus"],
	["focus-visible", "focus"],
	["group-focus", "focus"],
	["group-focus-visible", "focus"],
	["active", "pressed"],
	["group-active", "pressed"],
	["disabled", "disabled"],
	["group-disabled", "disabled"],
])

/** The parts of a class between its colons: none in brackets is one. */
const PIECES = /(?:\[[^\]]*\]|\([^)]*\)|[^:[(])+/gu

/** The width a class counts from, by what stands before it: a breakpoint's name, or a length. */
const widthOf = (piece: string, theme: ReadonlySet<string>): string | undefined => {
	const name = piece.replace(/^min-(?!\[)/u, "")
	if (USUAL_WIDTHS.has(name) || theme.has(tokenOfWidth(name))) {
		return name
	}
	const [, count, unit] = /^min-\[([\d.]+)(px|rem|em)\]$/u.exec(piece) ?? []
	return count === undefined
		? undefined
		: String(Math.round(Number(count) * (unit === "px" ? 1 : 16)))
}

interface ClassesRead {
	/** as a style attribute says them, one for a state or a width after its name: `hover:color: red` */
	readonly css: ReadonlyArray<string>
	/** the classes whose meaning isn't known */
	readonly left: ReadonlyArray<string>
	/** how many were read as Tailwind's */
	readonly known: number
}

/** An element's classes as its styles. `theme` names the tokens its short names may be. */
export const readClasses = (classes: string, theme: ReadonlySet<string>): ClassesRead => {
	const left: Array<string> = []
	const found: Array<{ readonly when: When; readonly styles: Styles }> = []
	for (const each of classes.split(/\s+/u).filter((one) => one !== "")) {
		const pieces = each.match(PIECES) ?? []
		const name = (pieces.at(-1) ?? "").replaceAll(/^!|!$/gu, "")
		const before = pieces.slice(0, -1)
		const widths = before.flatMap((piece) => widthOf(piece, theme) ?? [])
		const whens = before
			.filter((piece) => widthOf(piece, theme) === undefined)
			.map((when) => WHEN.get(when))
		const states = whens.flatMap((when) => (typeof when === "string" ? [when] : []))
		const styles =
			whens.includes(undefined) || states.length > 1 || widths.length > 1
				? undefined
				: stylesOf(name, theme)
		if (styles !== undefined) {
			found.push({ when: { state: states[0], width: widths[0] }, styles })
		} else if (!UNSEEN.test(name)) {
			left.push(each)
		}
	}
	// one for fewer sides wins over one for more, wherever it is written
	const said = found
		.toSorted((one, other) => other.styles.length - one.styles.length)
		.flatMap(({ when, styles }) =>
			styles.map(([prop, value]) => [inKey(when, prop), value] as const),
		)
	const styles = new Map(said)
	// a class for an edge's width draws it, in a line unless another says how
	const edges = said.flatMap(([prop]) => {
		const edge = /^((?:[\w+-]+:)?border-\w+)-width$/u.exec(prop)?.[1]
		return edge === undefined || styles.has(`${edge}-style`) ? [] : [`${edge}-style: solid`]
	})
	const drawn = [...styles].filter(([prop]) => {
		const edge = /^((?:[\w+-]+:)?border-\w+)-style$/u.exec(prop)?.[1]
		return edge === undefined || styles.has(`${edge}-width`)
	})
	return {
		css: [...drawn.map(([prop, value]) => `${prop}: ${value}`), ...new Set(edges)],
		left,
		known: found.length,
	}
}
