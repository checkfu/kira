/** A stored file's address in a layer's HTML: the only pictures a design draws. */
const STORED_SRC = /src="(\/api\/files\/[\w-]{1,80})"/gu

/** The stored pictures a layer's HTML draws, each once. */
export const storedIn = (html: string): ReadonlyArray<string> => [
	...new Set([...html.matchAll(STORED_SRC)].map((found) => found[1] ?? "")),
]

/**
 * A layer's HTML as one picture: an SVG of its size that holds the HTML as it is drawn. A
 * picture fetches nothing, so each stored picture in it is given as its bytes (`held`, by
 * address); one not given is left out. The HTML is the board's own writing: only its `img`
 * needs closing to be read as XML.
 */
export const pictureOf = (
	html: string,
	size: { readonly width: number; readonly height: number },
	held: ReadonlyMap<string, string>,
): string => {
	const width = Math.max(1, Math.round(size.width))
	const height = Math.max(1, Math.round(size.height))
	const body = html
		.replaceAll(STORED_SRC, (_, src: string) => `src="${held.get(src) ?? ""}"`)
		.replaceAll(/<img([^>]*)>/gu, "<img$1/>")
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
		`<foreignObject width="100%" height="100%">` +
		`<div xmlns="http://www.w3.org/1999/xhtml" style="width: ${width}px; height: ${height}px; display: flex; align-items: flex-start">${body}</div>` +
		`</foreignObject></svg>`
	)
}
