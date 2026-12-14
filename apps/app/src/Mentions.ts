/** A member, as a mention names them. */
interface Person {
	readonly email: string
	readonly name: string
	readonly state?: "active" | "invited" | "removed"
}
import type { Actor as Mentionable } from "./ui/uicontext/components/domain/Actor.ts"
import { fromMarkdown, plainText } from "./ui/uicontext/components/Blocks.ts"
import { mentionSegments } from "./ui/uicontext/components/Mention.ts"

// A mention is stored as the member's email ("@ada@example.com"): it still names them after a
// rename, and only one person has it. A bot is stored as its id ("@agent_…"), for the same
// reason. The composer shows names; these turn one into the other.

const EMAIL_MENTION =
	/@(agent_[0-9a-f]{32}(?![0-9a-z_])|[^\s@]+@[^\s@]+\.[^\s@,;:!?)\]]*[^\s@,;:!?)\].])/gu

const isBot = (id: string) => id.startsWith("agent_")

/**
 * The connected bots, as a message can name them: "Claude · Ada's", since two people may
 * each have connected the same app. A person's second sign-in of one app is "Claude · Ada's 2",
 * in the order they were connected, so each name is one bot's. One that is no longer
 * connected is not offered, and a mention of it reads as the plain text it was stored as.
 */
export const mentionedBotsOf = (
	people: ReadonlyArray<Person>,
	bots: ReadonlyArray<{
		readonly id: string
		readonly client: string
		readonly owner: string
		/** Left out by a read that answers only connected bots. */
		readonly connected?: boolean
		readonly connectedAt: number
	}>,
): ReadonlyArray<Person> => {
	const taken = new Map<string, number>()
	return bots
		.filter((bot) => bot.connected !== false)
		.toSorted((a, b) => a.connectedAt - b.connectedAt || a.id.localeCompare(b.id))
		.flatMap((bot) => {
			const owner = people.find((person) => person.email === bot.owner)
			if (owner === undefined) {
				return []
			}
			const name = `${bot.client} · ${owner.name}'s`
			const nth = (taken.get(name) ?? 0) + 1
			taken.set(name, nth)
			return [{ email: bot.id, name: nth === 1 ? name : `${name} ${nth}` }]
		})
}

/**
 * What tells a member apart where `@` offers them by name: nothing, unless another member
 * offered there has the same name; then their address, the one thing only they have.
 */
export const addressToTellApart = (
	member: Person,
	offered: ReadonlyArray<Person>,
): string | undefined =>
	offered.some(
		(other) =>
			other.email !== member.email &&
			other.name.trim().toLowerCase() === member.name.trim().toLowerCase(),
	)
		? member.email
		: undefined

/** Who a message can mention: members, not someone invited or removed, and the connected bots given with them. */
export const mentionablesOf = (people: ReadonlyArray<Person>): ReadonlyArray<Mentionable> =>
	people.flatMap((person) =>
		person.state === undefined || person.state === "active"
			? [
					{
						id: person.email,
						name: person.name,
						kind: isBot(person.email) ? ("agent" as const) : ("person" as const),
					},
				]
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

/**
 * A stored message as plain words on one line, the way a row or a search hit quotes it: a mention
 * by name, a link by its words, no Markdown marks or list dashes, its blocks one after another. A
 * message cut off mid-way keeps what can't be read as written.
 */
export const saidIn = (stored: string, people: ReadonlyArray<Person>) =>
	fromMarkdown(typedMentions(stored, people), () => "said")
		.map((block) => plainText(block.content))
		.join(" ")
		.replaceAll(/\s+/gu, " ")
		.trim()
