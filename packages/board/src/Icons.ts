import { emptySvgs } from "./EmptySvgs.ts"

/**
 * The icons a design offers, by name. One in a design is a drawing like any other, whose svg says
 * which it is (`data-icon`): it takes a color, a size and a stroke width as every drawing does.
 * Pure: the set itself (IconSet.ts) is large, so who needs it loads it and gives it here.
 */

export interface Icon {
	readonly name: string
	/** what else it is found by */
	readonly words: ReadonlyArray<string>
	/** its shapes, on a 24 by 24 box */
	readonly shapes: string
}

/** The set as icons, from its lines. */
export const iconsIn = (set: string): ReadonlyArray<Icon> =>
	set.split("\n").map((line) => {
		const [name = "", words = "", shapes = ""] = line.split("|")
		return { name, words: words.split(","), shapes }
	})

/** How well one word finds an icon: less is better, none when it doesn't. */
const matched = (icon: Icon, word: string): number | undefined =>
	icon.name === word
		? 0
		: icon.name.startsWith(word)
			? 1
			: icon.name.split("-").some((part) => part.startsWith(word))
				? 2
				: icon.words.includes(word)
					? 3
					: icon.words.some((each) => each.startsWith(word))
						? 4
						: undefined

/**
 * The icons words find, the nearest first: the one of that name, then names that start so, then
 * those with it in their name, then those it is a word for. Every word has to find it.
 */
export const findIcons = (icons: ReadonlyArray<Icon>, text: string): ReadonlyArray<Icon> => {
	const words = text
		.toLowerCase()
		.split(/[\s_-]+/u)
		.filter((word) => word !== "")
	if (words.length === 0) {
		return icons
	}
	const whole = words.join("-")
	return icons
		.flatMap((icon) => {
			const each = icon.name === whole ? [0] : words.map((word) => matched(icon, word) ?? Infinity)
			const far = each.reduce((sum, one) => sum + one, 0)
			return far === Infinity ? [] : [{ icon, far }]
		})
		.toSorted((one, other) => one.far - other.far)
		.map(({ icon }) => icon)
}

/** The most names one read answers. */
const READ = 60

/** The names of the icons words find, as an agent reads them. */
export const iconsRead = (icons: ReadonlyArray<Icon>, text: string) => {
	const found = findIcons(icons, text)
	return {
		names: found.slice(0, READ).map((icon) => icon.name),
		more: Math.max(0, found.length - READ),
	}
}

const SET = "lucide/"
const ICON = /\sdata-icon\s*=\s*(?:"([^"]*)"|'([^']*)')/iu
/** An svg's opening tag: what is in it, and whether it closes itself. */
const OPEN = /^(\s*<svg\b)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/iu

const bare = (name: string) => name.trim().toLowerCase().replace(SET, "")

/** The icon an svg says it is, by its name; none for a drawing that is no icon. */
export const iconOf = (markup: string): string | undefined => {
	const named = ICON.exec(OPEN.exec(markup)?.[2] ?? "")
	const name = bare(named?.[1] ?? named?.[2] ?? "")
	return name === "" ? undefined : name
}

/** The icon's drawing with another's shapes in it: its color, its size and its stroke stay. */
export const iconSwapped = (markup: string, icon: Icon): string => {
	const open = OPEN.exec(markup)
	if (open === null) {
		return markup
	}
	const previous = iconOf(markup)
	const attributes = (open[2] ?? "")
		.replace(ICON, "")
		.replace(
			/\sdata-name\s*=\s*(["'])([^"']*)\1/iu,
			(whole: string, _quote: string, name: string) =>
				name === previous ? ` data-name="${icon.name}"` : whole,
		)
	return `${open[1] ?? ""}${attributes} data-icon="${SET}${icon.name}">${icon.shapes}</svg>`
}

/** How an icon is drawn where its svg says nothing else. */
const LOOK: ReadonlyArray<readonly [string, string]> = [
	["viewBox", "0 0 24 24"],
	["fill", "none"],
	["stroke", "currentColor"],
	["stroke-width", "2"],
	["stroke-linecap", "round"],
	["stroke-linejoin", "round"],
]

const valueOf = (attributes: string, name: string): string | undefined => {
	const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "iu").exec(attributes)
	return found === null ? undefined : (found[1] ?? found[2])
}

/** A side of an icon as a style, unless its own style says it: 24 px where nothing does. */
const sized = (attributes: string, style: string, side: "width" | "height"): string => {
	if (new RegExp(`(?:^|;)\\s*${side}\\s*:`, "iu").test(style)) {
		return ""
	}
	const given = valueOf(attributes, side) ?? "24"
	return `${side}: ${/^\d+(?:\.\d+)?$/u.test(given) ? `${given}px` : given}; `
}

/** Whether HTML asks for an icon by name: only then is the set needed. */
export const asksForIcons = (html: string): boolean =>
	emptySvgs(html).some(({ whole }) => iconOf(whole) !== undefined)

/** An empty svg drawn as the icon it names; as it was when it names none of them. */
const asIcon = (svg: string, attributes: string, icons: ReadonlyArray<Icon>): string => {
	const name = iconOf(svg)
	const icon = name === undefined ? undefined : icons.find((each) => each.name === name)
	if (icon === undefined) {
		return svg
	}
	const style = valueOf(attributes, "style") ?? ""
	const own = [
		...LOOK.filter(([key]) => valueOf(attributes, key) === undefined),
		...(valueOf(attributes, "data-name") === undefined ? [["data-name", icon.name]] : []),
	]
	const rest = attributes
		.replace(ICON, "")
		.replaceAll(/\s(?:style|width|height)\s*=\s*(?:"[^"]*"|'[^']*')/giu, "")
	return `<svg${rest} data-icon="${SET}${icon.name}"${own.map(([key, value]) => ` ${key}="${value}"`).join("")} style="${sized(attributes, style, "width")}${sized(attributes, style, "height")}${style.replaceAll('"', "&quot;")}">${icon.shapes}</svg>`
}

/**
 * HTML with each empty svg that names an icon drawn as that icon. What the svg says of its look
 * stays. One naming no icon is left empty, for what reads the HTML to say so.
 */
export const withIcons = (html: string, icons: ReadonlyArray<Icon>): string => {
	let drawn = ""
	let from = 0
	for (const { at, whole, attributes } of emptySvgs(html)) {
		drawn += html.slice(from, at) + asIcon(whole, attributes, icons)
		from = at + whole.length
	}
	return drawn + html.slice(from)
}
