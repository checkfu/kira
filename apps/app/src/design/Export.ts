import { DRAWN_STYLE } from "@kira/board/Alone"
import { fontRule } from "@kira/board/FontFile"
import type { FontSource } from "@kira/board/FontFile"
import { covers } from "../PageFaces.ts"
import type { Face } from "../PageFaces.ts"
import { isFamily } from "./Fonts.ts"

/** A stored file's address in a layer's HTML: an image's, or a fill's in its style. */
const STORED_SRC = /src="(\/api\/files\/[\w-]{1,80})"/gu
const STORED_URL = /url\((?:&quot;|")(\/api\/files\/[\w-]{1,80})(?:&quot;|")\)/gu

/** The stored pictures a layer's HTML draws, each once: as images, or as fills. */
export const storedIn = (html: string): ReadonlyArray<string> => [
	...new Set(
		[...html.matchAll(STORED_SRC), ...html.matchAll(STORED_URL)].map((found) => found[1] ?? ""),
	),
]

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

/** A font the design carries, as the picture is given it: its family, and its bytes as data. */
export interface HeldFont extends Omit<FontSource, "file"> {
	readonly data: string
	/** the letters it has, as a `unicode-range`: left out, every letter */
	readonly range?: string
}

/**
 * What the stage's page gives every layer, so a picture or a page of one is the size it is on the
 * stage: a box holds its padding and border within its size, and a hidden layer is not drawn
 * whatever its display is.
 */
export const DRAWN_RULES =
	"*, *::before, *::after { box-sizing: border-box; } [hidden] { display: none !important; } [data-kind=frame]:empty { contain: size; }"

/** How words that say nothing of their type are written, as a style's text. */
export const DRAWN_WORDS = Object.entries(DRAWN_STYLE)
	.map(([name, value]) => `${name}: ${value}`)
	.join("; ")

/**
 * The app's own fonts that a layer's HTML is written in: those with a letter it uses, of the
 * family words are in when they name none, or one it names.
 */
export const appFacesIn = (html: string, faces: ReadonlyArray<Face>): ReadonlyArray<Face> => {
	const letters = new Set(
		Array.from(html.replaceAll(/<[^>]*>/gu, "").trim(), (letter) => letter.codePointAt(0) ?? 0),
	)
	return faces.filter(
		({ family, range }) =>
			letters.size > 0 &&
			(DRAWN_WORDS.includes(family) || html.includes(family)) &&
			covers(range, letters),
	)
}

/** A layer's HTML as a picture holds it: its stored pictures as bytes, and its `img` closed for XML. */
export const filled = (html: string, held: ReadonlyMap<string, string>): string =>
	withHeld(html, held).replaceAll(/<img([^>]*)>/gu, "<img$1/>")

/**
 * A layer's HTML with each stored picture given as its bytes (`held`, by address); one not
 * held is left out, or with `from` read from there.
 */
const withHeld = (html: string, held: ReadonlyMap<string, string>, from?: string) => {
	const at = (src: string) => held.get(src) ?? (from === undefined ? "" : `${from}${src}`)
	return (
		html
			.replaceAll(STORED_SRC, (_, src: string) => `src="${at(src)}"`)
			// a fill's picture, in a style attribute, is written with &quot; around it
			.replaceAll(STORED_URL, (_, src: string) => `url(&quot;${at(src)}&quot;)`)
	)
}

/** How much a page of HTML holds of its pictures as bytes; past it, a picture is read from Kira. */
export const HELD_CAP = 20 * 1024 * 1024

/** The pictures read, by address, kept in order while their bytes stay within `cap`. */
export const heldWithin = (
	read: ReadonlyArray<readonly [string, string]>,
	cap = HELD_CAP,
): ReadonlyMap<string, string> => {
	const kept = new Map<string, string>()
	let total = 0
	for (const [src, data] of read) {
		if (total + data.length <= cap) {
			total += data.length
			kept.set(src, data)
		}
	}
	return kept
}

/** Words put in HTML as text: nothing in them is read as markup. */
const escaped = (words: string) =>
	words.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

/**
 * A layer's HTML as a page of its own, to open in any browser with nothing else beside it: its
 * stored pictures and the fonts it names held in it as bytes, as a picture holds them, so it
 * fetches nothing. A picture not held (past HELD_CAP) is read from Kira at `from`, and the page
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
			: `<!-- ${away === 1 ? "One picture was" : `${away} pictures were`} too large to hold in this file: ${away === 1 ? "it is" : "they are"} read from Kira, by whoever may see it. -->\n`
	return (
		`<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n` +
		`<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
		`<title>${escaped(name)}</title>\n<style>${DRAWN_RULES} body { margin: 0; display: flex; align-items: flex-start; ${DRAWN_WORDS}; }</style>\n` +
		`${facesOf(fonts)}\n</head>\n<body>\n${note}${withHeld(html, held, from)}\n</body>\n</html>\n`
	)
}

/** A font's rule, for these letters only. */
const ranged = (rule: string, range: string | undefined) =>
	range !== undefined && /^[\dA-F?U+,\s-]+$/iu.test(range)
		? rule.replace(/\}$/u, `unicode-range: ${range}; }`)
		: rule

/**
 * The rules that give a picture its fonts. A family is a plain name (the board's checkFamily),
 * and the data is base64 of the font's bytes, so neither needs escaping in the rule.
 */
export const facesOf = (fonts: ReadonlyArray<HeldFont>): string =>
	fonts.length === 0
		? ""
		: `<style>${fonts
				.flatMap((font) =>
					isFamily(font.family) && /^data:[\w/+.-]+;base64,[\w+/=]*$/u.test(font.data)
						? [ranged(fontRule(font, font.data), font.range)]
						: [],
				)
				.join(" ")}</style>`
