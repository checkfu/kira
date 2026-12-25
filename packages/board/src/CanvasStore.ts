import { sameModes } from "./TokenKinds.ts"
import { Effect, Option, Schema } from "effect"
import { noGiven, noParts, PropDefJson } from "./Canvas.ts"
import type {
	Canvas,
	Font,
	Layer,
	LayerKind,
	Page,
	PartOverride,
	PropDef,
	TextStyle,
	Token,
	Writable,
} from "./Canvas.ts"
import { FontFaces, sameFaces } from "./FontFile.ts"
import { MotionStep, sameSteps } from "./Motion.ts"
import type { Motion } from "./Motion.ts"
import { Run, sameRuns } from "./Runs.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * Where a design file's canvas is kept: its pages and layers as rows, each with the edit
 * count it last changed at, so a screen is told only what it lacks; and its versions, each a
 * whole canvas under a mark.
 *
 * A doc's `canvas` field holds the mark of the version shown. It is a field like any other:
 * an edit is a line of history from one mark to the next, and setting the field to a mark
 * (an undo, going back) shows that version. `show` is the one place rows are written, so the
 * rows are always the version the field names.
 */

export const HeadRow = Schema.Struct({ seq: Schema.Int, kept: Schema.Int })
const PageRow = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	place: Schema.String,
	deleted: Flag,
	background: Schema.NullOr(Schema.String),
	guides: Schema.NullOr(Schema.String),
	seq: Schema.Int,
})
const LayerRow = Schema.Struct({
	id: Schema.String,
	// a kind a newer writer made is kept as it was written
	kind: Schema.String,
	page: Schema.NullOr(Schema.String),
	parent: Schema.NullOr(Schema.String),
	place: Schema.String,
	name: Schema.String,
	content: Schema.String,
	runs: Schema.NullOr(Schema.fromJsonString(Schema.Array(Run))),
	deleted: Flag,
	hidden: Flag,
	locked: Flag,
	component: Flag,
	opening: Flag,
	around: Flag,
	master: Schema.NullOr(Schema.String),
	parts: Schema.NullOr(Schema.String),
	given: Schema.NullOr(Schema.String),
	props: Schema.NullOr(Schema.String),
	source: Schema.NullOr(Schema.String),
	styles: Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
	textStyle: Schema.NullOr(Schema.String),
	link: Schema.NullOr(Schema.String),
	exportSettings: Schema.NullOr(Schema.String),
	guides: Schema.NullOr(Schema.String),
	seq: Schema.Int,
})
/** What one instance change of a drawn layer holds, as it is written into a row and read back. */
const PartChanges = Schema.Struct({
	styles: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	content: Schema.optional(Schema.String),
	runs: Schema.optional(Schema.Array(Run)),
	hidden: Schema.optional(Schema.Boolean),
	master: Schema.optional(Schema.String),
	given: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})
type PartChanges = typeof PartChanges.Type

/** A layer's part changes, as the JSON text a row holds; null for none. */
const partsText = (parts: ReadonlyMap<string, PartOverride>): string | null =>
	parts.size === 0
		? null
		: JSON.stringify(
				Object.fromEntries(
					[...parts].map(([path, change]) => [
						path,
						{
							...(change.styles === undefined ? {} : { styles: Object.fromEntries(change.styles) }),
							...(change.content === undefined ? {} : { content: change.content }),
							...(change.runs === undefined ? {} : { runs: change.runs }),
							...(change.hidden === undefined ? {} : { hidden: change.hidden }),
							...(change.master === undefined ? {} : { master: change.master }),
							...(change.given === undefined ? {} : { given: Object.fromEntries(change.given) }),
						},
					]),
				),
			)

/** The part changes a row's JSON text holds; none when it holds none, or one this reader does not know. */
const partsOfText = (text: string | null): ReadonlyMap<string, PartOverride> => {
	if (text === null) {
		return noParts
	}
	const read = Schema.decodeOption(
		Schema.fromJsonString(Schema.Record(Schema.String, PartChanges)),
	)(text)
	return new Map(
		Object.entries(Option.getOrElse(read, () => ({}))).map(
			([path, change]): [string, PartOverride] => [
				path,
				{
					...(change.styles === undefined
						? {}
						: { styles: new Map(Object.entries(change.styles)) }),
					...(change.content === undefined ? {} : { content: change.content }),
					...(change.runs === undefined ? {} : { runs: change.runs }),
					...(change.hidden === undefined ? {} : { hidden: change.hidden }),
					...(change.master === undefined ? {} : { master: change.master }),
					...(change.given === undefined ? {} : { given: new Map(Object.entries(change.given)) }),
				},
			],
		),
	)
}

/** A component's prop definitions, as the JSON text a row holds; null for none. */
const propsText = (props: ReadonlyArray<PropDef>): string | null =>
	props.length === 0 ? null : JSON.stringify(props)

/** The prop definitions a row's JSON text holds; none when it holds none or is unreadable. */
const propsOfText = (text: string | null): ReadonlyArray<PropDef> => {
	if (text === null) {
		return []
	}
	const read = Schema.decodeOption(Schema.fromJsonString(Schema.Array(PropDefJson)))(text)
	return Option.getOrElse(read, () => [])
}

/** A component's code link, as the JSON text a row holds; null for none. */
const sourceText = (
	source: { readonly path: string; readonly export: string } | null,
): string | null => (source === null ? null : JSON.stringify(source))

/** The code link a row's JSON text holds; none when it holds none. */
const sourceOfText = (
	text: string | null,
): { readonly path: string; readonly export: string } | null => {
	if (text === null) {
		return null
	}
	const read = Schema.decodeOption(
		Schema.fromJsonString(Schema.Struct({ path: Schema.String, export: Schema.String })),
	)(text)
	return Option.getOrElse(read, () => null)
}

/** An instance's prop values, as the JSON text a row holds; null for none. */
const givenText = (given: ReadonlyMap<string, string>): string | null =>
	given.size === 0 ? null : JSON.stringify(Object.fromEntries(given))

/** The prop values a row's JSON text holds; none when it holds none. */
const givenOfText = (text: string | null): ReadonlyMap<string, string> => {
	if (text === null) {
		return noGiven
	}
	const read = Schema.decodeOption(
		Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
	)(text)
	return new Map(Object.entries(Option.getOrElse(read, () => ({}))))
}

const TokenRow = Schema.Struct({
	name: Schema.String,
	value: Schema.String,
	dark: Schema.NullOr(Schema.String),
	modes: Schema.NullOr(Schema.fromJsonString(Schema.Record(Schema.String, Schema.String))),
	description: Schema.NullOr(Schema.String),
	deleted: Flag,
	seq: Schema.Int,
})
const FontRow = Schema.Struct({
	family: Schema.String,
	file: Schema.String,
	faces: Schema.NullOr(Schema.fromJsonString(FontFaces)),
	deleted: Flag,
	seq: Schema.Int,
})
const TextStyleRow = Schema.Struct({
	name: Schema.String,
	fontFamily: Schema.String,
	fontSize: Schema.String,
	fontWeight: Schema.String,
	lineHeight: Schema.String,
	letterSpacing: Schema.String,
	deleted: Flag,
	seq: Schema.Int,
})
const MotionRow = Schema.Struct({
	name: Schema.String,
	steps: Schema.fromJsonString(Schema.Array(MotionStep)),
	deleted: Flag,
	seq: Schema.Int,
})
const Seen = Schema.Struct({ id: Schema.String })

export const pagesOf = (sql: Sql, file: string, after: number) =>
	rows(
		sql,
		PageRow,
		"SELECT page AS id, name, place, deleted, background, ruler_guides AS guides, seq FROM design_pages WHERE file = ? AND seq > ?",
		file,
		after,
	)

export const layersOf = (sql: Sql, file: string, after: number) =>
	rows(
		sql,
		LayerRow,
		`SELECT layer AS id, kind, page, parent, place, name, content, runs, deleted, hidden, locked, component, opening, around, master, parts, given, props, source, styles,
			text_style AS textStyle, link, guides, export_settings AS exportSettings, seq
		FROM design_layers WHERE file = ? AND seq > ?`,
		file,
		after,
	).map(({ runs, parts, given, opening, around, props, source, ...layer }) => ({
		...layer,
		...(runs !== null && { runs }),
		opening: opening === 1,
		around: around === 1,
		props: propsOfText(props),
		source: sourceOfText(source),
		parts: partsOfText(parts),
		given: givenOfText(given),
	}))

export const tokensOf = (sql: Sql, file: string, after: number) =>
	rows(
		sql,
		TokenRow,
		"SELECT token AS name, value, dark, modes, description, deleted, seq FROM design_tokens WHERE file = ? AND seq > ?",
		file,
		after,
	).map(({ description, dark, modes, ...token }) => ({
		...token,
		...(dark !== null && { dark }),
		...(modes !== null && { modes }),
		...(description !== null && { description }),
	}))

export const fontsOf = (sql: Sql, file: string, after: number) =>
	rows(
		sql,
		FontRow,
		"SELECT family, address AS file, faces, deleted, seq FROM design_fonts WHERE file = ? AND seq > ?",
		file,
		after,
	).map(({ faces, ...font }) => ({ ...font, ...(faces !== null && { faces }) }))

export const textStylesOf = (sql: Sql, file: string, after: number) =>
	rows(
		sql,
		TextStyleRow,
		`SELECT style AS name, font_family AS fontFamily, font_size AS fontSize, font_weight AS fontWeight,
			line_height AS lineHeight, letter_spacing AS letterSpacing, deleted, seq
		FROM design_text_styles WHERE file = ? AND seq > ?`,
		file,
		after,
	)

export const motionsOf = (sql: Sql, file: string, after: number) =>
	rows(
		sql,
		MotionRow,
		"SELECT motion AS name, steps, deleted, seq FROM design_motions WHERE file = ? AND seq > ?",
		file,
		after,
	)

export const canvasOf = (sql: Sql, file: string): Canvas => ({
	pages: new Map(
		pagesOf(sql, file, 0).map(
			({ seq: _, deleted, background, guides, ...page }): [string, Page] => [
				page.id,
				{
					...page,
					deleted: deleted === 1,
					...(background === null ? {} : { background }),
					...(guides === null ? {} : { guides }),
				},
			],
		),
	),
	layers: new Map(
		layersOf(sql, file, 0).map(
			({ seq: _, deleted, hidden, locked, component, styles, ...layer }): [string, Layer] => [
				layer.id,
				{
					...layer,
					deleted: deleted === 1,
					hidden: hidden === 1,
					locked: locked === 1,
					component: component === 1,
					styles: new Map(Object.entries(styles)),
				},
			],
		),
	),
	tokens: new Map(
		tokensOf(sql, file, 0).map(({ seq: _, deleted, ...token }): [string, Token] => [
			token.name,
			{ ...token, deleted: deleted === 1 },
		]),
	),
	fonts: new Map(
		fontsOf(sql, file, 0).map(({ seq: _, deleted, ...font }): [string, Font] => [
			font.family,
			{ ...font, deleted: deleted === 1 },
		]),
	),
	textStyles: new Map(
		textStylesOf(sql, file, 0).map(({ seq: _, deleted, ...style }): [string, TextStyle] => [
			style.name,
			{ ...style, deleted: deleted === 1 },
		]),
	),
	motions: new Map(
		motionsOf(sql, file, 0).map(({ seq: _, deleted, ...motion }): [string, Motion] => [
			motion.name,
			{ ...motion, deleted: deleted === 1 },
		]),
	),
	seen: new Set(
		rows(sql, Seen, "SELECT id FROM design_ops WHERE file = ?", file).map((op) => op.id),
	),
})

const writePage = (sql: Sql, file: string, page: Page, seq: number) =>
	sql.run(
		`INSERT INTO design_pages (file, page, name, place, deleted, background, ruler_guides, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (file, page) DO UPDATE SET name = excluded.name, place = excluded.place,
			deleted = excluded.deleted, background = excluded.background,
			ruler_guides = excluded.ruler_guides, seq = excluded.seq`,
		file,
		page.id,
		page.name,
		page.place,
		page.deleted ? 1 : 0,
		page.background ?? null,
		page.guides ?? null,
		seq,
	)

const writeToken = (sql: Sql, file: string, token: Token, seq: number) =>
	sql.run(
		`INSERT INTO design_tokens (file, token, value, dark, modes, description, deleted, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (file, token) DO UPDATE SET value = excluded.value, dark = excluded.dark, modes = excluded.modes, description = excluded.description, deleted = excluded.deleted,
			seq = excluded.seq`,
		file,
		token.name,
		token.value,
		token.dark ?? null,
		token.modes === undefined ? null : JSON.stringify(token.modes),
		token.description ?? null,
		token.deleted ? 1 : 0,
		seq,
	)

const writeFont = (sql: Sql, file: string, font: Font, seq: number) =>
	sql.run(
		`INSERT INTO design_fonts (file, family, address, faces, deleted, seq) VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT (file, family) DO UPDATE SET address = excluded.address, faces = excluded.faces, deleted = excluded.deleted,
			seq = excluded.seq`,
		file,
		font.family,
		font.file,
		font.faces === undefined ? null : JSON.stringify(font.faces),
		font.deleted ? 1 : 0,
		seq,
	)

const writeTextStyle = (sql: Sql, file: string, style: TextStyle, seq: number) =>
	sql.run(
		`INSERT INTO design_text_styles (file, style, font_family, font_size, font_weight, line_height,
			letter_spacing, deleted, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (file, style) DO UPDATE SET font_family = excluded.font_family,
			font_size = excluded.font_size, font_weight = excluded.font_weight,
			line_height = excluded.line_height, letter_spacing = excluded.letter_spacing,
			deleted = excluded.deleted, seq = excluded.seq`,
		file,
		style.name,
		style.fontFamily,
		style.fontSize,
		style.fontWeight,
		style.lineHeight,
		style.letterSpacing,
		style.deleted ? 1 : 0,
		seq,
	)

const writeMotion = (sql: Sql, file: string, motion: Motion, seq: number) =>
	sql.run(
		`INSERT INTO design_motions (file, motion, steps, deleted, seq) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (file, motion) DO UPDATE SET steps = excluded.steps, deleted = excluded.deleted,
			seq = excluded.seq`,
		file,
		motion.name,
		JSON.stringify(motion.steps),
		motion.deleted ? 1 : 0,
		seq,
	)

const sameTextStyle = (one: TextStyle, other: TextStyle): boolean =>
	one.fontFamily === other.fontFamily &&
	one.fontSize === other.fontSize &&
	one.fontWeight === other.fontWeight &&
	one.lineHeight === other.lineHeight &&
	one.letterSpacing === other.letterSpacing &&
	one.deleted === other.deleted

const writeLayer = (sql: Sql, file: string, layer: Layer, kind: LayerKind, seq: number) =>
	sql.run(
		`INSERT INTO design_layers (file, layer, kind, page, parent, place, name, content, runs, deleted, hidden, locked, component, opening, around, master, parts, given, props, source, styles, text_style, link, guides, export_settings, seq)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (file, layer) DO UPDATE SET page = excluded.page, parent = excluded.parent,
			place = excluded.place, name = excluded.name, content = excluded.content, runs = excluded.runs,
			deleted = excluded.deleted, hidden = excluded.hidden, locked = excluded.locked,
			component = excluded.component, opening = excluded.opening, around = excluded.around, master = excluded.master,
			parts = excluded.parts, given = excluded.given, props = excluded.props, source = excluded.source,
			styles = excluded.styles, text_style = excluded.text_style,
			link = excluded.link, guides = excluded.guides, export_settings=excluded.export_settings, seq = excluded.seq`,
		file,
		layer.id,
		kind,
		layer.page,
		layer.parent,
		layer.place,
		layer.name,
		layer.content,
		layer.runs === undefined ? null : JSON.stringify(layer.runs),
		layer.deleted ? 1 : 0,
		layer.hidden ? 1 : 0,
		layer.locked ? 1 : 0,
		layer.component ? 1 : 0,
		layer.opening ? 1 : 0,
		layer.around ? 1 : 0,
		layer.master,
		partsText(layer.parts),
		givenText(layer.given),
		propsText(layer.props),
		sourceText(layer.source),
		JSON.stringify(Object.fromEntries(layer.styles)),
		layer.textStyle,
		layer.link,
		layer.guides,
		layer.exportSettings ?? null,
		seq,
	)

/** The id of the page every design file starts with. */
export const FIRST_PAGE = "page-1"

/** The file's counters; a file opened for the first time gets its first page. */
export const opened = (sql: Sql, file: string) => {
	const [head] = rows(sql, HeadRow, "SELECT seq, kept FROM design_heads WHERE file = ?", file)
	if (head !== undefined) {
		return head
	}
	writePage(sql, file, { id: FIRST_PAGE, name: "Page 1", place: "i", deleted: false }, 1)
	sql.run("INSERT INTO design_heads (file, seq, kept) VALUES (?, 1, 0)", file)
	return { seq: 1, kept: 0 }
}

// ---- Versions -------------------------------------------------------------------------------

const Version = Schema.fromJsonString(
	Schema.Struct({
		pages: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				name: Schema.String,
				place: Schema.String,
				deleted: Schema.Boolean,
				// versions kept before pages had a background hold none
				background: Schema.optional(Schema.String),
				// and those kept before ruler guides hold none of those
				guides: Schema.optional(Schema.String),
			}),
		),
		layers: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				kind: Schema.String,
				page: Schema.NullOr(Schema.String),
				parent: Schema.NullOr(Schema.String),
				place: Schema.String,
				name: Schema.String,
				content: Schema.String,
				runs: Schema.optional(Schema.Array(Run)),
				deleted: Schema.Boolean,
				// versions kept before layers could be hidden or locked hold neither
				hidden: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
				locked: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
				// nor components and instances, before there were any
				component: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
				// nor slots
				opening: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
				// nor a frame made of its own about what was added on empty canvas
				around: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
				master: Schema.NullOr(Schema.String).pipe(
					Schema.withDecodingDefaultKey(Effect.succeed(null)),
				),
				// nor what an instance changes of its component's layers, before there were any
				parts: Schema.Record(Schema.String, PartChanges).pipe(
					Schema.withDecodingDefaultKey(Effect.succeed({})),
				),
				// nor prop values
				given: Schema.Record(Schema.String, Schema.String).pipe(
					Schema.withDecodingDefaultKey(Effect.succeed({})),
				),
				// nor the inputs a component accepts, before there were any, as the door wrote them
				props: Schema.Array(PropDefJson).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
				// nor the code link
				source: Schema.NullOr(Schema.Struct({ path: Schema.String, export: Schema.String })).pipe(
					Schema.withDecodingDefaultKey(Effect.succeed(null)),
				),
				styles: Schema.Record(Schema.String, Schema.String),
				// nor text styles, before a file had any
				textStyle: Schema.NullOr(Schema.String).pipe(
					Schema.withDecodingDefaultKey(Effect.succeed(null)),
				),
				// nor links, before a layer could have one
				link: Schema.NullOr(Schema.String).pipe(
					Schema.withDecodingDefaultKey(Effect.succeed(null)),
				),
				exportSettings: Schema.NullOr(Schema.String).pipe(
					Schema.withDecodingDefaultKey(Effect.succeed(null)),
				),
				// nor layout guides
				guides: Schema.NullOr(Schema.String).pipe(
					Schema.withDecodingDefaultKey(Effect.succeed(null)),
				),
			}),
		),
		// versions kept before a file had tokens hold none
		tokens: Schema.Array(
			Schema.Struct({
				name: Schema.String,
				value: Schema.String,
				dark: Schema.optional(Schema.String),
				modes: Schema.optional(Schema.Record(Schema.String, Schema.String)),
				description: Schema.optional(Schema.String),
				deleted: Schema.Boolean,
			}),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		// nor fonts, before a file could carry any
		fonts: Schema.Array(
			Schema.Struct({
				family: Schema.String,
				file: Schema.String,
				faces: Schema.optional(FontFaces),
				deleted: Schema.Boolean,
			}),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		// nor text styles
		textStyles: Schema.Array(
			Schema.Struct({
				name: Schema.String,
				fontFamily: Schema.String,
				fontSize: Schema.String,
				fontWeight: Schema.String,
				lineHeight: Schema.String,
				letterSpacing: Schema.String,
				deleted: Schema.Boolean,
			}),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		// nor motions
		motions: Schema.Array(
			Schema.Struct({
				name: Schema.String,
				steps: Schema.Array(MotionStep),
				deleted: Schema.Boolean,
			}),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
)

/** What one change of a drawn layer is, as a version's JSON holds it. */
type KeptChange = {
	styles?: Record<string, string> | undefined
	content?: string | undefined
	runs?: ReadonlyArray<Run> | undefined
	hidden?: boolean | undefined
	master?: string | undefined
	given?: Record<string, string> | undefined
}

/** A layer as a version's JSON holds it. */
type KeptLayer = Omit<Layer, "styles" | "parts" | "given" | "runs"> & {
	styles: Record<string, string>
	parts: Record<string, KeptChange>
	given: Record<string, string>
	runs?: ReadonlyArray<Run> | undefined
}

/** A layer a version holds, as the engine holds one: its maps made. */
const keptLayer = (layer: KeptLayer): Layer => {
	const made: Layer = {
		...layer,
		runs: layer.runs,
		styles: new Map(Object.entries(layer.styles)),
		given: new Map(Object.entries(layer.given)),
		parts: new Map(
			Object.entries(layer.parts).map(([path, change]): [string, PartOverride] => {
				const made: Writable<PartOverride> = {}
				if (change.styles !== undefined) {
					made.styles = new Map(Object.entries(change.styles))
				}
				if (change.content !== undefined) {
					made.content = change.content
				}
				if (change.runs !== undefined) {
					made.runs = change.runs
				}
				if (change.hidden !== undefined) {
					made.hidden = change.hidden
				}
				if (change.master !== undefined) {
					made.master = change.master
				}
				if (change.given !== undefined) {
					made.given = new Map(Object.entries(change.given))
				}
				return [path, made]
			}),
		),
	}
	return made
}

const VersionRow = Schema.Struct({ canvas: Version })

/** The canvas kept as the version under a mark; undefined when it is not kept. */
export const versionOf = (sql: Sql, file: string, mark: number): Canvas | undefined => {
	const [kept] = rows(
		sql,
		VersionRow,
		"SELECT canvas FROM design_versions WHERE file = ? AND mark = ?",
		file,
		mark,
	)
	return kept === undefined ? undefined : unpack(kept.canvas)
}

export const readVersion = (text: string) => unpack(Schema.decodeSync(Version)(text))

const unpack = (canvas: typeof Version.Type): Canvas => {
	return {
		pages: new Map(canvas.pages.map((page) => [page.id, page])),
		layers: new Map(canvas.layers.map((layer): [string, Layer] => [layer.id, keptLayer(layer)])),
		tokens: new Map(canvas.tokens.map((token) => [token.name, token])),
		fonts: new Map(canvas.fonts.map((font) => [font.family, font])),
		textStyles: new Map(canvas.textStyles.map((style) => [style.name, style])),
		motions: new Map(canvas.motions.map((motion) => [motion.name, motion])),
		seen: new Set(),
	}
}

/** Whether the version under a mark is kept. */
export const hasVersion = (sql: Sql, file: string, mark: number): boolean =>
	rows(
		sql,
		Schema.Struct({ mark: Schema.Int }),
		"SELECT mark FROM design_versions WHERE file = ? AND mark = ?",
		file,
		mark,
	).length > 0

/** Keeps a canvas as the version under a mark; one kept under it already stays as it is. */
/** A canvas whole, as one version's row holds it. */
export const versionText = (canvas: Canvas): string =>
	Schema.encodeSync(Version)({
		pages: [...canvas.pages.values()],
		layers: [...canvas.layers.values()].map((layer) => ({
			...layer,
			exportSettings: layer.exportSettings ?? null,
			runs: layer.runs,
			styles: Object.fromEntries(layer.styles),
			given: Object.fromEntries(layer.given),
			parts: Object.fromEntries(
				[...layer.parts].map(([path, change]) => {
					const made: KeptChange = {}
					if (change.styles !== undefined) {
						made.styles = Object.fromEntries(change.styles)
					}
					if (change.content !== undefined) {
						made.content = change.content
					}
					if (change.runs !== undefined) {
						made.runs = [...change.runs]
					}
					if (change.hidden !== undefined) {
						made.hidden = change.hidden
					}
					if (change.master !== undefined) {
						made.master = change.master
					}
					if (change.given !== undefined) {
						made.given = Object.fromEntries(change.given)
					}
					return [path, made]
				}),
			),
		})),
		tokens: [...canvas.tokens.values()],
		fonts: [...canvas.fonts.values()],
		textStyles: [...canvas.textStyles.values()],
		motions: [...canvas.motions.values()],
	})

/** How many bytes a version's row holds for this text. */
export const versionBytes = (text: string): number =>
	// every character is at most three bytes: most texts are settled without being encoded
	text.length * 3 <= VERSION_BYTES ? text.length : new TextEncoder().encode(text).length

/**
 * The most one version's row may hold, in bytes. A version is the canvas whole, and the
 * storage refuses a row past its limit (2 MB by its strictest account): a file grown past that
 * could never be edited again. Half of it leaves room for what a row costs beside its text.
 */
export const VERSION_BYTES = 1_000_000

/** Keeps a version; `text` is the canvas as `versionText` gives it, when the caller has it. */
export const keepVersion = (
	sql: Sql,
	file: string,
	mark: number,
	canvas: Canvas,
	text = versionText(canvas),
): void => {
	sql.run(
		"INSERT INTO design_versions (file, mark, canvas) VALUES (?, ?, ?) ON CONFLICT (file, mark) DO NOTHING",
		file,
		mark,
		text,
	)
}

const samePage = (one: Page, other: Page): boolean =>
	one.name === other.name &&
	one.place === other.place &&
	one.deleted === other.deleted &&
	(one.background ?? "") === (other.background ?? "") &&
	(one.guides ?? "") === (other.guides ?? "")

export const sameGiven = (
	one: ReadonlyMap<string, string> | undefined,
	other: ReadonlyMap<string, string> | undefined,
): boolean => {
	const left = one ?? noGiven
	const right = other ?? noGiven
	return left.size === right.size && [...left].every(([prop, value]) => right.get(prop) === value)
}

export const sameParts = (
	one: ReadonlyMap<string, PartOverride> | undefined,
	other: ReadonlyMap<string, PartOverride> | undefined,
): boolean => {
	const left = one ?? noParts
	const right = other ?? noParts
	return (
		left.size === right.size &&
		[...left].every(([path, change]) => {
			const held = right.get(path)
			return (
				held !== undefined &&
				(held.content ?? undefined) === (change.content ?? undefined) &&
				(held.hidden ?? undefined) === (change.hidden ?? undefined) &&
				(held.master ?? undefined) === (change.master ?? undefined) &&
				sameRuns(change.runs, held.runs) &&
				sameGiven(change.given, held.given) &&
				(change.styles?.size ?? 0) === (held.styles?.size ?? 0) &&
				[...(change.styles ?? [])].every(([prop, value]) => held.styles?.get(prop) === value)
			)
		})
	)
}

const sameLayer = (one: Layer, other: Layer): boolean =>
	one.page === other.page &&
	one.parent === other.parent &&
	one.place === other.place &&
	one.name === other.name &&
	one.content === other.content &&
	sameRuns(one.runs, other.runs) &&
	one.deleted === other.deleted &&
	one.hidden === other.hidden &&
	one.locked === other.locked &&
	one.component === other.component &&
	one.opening === other.opening &&
	one.around === other.around &&
	one.master === other.master &&
	one.textStyle === other.textStyle &&
	one.link === other.link &&
	(one.exportSettings ?? null) === (other.exportSettings ?? null) &&
	one.guides === other.guides &&
	sameGiven(one.given, other.given) &&
	sameParts(one.parts, other.parts) &&
	JSON.stringify(one.props ?? []) === JSON.stringify(other.props ?? []) &&
	JSON.stringify(one.source ?? null) === JSON.stringify(other.source ?? null) &&
	one.styles.size === other.styles.size &&
	[...one.styles].every(([prop, value]) => other.styles.get(prop) === value)

/**
 * Makes the rows the version under a mark. Answers false when that version is not kept.
 */
export const show = (sql: Sql, file: string, mark: number): boolean => {
	const kept = versionOf(sql, file, mark)
	if (kept === undefined) {
		return false
	}
	const { seq } = opened(sql, file)
	writeCanvas(sql, file, { now: canvasOf(sql, file), next: kept, seq })
	return true
}

/**
 * Makes the rows `next`, from the canvas they hold `now`: what differs is written at the edit count
 * after `seq`, and what `next` does not hold is marked deleted, so every screen is told. What an
 * edit left alone is the same object in both, and costs nothing to compare.
 */
export const writeCanvas = (
	sql: Sql,
	file: string,
	{ now, next, seq: was }: { readonly now: Canvas; readonly next: Canvas; readonly seq: number },
): void => {
	const seq = was + 1
	let wrote = false
	const { pages, layers, tokens, fonts, textStyles: styles, motions } = next
	for (const page of pages.values()) {
		const held = now.pages.get(page.id)
		if (held === undefined || !samePage(held, page)) {
			writePage(sql, file, page, seq)
			wrote = true
		}
	}
	for (const page of now.pages.values()) {
		if (!pages.has(page.id) && !page.deleted) {
			writePage(sql, file, { ...page, deleted: true }, seq)
			wrote = true
		}
	}
	for (const layer of layers.values()) {
		const held = now.layers.get(layer.id)
		if (held !== layer && (held === undefined || !sameLayer(held, layer))) {
			writeLayer(sql, file, layer, layer.kind, seq)
			wrote = true
		}
	}
	for (const layer of now.layers.values()) {
		if (!layers.has(layer.id) && !layer.deleted) {
			writeLayer(sql, file, { ...layer, deleted: true }, layer.kind, seq)
			wrote = true
		}
	}
	for (const token of tokens.values()) {
		const held = now.tokens.get(token.name)
		if (
			held === undefined ||
			held.value !== token.value ||
			held.dark !== token.dark ||
			!sameModes(held.modes, token.modes) ||
			held.description !== token.description ||
			held.deleted !== token.deleted
		) {
			writeToken(sql, file, token, seq)
			wrote = true
		}
	}
	for (const token of now.tokens.values()) {
		if (!tokens.has(token.name) && !token.deleted) {
			writeToken(sql, file, { ...token, deleted: true }, seq)
			wrote = true
		}
	}
	for (const font of fonts.values()) {
		const held = now.fonts.get(font.family)
		if (
			held === undefined ||
			held.file !== font.file ||
			held.deleted !== font.deleted ||
			!sameFaces(held.faces, font.faces)
		) {
			writeFont(sql, file, font, seq)
			wrote = true
		}
	}
	for (const font of now.fonts.values()) {
		if (!fonts.has(font.family) && !font.deleted) {
			writeFont(sql, file, { ...font, deleted: true }, seq)
			wrote = true
		}
	}
	for (const style of styles.values()) {
		const held = now.textStyles.get(style.name)
		if (held === undefined || !sameTextStyle(held, style)) {
			writeTextStyle(sql, file, style, seq)
			wrote = true
		}
	}
	for (const style of now.textStyles.values()) {
		if (!styles.has(style.name) && !style.deleted) {
			writeTextStyle(sql, file, { ...style, deleted: true }, seq)
			wrote = true
		}
	}
	for (const motion of motions.values()) {
		const held = now.motions.get(motion.name)
		if (
			held === undefined ||
			held.deleted !== motion.deleted ||
			!sameSteps(held.steps, motion.steps)
		) {
			writeMotion(sql, file, motion, seq)
			wrote = true
		}
	}
	for (const motion of now.motions.values()) {
		if (!motions.has(motion.name) && !motion.deleted) {
			writeMotion(sql, file, { ...motion, deleted: true }, seq)
			wrote = true
		}
	}
	if (wrote) {
		sql.run("UPDATE design_heads SET seq = ? WHERE file = ?", seq, file)
		keepWords(sql, file)
	}
}

/** WORDS: the most of a design's words a search holds, as of a whiteboard's. */
const WORDS = 100_000

/** What a search finds a design by, besides its title: the words of its texts, as they are drawn. */
const keepWords = (sql: Sql, file: string) => {
	const words = rows(
		sql,
		Schema.Struct({ content: Schema.String }),
		"SELECT content FROM design_layers WHERE file = ? AND kind = 'text' AND deleted = 0 ORDER BY page, parent, place",
		file,
	)
		.flatMap((row) => (row.content.trim() === "" ? [] : [row.content.trim()]))
		.join(" ")
		.slice(0, WORDS)
	sql.run("UPDATE docs SET words = ?1 WHERE id = ?2 AND words <> ?1", words, file)
}

/** The versions of a file ?1 that a public link shows: its label may be gone, and the link still opens it. */
const SHARED = `SELECT CAST(version AS INTEGER) FROM public_links
	WHERE kind = 'design' AND item = ?1 AND version IS NOT NULL AND revoked_at IS NULL`

/** Drops the versions no line of the file's history names, but the one shown, those shared and those with a label. */
export const dropUnnamed = (sql: Sql, file: string, shown: number): void =>
	sql.run(
		`DELETE FROM design_versions WHERE file = ?1 AND mark <> ?2 AND label IS NULL AND mark NOT IN (
			SELECT CAST(was AS INTEGER) FROM changes
				WHERE type = 'doc' AND record = ?1 AND field = 'canvas' AND was IS NOT NULL
			UNION SELECT CAST(now AS INTEGER) FROM changes
				WHERE type = 'doc' AND record = ?1 AND field = 'canvas' AND now IS NOT NULL)
			AND mark NOT IN (${SHARED})`,
		file,
		shown,
	)

/** Keeps only the newest `keep` versions of a file, and every one shared or with a label beside them. */
export const dropOld = (sql: Sql, file: string, keep: number): void =>
	sql.run(
		`DELETE FROM design_versions WHERE file = ?1 AND label IS NULL AND mark NOT IN (
			SELECT mark FROM design_versions WHERE file = ?1 AND label IS NULL ORDER BY mark DESC LIMIT ?2)
			AND mark NOT IN (${SHARED})`,
		file,
		keep,
	)
