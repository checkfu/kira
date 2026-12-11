import type { Actor } from "./domain/Actor.ts"

// Mentions: "@Name" in plain text, read against the people and agents who can be mentioned. The text
// stays plain (it's what the person typed and what the app stores); these functions find the
// "@query" being typed at the caret, offer matches, put a picked name in, and read back who a text
// mentions and where, so a view can draw each mention as a chip.

const MENTION_BEFORE_CARET = /(?:^|\s)@([\p{L}\p{N}_.-]*)$/u

/** The "@query" just before the caret (the end of the draft when there's no caret), or null. */
export const mentionQuery = (draft: string, caret?: number | null): string | null =>
	MENTION_BEFORE_CARET.exec(draft.slice(0, caret ?? draft.length))?.[1] ?? null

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
	| { readonly _tag: "Mention"; readonly text: string; readonly actor: Actor; readonly start: number; readonly end: number }

const NAME_CHAR = /[\p{L}\p{N}_]/u

/**
 * The text split into plain runs and "@Name" mentions, in order. A mention starts the text or
 * follows a space or an opening bracket, and doesn't run on into another word ("@Ada" isn't in
 * "@Adams"). Where two names could match ("@Ada" and "@Ada Lovelace"), the longer wins.
 */
export const mentionSegments = (text: string, actors: ReadonlyArray<Actor>): ReadonlyArray<MentionSegment> => {
	const byLength = [...actors].sort((a, b) => b.name.length - a.name.length)
	const out: Array<MentionSegment> = []
	let plain = ""
	let i = 0
	while (i < text.length) {
		const before = i === 0 ? "" : text[i - 1]!
		if (text[i] === "@" && (before === "" || /[\s([{"'“‘]/u.test(before))) {
			const actor = byLength.find((a) => {
				if (!text.startsWith(a.name, i + 1)) return false
				const next = text[i + 1 + a.name.length]
				return next === undefined || !NAME_CHAR.test(next)
			})
			if (actor !== undefined) {
				if (plain !== "") out.push({ _tag: "Text", text: plain })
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
	if (plain !== "") out.push({ _tag: "Text", text: plain })
	return out
}

/** The actors a text mentions by "@Name", each once, in the order of `actors`. */
export const mentionsIn = (body: string, actors: ReadonlyArray<Actor>): ReadonlyArray<Actor> => {
	const named = new Set(mentionSegments(body, actors).flatMap((s) => (s._tag === "Mention" ? [s.actor.id] : [])))
	return actors.filter((a) => named.has(a.id))
}

/** The draft with the "@query" before the caret replaced by the actor's name, and the caret after it. */
export const insertMention = (draft: string, caret: number | null | undefined, actor: Actor) => {
	const at = Math.min(caret ?? draft.length, draft.length)
	const before = draft.slice(0, at).replace(/@([\p{L}\p{N}_.-]*)$/u, `@${actor.name} `)
	const after = draft.slice(at)
	return { text: before + (after.startsWith(" ") ? after.slice(1) : after), caret: before.length }
}
