import { DRAWN_RULES, DRAWN_WORDS, facesOf, storedIn, withHeld } from "@kira/board/LookDocument"
import type { HeldFont } from "@kira/board/LookDocument"

/** A shader in a layer's HTML, as the board writes one: its settings, then its style, its still look first. */
const SHADER = / data-shader="([^"]*)" style="background-image: linear-gradient\([^)]*\)([^"]*)"/gu
const PX = (prop: string) => new RegExp(`(?:^|[; ])${prop}: (\\d+(?:\\.\\d+)?)px`, "u")

/** How large a shader is painted that is not a set size in pixels: it is stretched to fit. */
const SHADER_SIDE = 512

/**
 * A layer's HTML with each shader in it as a picture of it, for where none can be painted: a
 * saved file, or a picture. `paint` answers a picture's address; a shader it can't paint stays
 * the gradient of its colors.
 */
export const withShots = (
	html: string,
	paint: (
		content: string,
		size: { readonly width: number; readonly height: number },
	) => string | undefined,
): string =>
	html.replaceAll(SHADER, (whole: string, settings: string, style: string) => {
		const side = (prop: string) => Number(PX(prop).exec(style)?.[1] ?? SHADER_SIDE)
		const shot = paint(settings.replaceAll("&quot;", '"').replaceAll("&amp;", "&"), {
			width: side("width"),
			height: side("height"),
		})
		return shot === undefined
			? whole
			: ` data-shader="${settings}" style="background-image: url(&quot;${shot}&quot;); background-size: 100% 100%${style}"`
	})

/** Words put in HTML as text: nothing in them is read as markup. */
const escaped = (words: string) =>
	words.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

/**
 * A layer's HTML as a page of its own, to open in any browser with nothing else beside it: its
 * stored pictures and the fonts it names held in it as bytes, as a picture holds them, so it
 * fetches nothing. A picture not held (past HELD_CAP) is read from kira at `from`, and the page
 * says so. The layer sits at its own size in the page's top left corner.
 */
export const pageOf = (
	html: string,
	name: string,
	held: ReadonlyMap<string, string>,
	fonts: ReadonlyArray<HeldFont>,
	from: string,
): string => {
	const away = storedIn(html).filter((src) => !held.has(src)).length
	const note =
		away === 0
			? ""
			: `<!-- ${away === 1 ? "One picture was" : `${away} pictures were`} too large to hold in this file: ${away === 1 ? "it is" : "they are"} read from kira, by whoever may see it. -->\n`
	return (
		`<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n` +
		`<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
		`<title>${escaped(name)}</title>\n<style>${DRAWN_RULES} body { margin: 0; display: flex; align-items: flex-start; ${DRAWN_WORDS}; }</style>\n` +
		`${facesOf(fonts)}\n</head>\n<body>\n${note}${withHeld(html, held, from)}\n</body>\n</html>\n`
	)
}
