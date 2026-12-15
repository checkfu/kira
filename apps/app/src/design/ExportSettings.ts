import { Schema } from "effect"
import { UiSchema } from "effect/ui"

// How a layer is saved: as what, how large and under what name. Each layer picked has a list of
// these, shown in the inspector's Export section; saving writes a file for each. Pure.

export const Format = Schema.Literals(["png", "jpg", "webp", "avif", "svg", "pdf", "html"])
export type Format = typeof Format.Type

export const MIME: Readonly<Record<Format, string>> = {
	png: "image/png",
	jpg: "image/jpeg",
	webp: "image/webp",
	avif: "image/avif",
	svg: "image/svg+xml",
	pdf: "application/pdf",
	html: "text/html",
}

export const FORMAT_NAMES: Readonly<Record<Format, string>> = {
	png: "PNG",
	jpg: "JPG",
	webp: "WebP",
	avif: "AVIF",
	svg: "SVG",
	pdf: "PDF",
	html: "HTML",
}

/** How large a picture is: so many times its drawn size, or at a width or a height in pixels. */
export const ExportSize = UiSchema.TaggedEnum({
	Times: { by: Schema.Finite },
	Width: { px: Schema.Finite },
	Height: { px: Schema.Finite },
})
export type ExportSize = typeof ExportSize.Type

export const ExportSetting = Schema.Struct({
	as: Format,
	size: ExportSize,
	/** what its file's name ends with, after the layer's */
	suffix: Schema.String,
})
export type ExportSetting = typeof ExportSetting.Type

export const SCALES = [0.5, 1, 2, 3, 4] as const

/** What a layer is saved as until something else is chosen. */
export const FIRST_EXPORT: ExportSetting = {
	as: "png",
	size: ExportSize.Times({ by: 2 }),
	suffix: "",
}

/** The most a picture is made wide or high: a browser draws no larger. */
export const WIDEST = 16_000

/** Whether a format is drawn at a size: an SVG and a page of HTML are the size they say. */
export const isSized = (as: Format): boolean => as !== "svg" && as !== "html"

/**
 * The formats a layer may be saved as: `made` are those this browser writes beside the ones all
 * do. Only a drawing is an SVG: anything else in one would show in a browser and nowhere else.
 */
export const formatsFor = (
	kind: string | undefined,
	made: ReadonlyArray<Format>,
): ReadonlyArray<Format> =>
	Format.literals.filter((each) =>
		each === "svg"
			? kind === "vector"
			: each === "webp" || each === "avif"
				? made.includes(each)
				: true,
	)

/** The pixels of a picture drawn at `scale` times a layer's size. */
export interface Pixels {
	readonly width: number
	readonly height: number
}
export const pixelsOf = (
	size: { readonly width: number; readonly height: number },
	scale: number,
): Pixels => ({
	width: Math.max(1, Math.round(size.width * scale)),
	height: Math.max(1, Math.round(size.height * scale)),
})

/** How many times its drawn size a layer is drawn, kept to what a browser draws. */
export const scaleOf = (
	size: ExportSize,
	drawn: { readonly width: number; readonly height: number },
): number => {
	const wanted = ExportSize.match(size, {
		Times: ({ by }) => by,
		Width: ({ px }) => px / Math.max(1, drawn.width),
		Height: ({ px }) => px / Math.max(1, drawn.height),
	})
	return Math.min(wanted, WIDEST / Math.max(1, drawn.width, drawn.height))
}

/** One more setting, after those there: the next size up of the last one's format, and named for it. */
export const another = (settings: ReadonlyArray<ExportSetting>): ExportSetting => {
	const last = settings.at(-1)
	if (last === undefined) {
		return FIRST_EXPORT
	}
	const used = new Set(
		settings.flatMap(({ as, size }) => (as === last.as && size._tag === "Times" ? [size.by] : [])),
	)
	const by = [1, 2, 3, 4, 0.5].find((each) => !used.has(each)) ?? 1
	return { as: last.as, size: ExportSize.Times({ by }), suffix: `@${by}x` }
}

/** A name a file may have: without the marks a computer keeps for itself. */
const plain = (name: string): string => name.replaceAll(/[\\/:*?"<>|\p{Cc}]+/gu, "-").trim()

/** A layer's file name without its ending. */
export const baseName = (name: string): string => plain(name) || "layer"

/** Names each file as asked, and where two would be called the same, the later ones by number. */
export const namedApart = <F extends { readonly name: string; readonly as: Format }>(
	files: ReadonlyArray<F>,
): ReadonlyArray<F> => {
	const taken = new Set<string>()
	return files.map((file) => {
		const base = plain(file.name) || "layer"
		let name = `${base}.${file.as}`
		for (let count = 2; taken.has(name.toLowerCase()); count += 1) {
			name = `${base} ${count}.${file.as}`
		}
		taken.add(name.toLowerCase())
		return { ...file, name }
	})
}

/** Frames as they are read: from the top down, and from the left where they start level. */
export const asRead = <F extends { readonly x: number; readonly y: number }>(
	frames: ReadonlyArray<F>,
): ReadonlyArray<F> => frames.toSorted((one, other) => one.y - other.y || one.x - other.x)
