import { Effect, Schema } from "effect"
import { webAddress } from "./FromWeb.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The web pages bots' watches look at. kira reads each on its own, with no model: its words are
// compared with the ones read last, and only a change is something for the bot to start on. The
// first reading is what later ones are compared with, and starts nothing.

/** How often a page is read, in minutes: every five at the most, once a day at the least. */
const EVERY_LEAST = 5
const EVERY_MOST = 24 * 60
/** How many readings in a row may fail before the watch is paused and its person told. */
export const PAGE_FAILS_MOST = 3
/** How much of a page's words are kept to compare with: the first of them. */
const TEXT_MOST = 100_000
/** How much of what is new on a page, and of what is gone, the bot is told. */
const TOLD_MOST = 650

export const PageAsked = Schema.Struct({
	url: Schema.String.check(Schema.isMaxLength(2000)),
	/** only the lines that say this, in any case; every line when left out */
	pick: Schema.optional(Schema.String.check(Schema.isMaxLength(80))),
	every: Schema.Int.check(Schema.isBetween({ minimum: EVERY_LEAST, maximum: EVERY_MOST })),
})
export type PageAsked = typeof PageAsked.Type

/** The page a bot asks to watch, in the door's words: read every hour unless it says how often. */
export const pageOf = ({
	page = "",
	pick,
	every = 60,
}: {
	readonly page?: string | undefined
	readonly pick?: string | undefined
	readonly every?: number | undefined
}): PageAsked => ({ url: page, every, ...(pick === undefined ? {} : { pick }) })

/** A watched page as its person sees it. */
export const WatchedPage = Schema.Struct({
	url: Schema.String,
	pick: Schema.NullOr(Schema.String),
	every: Schema.Int,
	checkedAt: Schema.NullOr(Schema.Int),
	changedAt: Schema.NullOr(Schema.Int),
	/** why the last reading failed; null when it did not */
	fault: Schema.NullOr(Schema.String),
	/** the last reading found no words to compare: a filter no line meets, or a page that draws them later */
	blank: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type WatchedPage = typeof WatchedPage.Type

const { blank: _blank, ...ROW_FIELDS } = WatchedPage.fields
const PageRow = Schema.Struct({
	...ROW_FIELDS,
	text: Schema.NullOr(Schema.String),
	fails: Schema.Int,
})

/** Elements whose insides are not words on the page. */
const UNREAD = new Set(["script", "style", "noscript", "template", "svg", "head"])
/** Elements that sit within a line; any other begins one. */
const INLINE = new Set(
	"a abbr b bdi bdo cite code data em font i kbd label mark q s small span strong sub sup time u var".split(
		" ",
	),
)
const ENTITIES: ReadonlyMap<string, string> = new Map([
	["amp", "&"],
	["lt", "<"],
	["gt", ">"],
	["quot", '"'],
	["apos", "'"],
	["nbsp", " "],
])
const decoded = (text: string): string =>
	text.replaceAll(
		/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/giu,
		(whole: string, ten?: string, hex?: string, name?: string) => {
			if (name !== undefined) {
				return ENTITIES.get(name.toLowerCase()) ?? whole
			}
			const point = ten === undefined ? Number.parseInt(hex ?? "", 16) : Number(ten)
			return point > 0 && point <= 0x10_ff_ff ? String.fromCodePoint(point) : whole
		},
	)

/** The words of a page of HTML, a line for each block of them, read in one pass. */
const wordsOnPage = (html: string): string => {
	// its letters A to Z only: another may grow when made small, and each place in it would be off
	const lower = html.replaceAll(/[A-Z]+/gu, (letters) => letters.toLowerCase())
	const parts: Array<string> = []
	let at = 0
	while (at < html.length) {
		const open = html.indexOf("<", at)
		if (open < 0) {
			parts.push(html.slice(at))
			break
		}
		parts.push(html.slice(at, open))
		if (html.startsWith("<!--", open)) {
			const end = html.indexOf("-->", open)
			at = end < 0 ? html.length : end + 3
			continue
		}
		const name = /^<\/?([a-z][a-z0-9-]*)/u.exec(lower.slice(open, open + 40))?.[1]
		if (name === undefined) {
			// a "<" that begins no element is a character of the page's
			parts.push("<")
			at = open + 1
			continue
		}
		const close = html.indexOf(">", open)
		at = close < 0 ? html.length : close + 1
		if (UNREAD.has(name) && html[open + 1] !== "/" && html[close - 1] !== "/") {
			const end = lower.indexOf(`</${name}`, at)
			at = end < 0 ? html.length : end
		}
		if (!INLINE.has(name)) {
			parts.push("\n")
		}
	}
	return parts.join("")
}

/** A page's words as they are compared: tidy lines, only those that say `pick` when it is given. */
export const comparedText = (body: string, html: boolean, pick: string | null): string => {
	const wanted = pick?.toLowerCase()
	return (html ? decoded(wordsOnPage(body)) : body)
		.split("\n")
		.map((line) => line.replaceAll(/\s+/gu, " ").trim())
		.filter((line) => line !== "" && (wanted === undefined || line.toLowerCase().includes(wanted)))
		.join("\n")
		.slice(0, TEXT_MOST)
}

const cut = (lines: ReadonlyArray<string>): string => {
	const text = lines.map((line) => `> ${line}`).join("\n")
	return text.length > TOLD_MOST ? `${text.slice(0, TOLD_MOST - 1)}…` : text
}

/** What is different between two readings of a page, in words for the bot. */
export const changeWords = (url: string, was: string, now: string): string => {
	const [before, after] = [was.split("\n"), now.split("\n")]
	const [had, has] = [new Set(before), new Set(after)]
	const added = after.filter((line) => line !== "" && !had.has(line))
	const gone = before.filter((line) => line !== "" && !has.has(line))
	return [
		`The page ${url} changed.`,
		added.length === 0 ? "" : `New on it:\n${cut(added)}`,
		gone.length === 0 ? "" : `No longer on it:\n${cut(gone)}`,
		added.length === 0 && gone.length === 0 ? "The same lines are in another order." : "",
	]
		.filter((part) => part !== "")
		.join("\n")
}

/** Why a page can't be watched; undefined when it can. */
export const pageRefused = (page: PageAsked): string | undefined =>
	webAddress(page.url) === undefined
		? "Give the address of a page on the public web, beginning with https://."
		: Schema.is(PageAsked)(page)
			? undefined
			: `A page is read every ${EVERY_LEAST} to ${EVERY_MOST} minutes, and the words its lines must say are 80 characters at most.`

/** What came of a reading: nothing new, a change in words, or one failure too many. */
export type Reading =
	| { readonly _tag: "Same" }
	| { readonly _tag: "Changed"; readonly words: string }
	| { readonly _tag: "GivenUp" }

export const makeWatchedPages = (sql: Sql) => {
	const row = (watch: string) =>
		rows(
			sql,
			PageRow,
			`SELECT url, pick, every, checked_at AS checkedAt, changed_at AS changedAt, fault, text, fails
			FROM bot_watch_pages WHERE watch = ?`,
			watch,
		)[0]
	return {
		of: (watch: string): WatchedPage | null => {
			const found = row(watch)
			if (found === undefined) {
				return null
			}
			const { text, fails: _fails, ...page } = found
			return { ...page, blank: text === "" }
		},
		add: (watch: string, { url, pick, every }: PageAsked, at: number) =>
			sql.run(
				"INSERT INTO bot_watch_pages (watch, url, pick, every, check_at) VALUES (?, ?, ?, ?, ?)",
				watch,
				webAddress(url)?.href ?? url,
				pick?.trim() || null,
				every,
				at,
			),
		remove: (watch: string) => sql.run("DELETE FROM bot_watch_pages WHERE watch = ?", watch),
		/** Read next as soon as may be. */
		soon: (watch: string, at: number) =>
			sql.run("UPDATE bot_watch_pages SET check_at = ? WHERE watch = ?", at, watch),
		/** Read as if for the first time: what it said before is not compared with. */
		afresh: (watch: string, at: number) =>
			sql.run(
				"UPDATE bot_watch_pages SET check_at = ?, text = NULL, fails = 0, fault = NULL WHERE watch = ?",
				at,
				watch,
			),
		read: (watch: string, body: string, html: boolean, at: number): Reading => {
			const found = row(watch)
			if (found === undefined) {
				return { _tag: "Same" }
			}
			const text = comparedText(body, html, found.pick)
			const changed = found.text !== null && found.text !== text
			sql.run(
				`UPDATE bot_watch_pages SET text = ?, checked_at = ?, check_at = ? + every * 60000,
					changed_at = CASE WHEN ? THEN ? ELSE changed_at END, fails = 0, fault = NULL WHERE watch = ?`,
				text,
				at,
				at,
				changed ? 1 : 0,
				at,
				watch,
			)
			return changed
				? { _tag: "Changed", words: changeWords(found.url, found.text ?? "", text) }
				: { _tag: "Same" }
		},
		failed: (watch: string, why: string, at: number): Reading => {
			const found = row(watch)
			if (found === undefined) {
				return { _tag: "Same" }
			}
			sql.run(
				`UPDATE bot_watch_pages SET fails = fails + 1, fault = ?, checked_at = ?,
					check_at = ? + every * 60000 WHERE watch = ?`,
				why.slice(0, 300),
				at,
				at,
				watch,
			)
			return found.fails + 1 >= PAGE_FAILS_MOST ? { _tag: "GivenUp" } : { _tag: "Same" }
		},
	}
}
