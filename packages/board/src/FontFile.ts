import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { FONT_FAMILY } from "./Canvas.ts"

/**
 * What a font file says of itself, read from its own tables: the family it is one of, how heavy
 * and how slanted it is, what it can be varied along, and what its letters can be switched to.
 * TTF, OTF and WOFF are read. A WOFF2 is packed in a way nothing here unpacks, so nothing is
 * known of one but that it is a font.
 */

/** Something a variable font changes along: its weight (wght), its width (wdth), or its own. */
export const FontAxis = Schema.Struct({
	tag: Schema.String,
	name: Schema.String,
	min: Schema.Finite,
	start: Schema.Finite,
	max: Schema.Finite,
})
export type FontAxis = typeof FontAxis.Type

/** Something of a font's letters that can be switched on or off; named where the font names it. */
export const FontFeature = Schema.Struct({ tag: Schema.String, name: Schema.String })
export type FontFeature = typeof FontFeature.Type

export const FontRead = Schema.Struct({
	family: Schema.String,
	/** one weight, 400, or for a variable font the two it goes between, "100 900", as CSS has it */
	weight: Schema.String,
	style: Schema.Literals(["normal", "italic"]),
	axes: Schema.Array(FontAxis),
	features: Schema.Array(FontFeature),
})
export type FontRead = typeof FontRead.Type

/** The tables read here; the letters' own shapes are never looked at. */
const READ = new Set(["name", "OS/2", "fvar", "GSUB", "GPOS"])

/** The most bytes of one table, unpacked. */
const TABLE_MOST = 8 * 1024 * 1024

/**
 * Features nobody switches: what a script's letters need to be drawn right at all, and `aalt`,
 * which is every other shape a letter has.
 */
const NOT_OFFERED = new Set(
	"aalt abvf abvm abvs akhn blwf blwm blws ccmp cfar cjct curs dist fina fin2 fin3 half haln init isol ljmo locl ltra ltrm mark med2 medi mkmk mset nukt pref pres pstf psts rclt rkrf rlig rphf rtla rtlm rvrn size stch tjmo vatu vjmo".split(
		" ",
	),
)

/** What CSS calls a tag: four plain characters. */
const TAG = /^[\x20-\x7e]{4}$/u

type Tables = ReadonlyMap<string, DataView>

const viewOf = (bytes: Uint8Array): DataView =>
	new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

const tagAt = (view: DataView, at: number): string =>
	String.fromCodePoint(...[0, 1, 2, 3].map((step) => view.getUint8(at + step)))

const times = (count: number) => Array.from({ length: count }, (_, index) => index)

/** A zlib stream's bytes, no more of them than it was said to hold. */
const inflated = (packed: Uint8Array, size: number) =>
	Effect.tryPromise(async (): Promise<Uint8Array> => {
		const bytes = new Uint8Array(size)
		const reader = new Blob([new Uint8Array(packed)])
			.stream()
			.pipeThrough(new DecompressionStream("deflate"))
			.getReader()
		let at = 0
		for (let part = await reader.read(); !part.done; part = await reader.read()) {
			if (at + part.value.length > size) {
				await reader.cancel()
				throw new RangeError("more than it said")
			}
			bytes.set(part.value, at)
			at += part.value.length
		}
		return bytes
	})

/** Where each table is in the file, and its size there and unpacked. */
const directoryOf = (view: DataView) => {
	const woff = tagAt(view, 0) === "wOFF"
	return times(view.getUint16(woff ? 12 : 4)).map((index) => {
		const at = woff ? 44 + index * 20 : 12 + index * 16
		const [offset, size] = woff
			? [view.getUint32(at + 4), view.getUint32(at + 8)]
			: [view.getUint32(at + 8), view.getUint32(at + 12)]
		return { tag: tagAt(view, at), offset, size, whole: woff ? view.getUint32(at + 12) : size }
	})
}

const tablesOf = (bytes: Uint8Array) =>
	Effect.try(() => directoryOf(viewOf(bytes)).filter(({ tag }) => READ.has(tag))).pipe(
		Effect.flatMap(
			Effect.forEach(({ tag, offset, size, whole }) => {
				const part = bytes.subarray(offset, offset + size)
				return part.length !== size || whole > TABLE_MOST
					? Effect.fail("Unreadable" as const)
					: (size === whole ? Effect.succeed(part) : inflated(part, whole)).pipe(
							Effect.map((table) => [tag, viewOf(table)] as const),
						)
			}),
		),
		Effect.map((tables): Tables => new Map(tables)),
	)

/** The words of the name table by their number, in English where it says them in more. */
const namesOf = (view: DataView | undefined): ReadonlyMap<number, string> => {
	const names = new Map<number, { readonly words: string; readonly rank: number }>()
	if (view === undefined) {
		return new Map()
	}
	const words = view.getUint16(4)
	for (const index of times(view.getUint16(2))) {
		const at = 6 + index * 12
		const platform = view.getUint16(at)
		const language = view.getUint16(at + 4)
		const id = view.getUint16(at + 6)
		const size = view.getUint16(at + 8)
		const from = words + view.getUint16(at + 10)
		// the Macintosh's own has one byte a letter, the others two
		const wide = platform !== 1
		const rank = platform === 3 && language === 0x0409 ? 2 : wide ? 1 : 0
		if (rank >= (names.get(id)?.rank ?? 0)) {
			const letters = wide
				? times(size >> 1).map((letter) => view.getUint16(from + letter * 2))
				: times(size).map((letter) => view.getUint8(from + letter))
			names.set(id, { words: String.fromCharCode(...letters).trim(), rank })
		}
	}
	return new Map([...names].map(([id, name]) => [id, name.words]))
}

const fixedAt = (view: DataView, at: number): number => view.getInt32(at) / 65_536

const axesOf = (
	view: DataView | undefined,
	names: ReadonlyMap<number, string>,
): ReadonlyArray<FontAxis> => {
	if (view === undefined) {
		return []
	}
	const first = view.getUint16(4)
	const size = view.getUint16(10)
	return times(view.getUint16(8)).flatMap((index) => {
		const at = first + index * size
		const tag = tagAt(view, at)
		const hidden = (view.getUint16(at + 16) & 1) === 1
		return hidden || !TAG.test(tag)
			? []
			: [
					{
						tag,
						name: names.get(view.getUint16(at + 18)) || tag,
						min: fixedAt(view, at + 4),
						start: fixedAt(view, at + 8),
						max: fixedAt(view, at + 12),
					},
				]
	})
}

/** The features of a GSUB or GPOS table; a stylistic set (ss01) or another letter (cv01) may say its name. */
const featuresOf = (
	view: DataView | undefined,
	names: ReadonlyMap<number, string>,
): ReadonlyArray<FontFeature> => {
	if (view === undefined) {
		return []
	}
	const list = view.getUint16(6)
	return times(view.getUint16(list)).flatMap((index) => {
		const at = list + 2 + index * 6
		const tag = tagAt(view, at)
		if (!TAG.test(tag) || NOT_OFFERED.has(tag)) {
			return []
		}
		const feature = list + view.getUint16(at + 4)
		const said = view.getUint16(feature)
		const name =
			said !== 0 && /^(?:ss|cv)\d\d$/u.test(tag)
				? names.get(view.getUint16(feature + said + 2))
				: ""
		return [{ tag, name: name ?? "" }]
	})
}

/** A font's own name as a family may be named (FONT_FAMILY), or "" when nothing of it may. */
const familyFrom = (name: string): string => {
	const plain = name
		.replaceAll(/[^A-Za-z0-9 -]+/gu, " ")
		.replaceAll(/\s+/gu, " ")
		.trim()
		.slice(0, 40)
		.trim()
	return FONT_FAMILY.test(plain) ? plain : ""
}

const told = (tables: Tables): FontRead => {
	const names = namesOf(tables.get("name"))
	const look = tables.get("OS/2")
	const axes = axesOf(tables.get("fvar"), names)
	const weight = axes.find((axis) => axis.tag === "wght")
	const features = new Map<string, FontFeature>()
	for (const feature of [
		...featuresOf(tables.get("GSUB"), names),
		...featuresOf(tables.get("GPOS"), names),
	]) {
		if ((features.get(feature.tag)?.name ?? "") === "") {
			features.set(feature.tag, feature)
		}
	}
	return {
		// 16 is the family its weights share; 1 may have the weight in it, "Inter Light"
		family: familyFrom(names.get(16) ?? names.get(1) ?? ""),
		weight:
			weight === undefined
				? String(look?.getUint16(4) || 400)
				: `${Math.round(weight.min)} ${Math.round(weight.max)}`,
		// italic, or slanted: CSS asks for either by the first
		style: ((look?.getUint16(62) ?? 0) & 0b10_0000_0001) === 0 ? "normal" : "italic",
		axes,
		features: [...features.values()].toSorted((one, other) => (one.tag < other.tag ? -1 : 1)),
	}
}

/** What a font file says of itself; none for a WOFF2, and for what is no font or is broken. */
export const readFont = (bytes: Uint8Array): Effect.Effect<FontRead | undefined> =>
	tablesOf(bytes).pipe(
		Effect.flatMap((tables) =>
			tables.size === 0 ? Effect.succeed(undefined) : Effect.try(() => told(tables)),
		),
		Effect.orElseSucceed(() => undefined),
	)
