import type { Actor } from "./domain/Actor.ts"

// Mentions: "@Name" in plain text, read against the people and agents who can be mentioned. The text
// stays plain (it's what the person typed and what the app stores); these functions find the
// "@query" being typed at the caret, offer matches, put a picked name in, and read back who a text
// mentions and where, so a view can draw each mention as a chip.

const NAMING_BEFORE_CARET = /(?:^|\s)([@#])([\p{L}\p{N}_./-]*)$/u

/** A name being typed: the mark it began with, the letters after it, and where the mark stands. */
export interface Naming {
	readonly mark: "@" | "#"
	readonly query: string
	readonly from: number
}

/** The "@" the words before the caret end in, when those words have a space in them. */
const NAMING_IN_WORDS = /(?:^|\s)@([^@\n]* [^@\n]*)$/u

/**
 * The "@query" or "#query" just before the caret (the end of the draft when there's no caret), or
 * null. A space ends it, but for the space inside one of `names`: "@Ada Lo" still names Ada
 * Lovelace. Where the first of those words is a whole name by itself, the space after it ends it.
 */
export const namingAt = (
	draft: string,
	caret?: number | null,
	names: ReadonlyArray<string> = [],
): Naming | null => {
	const before = draft.slice(0, caret ?? draft.length)
	const [, mark, query] = NAMING_BEFORE_CARET.exec(before) ?? []
	if (query !== undefined && mark !== undefined) {
		return { mark: mark === "#" ? "#" : "@", query, from: before.length - query.length - 1 }
	}
	const words = NAMING_IN_WORDS.exec(before)?.[1]
	const typed = words?.toLowerCase()
	if (
		words === undefined ||
		typed === undefined ||
		!names.some((name) => name.toLowerCase().startsWith(typed)) ||
		names.some((name) => typed.trimEnd() === name.toLowerCase() && typed.endsWith(" "))
	) {
		return null
	}
	return { mark: "@", query: words, from: before.length - words.length - 1 }
}

/**
 * The draft with what is being typed at the caret replaced by `text` and a space, and the caret
 * after it. A text that ends in "/" is a folder: no space, so what is in it is named next.
 */
export const insertNamed = (draft: string, caret: number | null | undefined, text: string) => {
	const at = Math.min(caret ?? draft.length, draft.length)
	const naming = namingAt(draft, at, text.startsWith("@") ? [text.slice(1)] : [])
	const before = `${draft.slice(0, naming?.from ?? at)}${text}${text.endsWith("/") ? "" : " "}`
	const after = draft.slice(at)
	return { text: before + (after.startsWith(" ") ? after.slice(1) : after), caret: before.length }
}

/** Whether a name, or a word of it, starts with the letters typed. */
export const startsIn = (name: string, query: string) => {
	const q = query.toLowerCase()
	const said = name.toLowerCase()
	return said.startsWith(q) || said.split(/[^\p{L}\p{N}_.-]+/u).some((part) => part.startsWith(q))
}

/** Up to `limit` actors whose name, or a word of it, starts with the query; agents and people alike. */
export const mentionMatches = (actors: ReadonlyArray<Actor>, query: string, limit = 6) => {
	const q = query.toLowerCase()
	return actors
		.filter(
			(a) =>
				a.name
					.toLowerCase()
					.split(/\s+/u)
					.some((part) => part.startsWith(q)) || a.name.toLowerCase().startsWith(q),
		)
		.slice(0, limit)
}

/** One run of a text: plain words, or a mention of an actor. */
export type MentionSegment =
	| { readonly _tag: "Text"; readonly text: string }
	| {
			readonly _tag: "Mention"
			readonly text: string
			readonly actor: Actor
			readonly start: number
			readonly end: number
	  }

const NAME_CHAR = /[\p{L}\p{N}_]/u
const ADDRESS = /^[^\s@,;:]+@/u

/**
 * The text split into plain runs and "@Name" mentions, in order. A mention starts the text or
 * follows a space or an opening bracket. A full address stays intact, and the longest
 * matching name wins ("@Ada Lovelace" over "@Ada").
 */
export const mentionSegments = (
	text: string,
	actors: ReadonlyArray<Actor>,
): ReadonlyArray<MentionSegment> => {
	const byLength = [...actors].sort((a, b) => b.name.length - a.name.length)
	const out: Array<MentionSegment> = []
	let plain = ""
	let i = 0
	while (i < text.length) {
		const before = i === 0 ? "" : text.charAt(i - 1)
		if (
			text[i] === "@" &&
			(before === "" || /[\s([{"'“‘]/u.test(before)) &&
			!ADDRESS.test(text.slice(i + 1))
		) {
			const actor = byLength.find((a) => {
				if (!text.startsWith(a.name, i + 1)) {
					return false
				}
				const next = text[i + 1 + a.name.length]
				return next === undefined || !NAME_CHAR.test(next)
			})
			if (actor !== undefined) {
				if (plain !== "") {
					out.push({ _tag: "Text", text: plain })
				}
				plain = ""
				const end = i + 1 + actor.name.length
				out.push({ _tag: "Mention", text: text.slice(i, end), actor, start: i, end })
				i = end
				continue
			}
		}
		plain += text[i]
		i += 1
	}
	if (plain !== "") {
		out.push({ _tag: "Text", text: plain })
	}
	return out
}

/** The actors a text mentions by "@Name", each once, in the order the text names them. */
export const mentionsIn = (body: string, actors: ReadonlyArray<Actor>): ReadonlyArray<Actor> => [
	...new Map(
		mentionSegments(body, actors).flatMap((s) =>
			s._tag === "Mention" ? [[s.actor.id, s.actor] as const] : [],
		),
	).values(),
]
