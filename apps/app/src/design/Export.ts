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

/** A font the design carries, as the picture is given it: its family, and its bytes as data. */
export interface HeldFont {
	readonly family: string
	readonly data: string
}

/**
 * A layer's HTML as one picture: an SVG of its size that holds the HTML as it is drawn. A
 * picture fetches nothing, so each stored picture in it is given as its bytes (`held`, by
 * address); one not given is left out. So is each font the design carries that it names:
 * given as its bytes (`fonts`), in a rule of the picture's own. The HTML is the board's own
 * writing: only its `img` needs closing to be read as XML.
 */
export const pictureOf = (
	html: string,
	size: { readonly width: number; readonly height: number },
	held: ReadonlyMap<string, string>,
	fonts: ReadonlyArray<HeldFont> = [],
): string => {
	const width = Math.max(1, Math.round(size.width))
	const height = Math.max(1, Math.round(size.height))
	const body = html
		.replaceAll(STORED_SRC, (_, src: string) => `src="${held.get(src) ?? ""}"`)
		// a fill's picture, in a style attribute, is written with &quot; around it
		.replaceAll(STORED_URL, (_, src: string) => `url(&quot;${held.get(src) ?? ""}&quot;)`)
		.replaceAll(/<img([^>]*)>/gu, "<img$1/>")
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
		`<foreignObject width="100%" height="100%">` +
		`<div xmlns="http://www.w3.org/1999/xhtml" style="width: ${width}px; height: ${height}px; display: flex; align-items: flex-start">${faces(fonts)}${body}</div>` +
		`</foreignObject></svg>`
	)
}

/**
 * The rules that give a picture its fonts. A family is a plain name (the board's checkFamily),
 * and the data is base64 of the font's bytes, so neither needs escaping in the rule.
 */
const faces = (fonts: ReadonlyArray<HeldFont>): string =>
	fonts.length === 0
		? ""
		: `<style>${fonts
				.flatMap((font) =>
					isFamily(font.family) && /^data:[\w/+.-]+;base64,[\w+/=]*$/u.test(font.data)
						? [`@font-face { font-family: "${font.family}"; src: url("${font.data}"); }`]
						: [],
				)
				.join(" ")}</style>`
