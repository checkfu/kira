import * as Schema from "effect/Schema"

/**
 * A page of another site, to be drawn as layers: its HTML with its style sheets in it and every
 * address whole, so it can be laid out somewhere that asks the network for nothing. The server reads
 * it and each of its sheets (WebPageRoutes.ts), one by one and each checked; no script of it is ever
 * run. Pure: which sheets a page names, and the page with them in their place.
 */

/** Where a page is read, and where one of its pictures is. The address is in the body: a path is logged. */
export const WEB_PAGE_PATH = "/api/web-page"
export const WEB_PICTURE_PATH = "/api/web-picture"

export const WebAsked = Schema.Struct({ url: Schema.String.check(Schema.isMaxLength(2000)) })
export const WebPage = Schema.Struct({
	html: Schema.String,
	/** what the page's own addresses are told from */
	base: Schema.String,
	/** how many of its style sheets could not be read */
	unread: Schema.Int,
})
export type WebPage = typeof WebPage.Type

/** The most bytes of a page, of one of its sheets and of them all, and the most sheets. */
export const PAGE_BYTES = 5 * 1024 * 1024
export const SHEET_BYTES = 2 * 1024 * 1024
export const SHEETS_BYTES = 5 * 1024 * 1024
export const SHEETS_MOST = 40
/** How deep sheets that name others are followed. */
export const SHEETS_DEEP = 3

const plain = (text: string): string =>
	text
		.replaceAll(/&(?:amp|#0*38|#x0*26);/giu, "&")
		.replaceAll(/&(?:quot|#0*34|#x0*22);/giu, '"')
		.trim()

/** An attribute of a tag, as it is written. */
const attribute = (tag: string, name: string): string | undefined => {
	const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "iu").exec(
		tag,
	)
	return found === null ? undefined : plain(found[1] ?? found[2] ?? found[3] ?? "")
}

/** An address told from another; undefined for one that is no address. */
export const wholeAddress = (text: string, base: string): string | undefined =>
	URL.canParse(text, base) ? new URL(text, base).href : undefined

/** What a page's own addresses are told from: its own, unless it names another. */
export const baseOf = (html: string, address: string): string => {
	const tag = /<base\b[^<>]*>/iu.exec(html)?.[0]
	return wholeAddress(tag === undefined ? "" : (attribute(tag, "href") ?? ""), address) ?? address
}

/**
 * Text without each stretch from a mark to its end; one that never ends takes the rest with it, as a
 * browser reads it. Gone through once: a site chooses what it sends, and may choose what is slow to read.
 */
const without = (text: string, marks: RegExp, endOf: (mark: string) => RegExp): string => {
	const kept: Array<string> = []
	let at = 0
	const start = new RegExp(marks.source, "giu")
	for (let found = start.exec(text); found !== null; found = start.exec(text)) {
		kept.push(text.slice(at, found.index))
		const end = new RegExp(endOf(found[0]).source, "giu")
		end.lastIndex = start.lastIndex
		const ended = end.exec(text)
		at = ended === null ? text.length : end.lastIndex
		start.lastIndex = at
		if (ended === null) {
			break
		}
	}
	return `${kept.join("")}${text.slice(at)}`
}
const NEVER_DRAWN = /<!--|<(?:script|noscript|template)(?=[\s/>])/u
const endOfUndrawn = (mark: string) =>
	mark === "<!--" ? /-->/u : new RegExp(`</${mark.slice(1)}\\s*>`, "u")
/** A tag, never read past the next one: a site may leave as many open as it likes. */
const LINK = /<link\b[^<>]*>/giu

/** A sheet for a screen: one for print alone is not read. */
const forScreen = (media: string | undefined): boolean =>
	media === undefined || !/^\s*(?:print|speech)\s*$/iu.test(media)

const sheetOf = (tag: string, base: string) => {
	const rel = (attribute(tag, "rel") ?? "").toLowerCase().split(/\s+/u)
	const href = attribute(tag, "href")
	const media = attribute(tag, "media")
	const address = href === undefined || href === "" ? undefined : wholeAddress(href, base)
	return rel.includes("stylesheet") &&
		!rel.includes("alternate") &&
		address !== undefined &&
		forScreen(media)
		? { address, media: media ?? "" }
		: undefined
}

/** The page without what is never drawn. */
export const drawnOnly = (html: string): string => without(html, NEVER_DRAWN, endOfUndrawn)

/** The addresses of the style sheets a page names, each once, in order. */
export const sheetsNamed = (html: string, base: string): ReadonlyArray<string> => [
	...new Set([...html.matchAll(LINK)].flatMap(([tag]) => sheetOf(tag, base)?.address ?? [])),
]

/** A sheet as a style element holds it: nothing in it ends the element. */
const asStyle = (css: string, media: string): string =>
	`<style${media === "" ? "" : ` media="${media.replaceAll('"', "&quot;").replaceAll("<", "&lt;")}"`}>${css.replaceAll(/<\/(?=style)/giu, String.raw`<\/`)}</style>`

/** The page with each sheet it names in its place, once; one that was not read is left out. */
export const withSheets = (
	html: string,
	base: string,
	sheets: ReadonlyMap<string, string>,
): string => {
	const held = new Set<string>()
	return html.replaceAll(LINK, (tag) => {
		const sheet = sheetOf(tag, base)
		const css = sheet === undefined ? undefined : sheets.get(sheet.address)
		if (sheet === undefined || css === undefined || held.has(sheet.address)) {
			return ""
		}
		held.add(sheet.address)
		return asStyle(css, sheet.media)
	})
}

const uncommented = (css: string) => without(css, /\/\*/u, () => /\*\//u)
// an address with no quotes has a letter at least and no "(", as CSS says: so what is never closed is
// gone through once, and not again from each place it might have begun
const IMPORT =
	/@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)|"([^"]*)"|'([^']*)')([^;]*)(?:;|$)/giu
const URL_CALL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)/giu

/** The sheets a sheet brings in, by their addresses. */
export const importsIn = (css: string, base: string): ReadonlyArray<string> =>
	[...uncommented(css).matchAll(IMPORT)].flatMap(
		([, a, b, c, d, e]) => wholeAddress(a ?? b ?? c ?? d ?? e ?? "", base) ?? [],
	)

/** What one sheet brings in, held by the layer, the condition and the screen it is brought in for. */
const within = (css: string, said: string): string => {
	const layer = /^\s*layer(?:\(([^)]*)\))?/iu.exec(said)
	const rest = said.slice(layer?.[0].length ?? 0)
	const supports = /^\s*supports\(((?:[^()]|\([^()]*\))*)\)/iu.exec(rest)
	const media = rest.slice(supports?.[0].length ?? 0).trim()
	const screened = media === "" ? css : `@media ${media} {\n${css}\n}`
	const supported =
		supports === null ? screened : `@supports (${supports[1] ?? ""}) {\n${screened}\n}`
	return layer === null ? supported : `@layer ${layer[1] ?? ""} {\n${supported}\n}`
}

/** A part of a sheet that brings nothing in, each address in it whole. */
const addressed = (css: string, base: string): string =>
	css.replaceAll(URL_CALL, (whole, a?: string, b?: string, c?: string) => {
		const said = a ?? b ?? c ?? ""
		const address = /^(?:#|data:)/iu.test(said) ? undefined : wholeAddress(said, base)
		return address === undefined ? whole : `url("${address.replaceAll('"', "%22")}")`
	})

/**
 * A sheet with those it brings in inside it, and every address in it whole. What is brought in is
 * whole already: its addresses were told from its own.
 */
export const wholeSheet = (
	css: string,
	base: string,
	brought: (address: string) => string | undefined,
): string => {
	const said = uncommented(css)
	const parts: Array<string> = []
	let at = 0
	for (const found of said.matchAll(IMPORT)) {
		const [whole, a, b, c, d, e, media = ""] = found
		parts.push(addressed(said.slice(at, found.index), base))
		at = found.index + whole.length
		const address = wholeAddress(a ?? b ?? c ?? d ?? e ?? "", base)
		const inside = address === undefined || !forScreen(media) ? undefined : brought(address)
		if (inside !== undefined) {
			parts.push(within(inside, media))
		}
	}
	return `${parts.join("")}${addressed(said.slice(at), base)}`
}

/**
 * The sheets a page names, each with those it brings in inside it. A sheet may name another as often
 * as it likes, so what they come to is held to `most` letters together, and past it the rest is left out.
 */
export const sheetsWhole = (
	named: ReadonlyArray<string>,
	read: ReadonlyMap<string, { readonly css: string; readonly base: string }>,
	most: number,
): ReadonlyMap<string, string> => {
	// none for one being made: a sheet that comes round to itself brings itself in no more
	const made = new Map<string, string | undefined>()
	let room = most
	const whole = (address: string): string | undefined => {
		const sheet = read.get(address)
		if (sheet !== undefined && !made.has(address)) {
			made.set(address, undefined)
			made.set(address, wholeSheet(sheet.css, sheet.base, whole))
		}
		const css = made.get(address)
		room -= css?.length ?? 0
		return room < 0 ? undefined : css
	}
	return new Map(
		named.flatMap((address) => {
			const css = whole(address)
			return css === undefined ? [] : [[address, css] as const]
		}),
	)
}
