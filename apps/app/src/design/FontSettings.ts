import type { FontAxis } from "@kira/board/FontFile"

// The two properties a font's own settings are kept in, each a list of tags and numbers:
// `font-variation-settings` ("wdth" 80, "slnt" -5) and `font-feature-settings` ("tnum" 1).

const SETTING = /["']([A-Za-z0-9]{4})["']\s*(-?\d*\.?\d+|on|off)?/gu

/** The settings a value lists, by tag; a feature named alone is on. */
export const readSettings = (value: string): ReadonlyMap<string, number> =>
	new Map(
		Array.from(
			value.matchAll(SETTING),
			([, tag = "", number = "on"]): readonly [string, number] => [
				tag,
				number === "on" ? 1 : number === "off" ? 0 : Number(number),
			],
		),
	)

/** The value with one setting changed, or, for null, left to the font; "" when none is left. */
export const withSetting = (value: string, tag: string, number: number | null): string => {
	const settings = new Map(readSettings(value))
	if (number === null) {
		settings.delete(tag)
	} else {
		settings.set(tag, number)
	}
	return [...settings].map(([each, set]) => `"${each}" ${set}`).join(", ")
}

/** Features every browser draws with unless it is told not to. */
const ON = new Set(["calt", "clig", "kern", "liga"])

export const isOn = (settings: ReadonlyMap<string, number>, tag: string): boolean =>
	(settings.get(tag) ?? (ON.has(tag) ? 1 : 0)) > 0

/** The value with a feature switched, or left out when that is what a browser does anyway. */
export const switched = (value: string, tag: string): string => {
	const on = !isOn(readSettings(value), tag)
	return withSetting(value, tag, on === ON.has(tag) ? null : on ? 1 : 0)
}

const FEATURES = new Map([
	["afrc", "Stacked fractions"],
	["c2pc", "Capitals as petite capitals"],
	["c2sc", "Capitals as small capitals"],
	["calt", "Letters that fit those beside them"],
	["case", "Marks raised for capitals"],
	["clig", "Ligatures in some words"],
	["cpsp", "Space between capitals"],
	["dlig", "Decorative ligatures"],
	["dnom", "Denominators"],
	["frac", "Fractions"],
	["hist", "Old letters"],
	["hlig", "Old ligatures"],
	["kern", "Kerning"],
	["liga", "Ligatures"],
	["lnum", "Digits of one height"],
	["numr", "Numerators"],
	["onum", "Old style digits"],
	["ordn", "Ordinals, such as 1st"],
	["ornm", "Ornaments"],
	["pcap", "Petite capitals"],
	["pnum", "Digits of their own widths"],
	["salt", "Other letters"],
	["sinf", "Small digits below, for science"],
	["smcp", "Small capitals"],
	["subs", "Small digits below"],
	["sups", "Small digits above"],
	["swsh", "Swashes"],
	["titl", "Capitals for titles"],
	["tnum", "Digits of one width"],
	["unic", "Capitals at one height"],
	["zero", "Slashed zero"],
])

/** What a feature is called: by the font, by what it is everywhere, or by its number. */
export const featureName = ({ tag, name }: { readonly tag: string; readonly name: string }) =>
	name ||
	FEATURES.get(tag) ||
	(tag.startsWith("ss")
		? `Set ${Number(tag.slice(2))}`
		: tag.startsWith("cv")
			? `Letter ${Number(tag.slice(2))}`
			: tag)

const AXES = new Map([
	["ital", "Italic"],
	["opsz", "Optical size"],
	["slnt", "Slant"],
	["wdth", "Width"],
	["wght", "Weight"],
])
export const axisName = ({ tag, name }: FontAxis): string =>
	AXES.get(tag) ?? (name === tag ? tag : name)

/** How far one step of an axis goes: whole numbers, unless it is too short for that to show. */
export const stepOf = ({ min, max }: FontAxis): number =>
	max - min > 20 ? 1 : max - min > 2 ? 0.1 : 0.01
