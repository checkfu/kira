/** A member, as a mention names them. */
interface Person {
	readonly email: string
	readonly name: string
	readonly state?: "active" | "invited" | "removed"
}
import type { Actor as Mentionable } from "./ui/uicontext/components/domain/Actor.ts"
import { mentionSegments } from "./ui/uicontext/components/Mention.ts"

// A mention is stored as the member's email ("@ada@example.com"): it still names them after a
// rename, and only one person has it. The composer shows names; these turn one into the other.

const EMAIL_MENTION = /@([^\s@]+@[^\s@]+\.[^\s@,;:!?)\]]*[^\s@,;:!?)\].])/gu

/** The people a message can mention, as the composer offers them. */
/** Who a message can mention: members only, not someone invited or removed. */
export const mentionablesOf = (people: ReadonlyArray<Person>): ReadonlyArray<Mentionable> =>
	people.flatMap((person) =>
		person.state === undefined || person.state === "active"
			? [{ id: person.email, name: person.name, kind: "person" as const }]
			: [],
	)

/** Text as typed ("@Ada"), stored: each mention of `mentioned` becomes its email. */
export const storedMentions = (text: string, mentioned: ReadonlyArray<Mentionable>): string =>
	mentionSegments(text, mentioned)
		.map((segment) => (segment._tag === "Mention" ? `@${segment.actor.id}` : segment.text))
		.join("")

/** One run of a message: words, or a person it mentions, by their current name. */
export type Run =
	| { readonly _tag: "Text"; readonly text: string }
	| { readonly _tag: "Mention"; readonly name: string; readonly email: string }

/** A stored message as runs: an email mention of a member shows as their name. */
export const mentionRuns = (body: string, people: ReadonlyArray<Person>): ReadonlyArray<Run> => {
	const runs: Array<Run> = []
	let from = 0
	for (const match of body.matchAll(EMAIL_MENTION)) {
		const email = (match[1] ?? "").toLowerCase()
		const person = people.find((each) => each.email === email)
		if (person === undefined) {
			continue
		}
		if (match.index > from) {
			runs.push({ _tag: "Text", text: body.slice(from, match.index) })
		}
		runs.push({ _tag: "Mention", name: person.name, email })
		from = match.index + match[0].length
	}
	if (from < body.length) {
		runs.push({ _tag: "Text", text: body.slice(from) })
	}
	return runs
}

/** A stored message as it is edited: mentions by name, as they were typed. */
export const typedMentions = (body: string, people: ReadonlyArray<Person>): string =>
	mentionRuns(body, people)
		.map((run) => (run._tag === "Mention" ? `@${run.name}` : run.text))
		.join("")
