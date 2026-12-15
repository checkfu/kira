import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { webAddress } from "./FromWeb.ts"

/**
 * What a web page says of itself, for a link to it in a doc: its title, and the address that shows it
 * in a frame. The server reads the page when its address is pasted, and the doc keeps the title (as
 * the link's words) or the address only if the person picks a way to show it.
 */

/** Where a page asks. The address goes in the body: what is in a path is written in logs. */
export const PAGE_TITLE_PATH = "/api/page-title"

export const PageAsked = Schema.Struct({ url: Schema.String.check(Schema.isMaxLength(2000)) })
export const PageTitled = Schema.Struct({
	/** null when the page has none or could not be read */
	title: Schema.NullOr(Schema.String),
	/** the https address to show in a frame: the one the page offers, or its own; null when neither may be */
	frame: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type PageTitled = typeof PageTitled.Type

/** The most of a title that is kept. */
const LONGEST = 200
/** How far into a page its head is read: a large video site's own begins its tags near 900 KB in. */
const LOOKED_IN = 2 * 1024 * 1024

const NAMED: ReadonlyMap<string, string> = new Map([
	["amp", "&"],
	["lt", "<"],
	["gt", ">"],
	["quot", '"'],
	["apos", "'"],
	["nbsp", " "],
	["ndash", "–"],
	["mdash", "—"],
	["hellip", "…"],
	["lsquo", "‘"],
	["rsquo", "’"],
	["ldquo", "“"],
	["rdquo", "”"],
	["middot", "·"],
])

const letterOf = (code: number): string =>
	code > 0 && code <= 0x10_ff_ff && !(code >= 0xd8_00 && code <= 0xdf_ff)
		? String.fromCodePoint(code)
		: ""

/** Words out of HTML, on one line, with no character that isn't seen. */
const plain = (html: string): string =>
	html
		.replaceAll(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/giu, (whole, hex, dec, name) =>
			typeof hex === "string"
				? letterOf(Number.parseInt(hex, 16))
				: typeof dec === "string"
					? letterOf(Number(dec))
					: (NAMED.get(String(name).toLowerCase()) ?? whole),
		)
		.replaceAll(/\s+/gu, " ")
		.replaceAll(/\p{C}/gu, "")
		.trim()

const META = /<meta\b[^<>]{0,2000}>/giu
const CONTENT = /\scontent\s*=\s*(?:"([^"]*)"|'([^']*)')/iu
const SHARED = /\s(?:property|name)\s*=\s*["']?og:title["'\s/>]/iu

/** What a page calls itself: the title it gives to be shared by, else its own. */
export const titleIn = (html: string): string | undefined => {
	const top = html.slice(0, LOOKED_IN)
	const shared = [...top.matchAll(META)].map(([tag]) => tag).find((tag) => SHARED.test(tag))
	const [, double, single] = shared === undefined ? [] : (CONTENT.exec(shared) ?? [])
	const own = /<title\b[^<>]{0,200}>([^<]*)/iu.exec(top)?.[1]
	const title = [double ?? single, own]
		.map((found) => plain(found ?? ""))
		.find((each) => each !== "")
	if (title === undefined) {
		return undefined
	}
	const letters = Array.from(title)
	return letters.length > LONGEST ? `${letters.slice(0, LONGEST - 1).join("")}…` : title
}

const attribute = (tag: string, name: RegExp): string | undefined => {
	const [, double, single, bare] = name.exec(tag) ?? []
	const value = double ?? single ?? bare
	return value === undefined ? undefined : plain(value)
}
const NAME = /\s(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'/>]+))/iu
const REL_TYPE = /\stype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/iu
const HREF = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/iu
const SRC = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/iu
const LINK = /<link\b[^<>]{0,2000}>/giu
const FRAME = /<iframe\b[^<>]{0,2000}>/iu

/** An address a page names, whole, when it is one on the public web over https. */
const named = (address: string | undefined, page: string): string | undefined =>
	address === undefined || address === "" || !URL.canParse(address, page)
		? undefined
		: webAddress(new URL(address, page).href)?.href

/** Where a page says its video or player is shown from, in the order it is looked for. */
const PLAYERS = ["og:video:secure_url", "og:video:url", "twitter:player"]

/** The address a page's head gives for its video or player to be shown at on other sites. */
export const playerIn = (html: string, page: string): string | undefined => {
	const tags = [...html.slice(0, LOOKED_IN).matchAll(META)].map(([tag]) => tag)
	return PLAYERS.flatMap((player) =>
		tags
			.filter((tag) => attribute(tag, NAME)?.toLowerCase() === player)
			.map((tag) => named(attribute(tag, CONTENT), page)),
	).find((address) => address !== undefined)
}

/** Where a page says how it is embedded can be asked: its oEmbed link, the JSON one. */
export const oembedIn = (html: string, page: string): string | undefined =>
	[...html.slice(0, LOOKED_IN).matchAll(LINK)]
		.filter(([tag]) => attribute(tag, REL_TYPE)?.toLowerCase() === "application/json+oembed")
		.map(([tag]) => named(attribute(tag, HREF), page))
		.find((address) => address !== undefined)

const Oembed = Schema.fromJsonString(Schema.Struct({ html: Schema.String }))

/** The address of the frame an oEmbed answer holds. Nothing else of its HTML is read or kept. */
export const frameInOembed = (answer: string, page: string): string | undefined => {
	const read = Schema.decodeUnknownOption(Oembed)(answer)
	const frame = read._tag === "Some" ? FRAME.exec(read.value.html)?.[0] : undefined
	return frame === undefined ? undefined : named(attribute(frame, SRC), page)
}

/**
 * Whether a page lets another site show it in a frame, by its headers. `frame-ancestors` decides
 * where there is one, as in a browser, and every policy must allow it; else `X-Frame-Options`. A
 * page that lets only the sites it names is taken to refuse: this one isn't among them.
 */
export const mayBeFramed = (headers: {
	readonly policy: string | undefined
	readonly options: string | undefined
}): boolean => {
	const ancestors = (headers.policy ?? "").split(",").flatMap((policy) =>
		policy
			.split(";")
			.map((rule) => rule.trim().toLowerCase().split(/\s+/u))
			.filter(([rule]) => rule === "frame-ancestors")
			// of two of the same in one policy, the first is the one that counts
			.slice(0, 1),
	)
	return ancestors.length > 0
		? ancestors.every(([, ...sites]) => sites.includes("*") || sites.includes("https:"))
		: !(headers.options ?? "")
				.toLowerCase()
				.split(",")
				.some((option) => ["deny", "sameorigin"].includes(option.trim()))
}
