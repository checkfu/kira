import { Schema } from "effect"
import { boardShapes } from "./BoardPaste.ts"
import { Shape } from "./Scene.ts"
import { htmlToShapes, isHtmlLayout } from "./Html.ts"
import { isSvg, svgToShapes } from "./Svg.ts"

// Layers on the system clipboard, so a copy leaves the canvas: as JSON for any app that reads text,
// and as HTML that shows the layers as a picture in a doc or a mail, carrying the same JSON for the
// way back. Reading takes either, SVG text (an icon or a drawing copied from another app), another
// whiteboard's elements, or a piece of a web page as layers; text that holds no layers pastes as a
// text layer. Another design app's layers come as a binary archive in the HTML: `designArchive`
// finds it, and DesignPaste.ts reads it. Pure, with no
// host: the browser's copy and paste events and a phone's clipboard both go through it.

const Layers = /* @__PURE__ */ Schema.Struct({
	type: Schema.Literal("canvas/layers"),
	shapes: Schema.Array(Shape),
})
const decode = /* @__PURE__ */ Schema.decodeUnknownOption(Layers)

/** The drag type layers are dropped on a canvas by, from beside it: their JSON text (`layersJson`). */
export const LAYERS_DRAG = "application/x-canvas-layers"

/** The layers as JSON text, to paste back into a canvas or read anywhere. */
export const layersJson = (shapes: ReadonlyArray<Shape>) =>
	JSON.stringify({ type: "canvas/layers", shapes })

const attr = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll('"', "&quot;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")

/** The layers as HTML: the picture (an SVG document) for other apps, the JSON in an attribute for a canvas. */
export const layersHtml = (shapes: ReadonlyArray<Shape>, svg: string | null) =>
	`<meta charset="utf-8"><div data-canvas-layers="${attr(layersJson(shapes))}">${svg ?? ""}</div>`

const unattr = (text: string) =>
	text
		.replaceAll("&quot;", '"')
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&#39;", "'")
		.replaceAll("&amp;", "&")

const parse = (json: string): ReadonlyArray<Shape> | null => {
	try {
		const layers = decode(JSON.parse(json))
		return layers._tag === "Some" && layers.value.shapes.length > 0 ? layers.value.shapes : null
	} catch {
		return null
	}
}

/**
 * What a paste holds: layers copied from a canvas, or text to make a text layer of. Null for neither.
 * Layers from `outside` a canvas (an SVG) have no place yet: the canvas puts them where the person looks.
 */
export type Pasted =
	| {
			readonly _tag: "Layers"
			readonly shapes: ReadonlyArray<Shape>
			readonly outside?: boolean
			readonly source?: PasteSource
	  }
	| { readonly _tag: "Text"; readonly text: string }

/** Where layers from outside came from, as the import note says it: "Imported from a whiteboard". */
export const PasteSource = /* @__PURE__ */ Schema.Literals([
	"SVG",
	"HTML",
	"a design app",
	"a whiteboard",
])
export type PasteSource = typeof PasteSource.Type

/** An SVG drawing inside HTML, as a web page or another drawing app puts one on the clipboard. */
const svgIn = (html: string) => /<svg[\s>][\s\S]*<\/svg>/iu.exec(html)?.[0]

/**
 * Reads a paste: layers from the HTML or the text, an SVG (a file's text, the plain text, or one in
 * the HTML) or a styled piece of a web page as layers from outside, else the text itself. `name` names an SVG with no title.
 */
export const readPaste = (data: {
	readonly html: string
	readonly text: string
	readonly svg?: string
	readonly name?: string
}): Pasted | null => {
	const marked = /data-canvas-layers="([^"]*)"/u.exec(data.html)?.[1]
	const shapes =
		(marked === undefined ? null : parse(unattr(marked))) ??
		(data.text.trimStart().startsWith("{") ? parse(data.text) : null)
	if (shapes !== null) {
		return { _tag: "Layers", shapes }
	}
	const board = boardShapes(data.text)
	if (board !== null) {
		return { _tag: "Layers", shapes: board, outside: true, source: "a whiteboard" }
	}
	const source = [data.svg, data.text, svgIn(data.html)].find((t) => t !== undefined && isSvg(t))
	const svg = source === undefined ? null : svgToShapes(source, "svg", data.name)
	if (svg !== null) {
		return { _tag: "Layers", shapes: svg, outside: true, source: "SVG" }
	}
	// a piece of a web page, or HTML and CSS written out as text
	const page = [data.html, data.text].find(isHtmlLayout)
	const html = page === undefined ? null : htmlToShapes(page)
	if (html !== null) {
		return { _tag: "Layers", shapes: html, outside: true, source: "HTML" }
	}
	const text = data.text.replaceAll(/\r\n?/gu, "\n").trim()
	return text === "" ? null : { _tag: "Text", text }
}

/**
 * The archive another design app puts in the HTML it copies: base64 in a comment, `(tag)…(/tag)`, whose
 * bytes start with an eight-letter name such as "abc-defg". Null when the HTML holds none.
 */
export const designArchive = (html: string): Uint8Array | null => {
	if (!html.includes("<!--(")) {
		return null
	}
	for (const [, , data] of html
		.replaceAll(/\s+/gu, "")
		.matchAll(/<!--\((\w+)\)([\w+/=-]+)\(\/\1\)-->/gu)) {
		try {
			const binary = atob((data ?? "").replaceAll("-", "+").replaceAll("_", "/"))
			if (binary.length > 12 && /^[a-z]{3}-[a-z.]{4}$/u.test(binary.slice(0, 8))) {
				return Uint8Array.from(binary, (c) => c.charCodeAt(0))
			}
		} catch {
			continue
		}
	}
	return null
}
