import * as Schema from "effect/Schema"

/**
 * A web page's title, for a link to it in a doc. The server reads the page once, when a person asks
 * for a preview of a link, and the title becomes the link's words: the doc keeps nothing else of it.
 */

/** Where a page asks. The address goes in the body: what is in a path is written in logs. */
export const PAGE_TITLE_PATH = "/api/page-title"

export const PageAsked = Schema.Struct({ url: Schema.String.check(Schema.isMaxLength(2000)) })
/** The title, or null when the page has none or could not be read. */
export const PageTitled = Schema.Struct({ title: Schema.NullOr(Schema.String) })

/** The most of a title that is kept, and how far into a page it is looked for. */
const LONGEST = 200
const LOOKED_IN = 512 * 1024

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
