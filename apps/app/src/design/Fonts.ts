import type { CanvasEdited } from "@kira/board/Designs"
import { Effect, Schema, Stream } from "effect"
import { Component, Mount } from "effect/ui"

/**
 * The fonts a design carries, in one place: the files taken as fonts and the family each goes
 * by, how a layer names one, which a layer's HTML names, and holding them in the page's
 * document while the stage draws.
 */

/** A family the board allows (Canvas.ts checkFamily): a plain name, so it is safe in a rule. */
export const isFamily = (family: string) => /^[A-Za-z0-9][A-Za-z0-9 -]{0,39}$/u.test(family)

/** The fonts the file carries, by family, without the deleted. */
export const fontsOf = (canvas: CanvasEdited | undefined) =>
	(canvas?.fonts ?? [])
		.filter((font) => !font.deleted)
		.toSorted((one, other) => (one.family < other.family ? -1 : 1))

/** The kinds Files takes a font as, by the file's ending, for a browser that names none. */
const FONT_KINDS = new Map([
	["woff2", "font/woff2"],
	["woff", "font/woff"],
	["ttf", "font/ttf"],
	["otf", "font/otf"],
])

/** The font files a design may carry, by their ending, as a file input accepts them. */
export const FONT_FILES = [...FONT_KINDS.keys()].map((ending) => `.${ending}`).join(",")

/** The kind a picked file is stored as, if it is a font: as the browser named it, or by its ending. */
export const fontKindOf = (name: string, type: string): string | undefined =>
	type.startsWith("font/") ? type : FONT_KINDS.get(name.split(".").at(-1)?.toLowerCase() ?? "")

/**
 * A font's family from its file's name: "Brand_Display-Bold.woff2" goes by "Brand Display Bold".
 * Only what a family may hold is kept; a name left with nothing is "Font".
 */
export const familyOf = (name: string): string => {
	const words = name
		.replace(/\.[^.]*$/u, "")
		.replaceAll(/[_.-]+/gu, " ")
		.replaceAll(/[^A-Za-z0-9 ]/gu, "")
		.replaceAll(/\s+/gu, " ")
		.trim()
		.slice(0, 40)
		.trim()
	return isFamily(words) ? words : "Font"
}

/** How a layer names a font the design carries: first, with a stack every browser draws after it. */
export const fontStack = (family: string) => `"${family}", system-ui, sans-serif`

/**
 * The fonts a layer's HTML names in its styles, of those the design carries: in a style
 * attribute the board writes a family's quotes as `&quot;`.
 */
export const fontsIn = <F extends { readonly family: string }>(
	html: string,
	fonts: ReadonlyArray<F>,
): ReadonlyArray<F> =>
	fonts.filter(
		(font) => html.includes(`&quot;${font.family}&quot;`) || html.includes(`"${font.family}"`),
	)

/** A font the board let through: a family it allows, from a file of the design's. */
const allowed = (font: { readonly family: string; readonly file: string }) =>
	isFamily(font.family) && /^\/api\/files\/[\w-]{1,80}$/u.test(font.file)

/**
 * Holds the fonts the design carries in the page's document, so its layers are drawn in them:
 * each list it is given (the first, and every change after) is matched, adding what is new and
 * taking out what went, and all of them go when the stage does.
 */
export const CarryFonts = Mount.make(
	"DesignStage.CarryFonts",
	{
		args: {
			fonts: Schema.Array(Schema.Struct({ family: Schema.String, file: Schema.String })),
		},
	},
	(node: HTMLElement, _args, changes) =>
		Effect.acquireRelease(
			Effect.sync(() => new Map<string, FontFace>()),
			(held) =>
				Effect.sync(() => {
					for (const face of held.values()) {
						node.ownerDocument.fonts.delete(face)
					}
				}),
		).pipe(
			Effect.flatMap((held) =>
				Stream.runForEach(changes, ({ fonts }) =>
					Effect.sync(() => {
						const set = node.ownerDocument.fonts
						const wanted = new Map(
							fonts.filter(allowed).map((font) => [`${font.family}|${font.file}`, font]),
						)
						for (const [key, face] of held) {
							if (!wanted.has(key)) {
								set.delete(face)
								held.delete(key)
							}
						}
						for (const [key, font] of wanted) {
							if (!held.has(key)) {
								const face = new FontFace(font.family, `url("${font.file}")`)
								set.add(face)
								held.set(key, face)
								// a file that is not a font is left undrawn; the stack after it draws the words
								face.load().catch(() => undefined)
							}
						}
					}),
				),
			),
			Effect.as(Component.noop),
			Effect.scoped,
		),
)
