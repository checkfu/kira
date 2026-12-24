import { DRAWN_STYLE } from "./Alone.ts"
import { PicturesHtml } from "./CanvasHtml.ts"
import { FONT_FAMILY, fontRule } from "./FontFile.ts"
import type { FontSource } from "./FontFile.ts"
import { LOOK_SIDE } from "./Looks.ts"
import type { LayoutLook, PictureLook } from "./Looks.ts"

/**
 * A layer's HTML laid out away from the stage, as a page that has the design open draws it for a
 * picture and as the server's own browser does: the rules it is drawn under, and its pictures and
 * fonts held in it as bytes, so what draws it fetches nothing.
 */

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

/** A font of the app's own: its family, and the letters it has. */
export interface Lettered {
	readonly family: string
	/** its `unicode-range`; empty for every letter */
	readonly range: string
}

/** Whether a `unicode-range` covers any of these letters. */
export const covers = (range: string, letters: ReadonlySet<number>) =>
	range.trim() === "" ||
	range.split(",").some((part) => {
		const [first = "", last = first] = part.trim().replace(/^u\+/iu, "").split("-")
		const from = Number.parseInt(first.replaceAll("?", "0"), 16)
		const to = Number.parseInt(last.replaceAll("?", "F"), 16)
		return [...letters].some((letter) => letter >= from && letter <= to)
	})

/**
 * The app's own fonts that a layer's HTML is written in: those with a letter it uses, of the
 * family words are in when they name none, or one it names.
 */
export const appFacesIn = <F extends Lettered>(
	html: string,
	faces: ReadonlyArray<F>,
): ReadonlyArray<F> => {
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

/** A layer's HTML as a picture holds it: its stored pictures as bytes, and what has no end tag closed for XML. */
export const filled = (html: string, held: ReadonlyMap<string, string>): string =>
	withHeld(html, held).replaceAll(/<(img|input)([^>]*)>/gu, "<$1$2/>")

/**
 * A layer's HTML with each stored picture given as its bytes (`held`, by address); one not
 * held is left out, or with `from` read from there.
 */
export const withHeld = (html: string, held: ReadonlyMap<string, string>, from?: string) => {
	const at = (src: string) => held.get(src) ?? (from === undefined ? "" : `${from}${src}`)
	return (
		html
			.replaceAll(STORED_SRC, (_, src: string) => `src="${at(src)}"`)
			// a fill's picture, in a style attribute, is written with &quot; around it
			.replaceAll(STORED_URL, (_, src: string) => `url(&quot;${at(src)}&quot;)`)
	)
}

/** How much a page of HTML holds of its pictures as bytes; past it, a picture is read from kira. */
const HELD_CAP = 20 * 1024 * 1024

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
					FONT_FAMILY.test(font.family) && /^data:[\w/+.-]+;base64,[\w+/=]*$/u.test(font.data)
						? [ranged(fontRule(font, font.data), font.range)]
						: [],
				)
				.join(" ")}</style>`

/** What holds a picture still: it is of a layer at rest, and not of the first moment of a move. */
const STILL_RULES = " [data-ground] * { transition: none !important; animation: none !important; }"

/** How wide the ground is that a frame is laid on: wider than any, so a frame is its own width. */
export const GROUND = 10_000

/**
 * The rules that show one layer of a ground and nothing else, all of it laid out as it was: what
 * holds the layer is unseen, and neither fades nor cuts it. A box that cuts what it holds may be
 * narrower than that, which one that doesn't is not unless told.
 */
const aloneRules = (layer: string): string => {
	const it = `[data-layer=${JSON.stringify(layer)}]`
	const holding = `[data-layer]:has(${it})`
	return (
		` [data-ground] { visibility: hidden; } ${it} { visibility: visible; }` +
		` ${holding} { opacity: 1 !important; filter: none !important; clip-path: none !important; mix-blend-mode: normal !important; overflow: visible !important; }` +
		` ${holding}[style*="overflow"]:not([style*="min-width"]) { min-width: 0; }` +
		` ${holding}[style*="overflow"]:not([style*="min-height"]) { min-height: 0; }`
	)
}

/**
 * A frame on its ground, with what a page of a design gives its layers when they say nothing; with
 * `alone`, only that layer of it is seen.
 */
export const groundOf = (
	html: PicturesHtml,
	held: ReadonlyMap<string, string>,
	alone?: string,
): PicturesHtml =>
	PicturesHtml.make(
		`<style>${DRAWN_RULES} [data-ground] > * { flex-shrink: 0; }${STILL_RULES}${alone === undefined ? "" : aloneRules(alone)}</style>` +
			`<div data-ground="" style="width: ${GROUND}px; display: flex; align-items: flex-start; ${DRAWN_WORDS}">${filled(html, held)}</div>`,
	)

// ---- For a browser with no page of kira in it ------------------------------------------------

/** Where the page says what it found: base64 of its answer in JSON, on its root element. */
const SAID = "data-look"
/** What a still page says once it is ready, and the box its picture is cut to. */
export const STILL_READY = `html[${SAID}]`
export const STILL_CUT = "#look"

/**
 * What a still page runs, and all it runs. Once its pictures and fonts are ready it measures the
 * layers asked about, as Look.ts does on an open page, or moves the layer into a box of the size
 * its picture is to be; then it says so.
 */
const STILL_SCRIPT = `
const say = (said) =>
	document.documentElement.setAttribute("${SAID}", btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(said)))))
const run = async () => {
	await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)))
	await Promise.all([...document.fonts].map((font) => font.load().catch(() => undefined)))
	const ground = document.querySelector("[data-ground]")
	const layers = new Map([...ground.querySelectorAll("[data-layer]")].map((each) => [each.getAttribute("data-layer"), each]))
	const from = (base, element) => {
		const at = base.getBoundingClientRect()
		const box = element.getBoundingClientRect()
		return { x: box.x - at.x, y: box.y - at.y, width: box.width, height: box.height }
	}
	if (asked.layers !== undefined) {
		const topOf = (element) => {
			let top = element
			for (let above = top.parentElement.closest("[data-layer]"); above !== null; above = top.parentElement.closest("[data-layer]")) top = above
			return top
		}
		return {
			_tag: "Layout",
			layers: asked.layers.flatMap((id) => {
				const element = layers.get(id)
				if (element === undefined || element.getClientRects().length === 0) return []
				const computed = getComputedStyle(element)
				return [{ id, ...from(topOf(element), element), computed: Object.fromEntries(asked.styles.map((prop) => [prop, computed.getPropertyValue(prop)])) }]
			}),
		}
	}
	const cut = document.querySelector("${STILL_CUT}")
	const element = layers.get(asked.layer)
	const layer = element === undefined ? { width: 0, height: 0 } : from(ground, element)
	const x = asked.region?.x ?? 0
	const y = asked.region?.y ?? 0
	const width = Math.min(asked.region?.width ?? layer.width, layer.width - x)
	const height = Math.min(asked.region?.height ?? layer.height, layer.height - y)
	// nothing to draw, or more than a picture holds at this scale: a box not shown has no picture
	if (width < 1 || height < 1 || Math.max(width, height) * asked.scale > ${LOOK_SIDE}) {
		cut.style.display = "none"
		// a PDF would be an empty sheet: it is never ready instead
		return asked.paper ? new Promise(() => {}) : {}
	}
	const whole = (value) => Math.max(1, Math.round(value * asked.scale)) / asked.scale
	cut.style.width = whole(width) + "px"
	cut.style.height = whole(height) + "px"
	ground.style.transform = "translate(" + -(layer.x + x) + "px, " + -(layer.y + y) + "px)"
	if (asked.paper) {
		const sheet = document.createElement("style")
		// a hair taller, so a fraction of a pixel never starts a second sheet
		sheet.textContent = "@page { margin: 0; size: " + cut.style.width + " " + (parseFloat(cut.style.height) + 0.5) + "px; }"
		document.head.append(sheet)
	}
	return {}
}
run().catch(() => ({})).then(say)
`

/**
 * A look as a page of its own, for a browser that has nothing of kira's: it holds all it draws, and
 * its policy lets it fetch nothing and run nothing but the script here, named by `nonce`.
 */
export const stillPage = (
	look: PictureLook | LayoutLook,
	held: ReadonlyMap<string, string>,
	fonts: ReadonlyArray<HeldFont>,
	nonce: string,
	/** for a PDF: the sheet is the size of the layer */
	paper = false,
): string => {
	const { html, fonts: _fonts, _tag, ...asked } = look
	// "<" is written so that nothing asked for can end the script
	const said = JSON.stringify({ ...asked, paper }).replaceAll("<", String.raw`\u003c`)
	return (
		`<!DOCTYPE html><html><head><meta charset="utf-8">` +
		`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">` +
		`<style>html, body { margin: 0; background: transparent; } ${STILL_CUT} { position: relative; overflow: hidden; width: 1px; height: 1px; }</style>${facesOf(fonts)}</head>` +
		`<body><div id="${STILL_CUT.slice(1)}">${groundOf(html, held, look._tag === "Picture" && look.alone === true ? look.layer : undefined)}</div>` +
		`<script nonce="${nonce}">const asked = ${said};${STILL_SCRIPT}</script></body></html>`
	)
}

/** What a still page said, from its HTML once it was ready: JSON as text; undefined when it said nothing. */
export const stillSaid = (content: string): string | undefined => {
	const said = new RegExp(
		`^[^<]*(?:<!DOCTYPE[^>]*>)?\\s*<html[^>]*\\s${SAID}="([\\w+/=]+)"`,
		"iu",
	).exec(content)?.[1]
	return said === undefined
		? undefined
		: new TextDecoder().decode(Uint8Array.from(atob(said), (letter) => letter.codePointAt(0) ?? 0))
}
