import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

/**
 * What a font file says of itself, read from its own tables: the family it is one of, how heavy
 * and how slanted it is, what it can be varied along, and what its letters can be switched to.
 * TTF, OTF and WOFF are read. A WOFF2 is packed in a way nothing here unpacks, so nothing is
 * known of one but that it is a font.
 */

/** The longest name kept for an axis or a feature; a font may say more. */
const NAME_MOST = 80
/** What CSS calls an axis or a feature by: four plain letters, safe in quotes. */
const TAG = /^[A-Za-z0-9]{4}$/u
const Tag = Schema.String.check(Schema.isPattern(TAG))
const Name = Schema.String.check(Schema.isMaxLength(NAME_MOST))

/**
 * A font's family name: letters, digits, spaces and hyphens, as `font-family` names it in
 * quotes. Never a generic family or a keyword (checkFamily), so a font carried never stands for one.
 */
export const FONT_FAMILY = /^[A-Za-z0-9][A-Za-z0-9 -]{0,39}$/u

/** Something a variable font changes along: its weight (wght), its width (wdth), or its own. */
export const FontAxis = Schema.Struct({
	tag: Tag,
	name: Name,
	min: Schema.Finite,
	start: Schema.Finite,
	max: Schema.Finite,
})
export type FontAxis = typeof FontAxis.Type

/** Something of a font's letters that can be switched on or off; named where the font names it. */
export const FontFeature = Schema.Struct({ tag: Tag, name: Name })
export type FontFeature = typeof FontFeature.Type

const DRAWS = {
	/** one weight, 400, or for a variable font the two it goes between, "100 900", as CSS has it */
	weight: Schema.String.check(Schema.isPattern(/^\d{1,4}(?: \d{1,4})?$/u)),
	style: Schema.Literals(["normal", "italic"]),
} as const
const MADE = {
	axes: Schema.Array(FontAxis).check(Schema.isMaxLength(32)),
	features: Schema.Array(FontFeature).check(Schema.isMaxLength(200)),
} as const

/** What one file says of itself. */
export const FontRead = Schema.Struct({ family: Schema.String, ...DRAWS, ...MADE })
export type FontRead = typeof FontRead.Type

/** The files of one family, each with the weights and the slant it draws, and what they can do. */
export const FontFaces = Schema.Struct({
	files: Schema.Array(
		/** the file's address, /api/files/ and its id */
		Schema.Struct({ file: Schema.String.check(Schema.isMaxLength(200)), ...DRAWS }),
	).check(Schema.isMinLength(1), Schema.isMaxLength(60)),
	...MADE,
})
export type FontFaces = typeof FontFaces.Type

/** One file a family is drawn from, and, where it is known, what it draws of the family. */
export const FontSource = Schema.Struct({
	family: Schema.String,
	file: Schema.String,
	weight: Schema.optional(DRAWS.weight),
	style: Schema.optional(DRAWS.style),
})
export type FontSource = typeof FontSource.Type

/** Every file a design's fonts are drawn from: one for each family, or for each of its weights. */
export const fontSources = (
	fonts: ReadonlyArray<{
		readonly family: string
		readonly file: string
		readonly faces?: FontFaces | undefined
	}>,
): ReadonlyArray<FontSource> =>
	fonts.flatMap(({ family, file, faces }) =>
		faces === undefined
			? [{ family, file }]
			: faces.files.map((each) => ({
					family,
					file: each.file,
					weight: each.weight,
					style: each.style,
				})),
	)

/** The rule that loads one of them, from `src`: its address, or its bytes. */
export const fontRule = (
	{ family, weight, style }: Omit<FontSource, "file">,
	src: string,
): string =>
	`@font-face { font-family: "${family}"; src: url("${src}");${weight === undefined ? "" : ` font-weight: ${weight};`}${style === undefined ? "" : ` font-style: ${style};`} }`

/** Whether two families are drawn from the same files in the same way. */
export const sameFaces = (one: FontFaces | undefined, other: FontFaces | undefined): boolean =>
	JSON.stringify(one ?? null) === JSON.stringify(other ?? null)

/** What two files of a family say, once for each tag: the later one's words. */
const merged = <A extends { readonly tag: string }>(
	had: ReadonlyArray<A>,
	more: ReadonlyArray<A>,
): ReadonlyArray<A> => [...new Map([...had, ...more].map((each) => [each.tag, each])).values()]

/**
 * A family with one more file in it: in place of the one that drew the same weight and slant.
 * A file it was drawn from before its files were read counts as its regular weight.
 */
export const withFace = (
	held: { readonly file: string; readonly faces?: FontFaces | undefined } | undefined,
	file: string,
	read: FontRead,
): FontFaces => {
	const before: FontFaces | undefined =
		held === undefined
			? undefined
			: (held.faces ?? {
					files: [{ file: held.file, weight: "400", style: "normal" }],
					axes: [],
					features: [],
				})
	const files = [
		...(before?.files ?? []).filter(
			(each) => each.weight !== read.weight || each.style !== read.style,
		),
		{ file, weight: read.weight, style: read.style },
	].toSorted(
		(one, other) =>
			Number.parseInt(one.weight, 10) - Number.parseInt(other.weight, 10) ||
			(one.style < other.style ? 1 : one.style > other.style ? -1 : 0),
	)
	return {
		files,
		axes: merged(before?.axes ?? [], read.axes),
		features: merged(before?.features ?? [], read.features).toSorted((one, other) =>
			one.tag < other.tag ? -1 : 1,
		),
	}
}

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

type Tables = ReadonlyMap<string, DataView>

const viewOf = (bytes: Uint8Array): DataView =>
	new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

const tagAt = (view: DataView, at: number): string =>
	String.fromCodePoint(...[0, 1, 2, 3].map((step) => view.getUint8(at + step)))

const times = (count: number) => Array.from({ length: count }, (_, index) => index)

/** Why a font's tables are not read: the file is broken, or says what it does not hold. */
const unreadable = () => "Unreadable" as const

/** A zlib stream's bytes, no more of them than it was said to hold. */
const inflated = (packed: Uint8Array, size: number) =>
	Effect.tryPromise({
		try: async (): Promise<Uint8Array> => {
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
		},
		catch: unreadable,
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
	Effect.try({
		try: () => directoryOf(viewOf(bytes)).filter(({ tag }) => READ.has(tag)),
		catch: unreadable,
	}).pipe(
		Effect.flatMap((directory) =>
			Effect.forEach(directory, ({ tag, offset, size, whole }) => {
				const part = bytes.subarray(offset, offset + size)
				return part.length !== size || whole > TABLE_MOST
					? Effect.fail(unreadable())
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
		const rank = platform === 3 && language === 0x04_09 ? 2 : wide ? 1 : 0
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
						name: (names.get(view.getUint16(at + 18)) || tag).slice(0, NAME_MOST),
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
		return [{ tag, name: (name ?? "").slice(0, NAME_MOST) }]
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

/**
 * Thin and extra light as many files say them: old Windows thickened what was under 250, so
 * they are written as 250 and 275 and mean 100 and 200.
 */
const MEANT = new Map([
	[250, 100],
	[275, 200],
])

/** A weight as CSS has them, from 1 to 1000. */
const cssWeight = (value: number) => Math.min(1000, Math.max(1, Math.round(value)))

const told = (tables: Tables): FontRead => {
	const names = namesOf(tables.get("name"))
	const look = tables.get("OS/2")
	const axes = axesOf(tables.get("fvar"), names)
	const weight = axes.find((axis) => axis.tag === "wght")
	const said = look?.getUint16(4) || 400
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
				? String(cssWeight(MEANT.get(said) ?? said))
				: `${cssWeight(weight.min)} ${cssWeight(weight.max)}`,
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
			tables.size === 0
				? Effect.undefined
				: Effect.try({ try: () => told(tables), catch: unreadable }),
		),
		Effect.orElseSucceed(() => undefined),
	)
