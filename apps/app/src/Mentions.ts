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

/** "@channel" and "@here" as a channel's message calls them: after a space or an opening mark, and a whole word. */
const BROADCAST_MENTION = /(?<![^\s([{"'“‘])@(channel|here)(?![\p{L}\p{N}_@.]|[^\s@,;:]*@)/giu

/** What a channel's message may call to all at once: every member, or those talking there lately. */
const BROADCASTS: ReadonlyArray<Mentionable> = [
	{ id: "channel", name: "channel", kind: "system" },
	{ id: "here", name: "here", kind: "system" },
]

/** Whether a mention or a writer is a bot, by its id. */
export const isBot = (id: string) => id.startsWith("agent_")

/**
 * The connected bots, as a message can name them: "Claude · Ada's", since two people may
 * each have connected the same app. A person who connected one app more than once has it by
 * that one name for each connection, so a mention of any of them reads the same; newest first,
 * so the one `mentionablesOf` offers by the name, and a mention by it names, is the latest
 * connected. One that is no longer connected is not offered, and a mention of it reads as the
 * plain text it was stored as.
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
	/** who reads: their own bot is named by its app alone, unless another's has the same name */
	reader?: string,
): ReadonlyArray<Person> => {
	const connected = bots.filter((bot) => bot.connected !== false)
	return connected
		.toSorted((a, b) => b.connectedAt - a.connectedAt || a.id.localeCompare(b.id))
		.flatMap((bot) => {
			const owner = people.find((person) => person.email === bot.owner)
			if (owner === undefined) {
				return []
			}
			// "andrew's" only where it tells them apart: a bot that is someone else's, or a name that
			// another person's bot also has
			const shared = connected.some(
				(other) => other.owner !== bot.owner && other.client === bot.client,
			)
			return [
				{
					email: bot.id,
					name:
						reader !== undefined && bot.owner === reader && !shared
							? bot.client
							: `${bot.client} · ${owner.name}'s`,
				},
			]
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

/**
 * Who a message can mention: members, not someone invited or removed, and the connected bots
 * given with them. A bot's name is offered once: the first bot given by it, the latest connected
 * as `mentionedBotsOf` gives them. Two people of one name are both offered: they are not one.
 */
export const mentionablesOf = (
	people: ReadonlyArray<Person>,
	/** in a channel, "@channel" and "@here" are offered too */
	inChannel = false,
): ReadonlyArray<Mentionable> => {
	const botNames = new Set<string>()
	const named = people.flatMap((person): ReadonlyArray<Mentionable> => {
		if (person.state !== undefined && person.state !== "active") {
			return []
		}
		if (isBot(person.email)) {
			if (botNames.has(person.name)) {
				return []
			}
			botNames.add(person.name)
			return [{ id: person.email, name: person.name, kind: "agent" as const }]
		}
		return [{ id: person.email, name: person.name, kind: "person" as const }]
	})
	// The composer keeps the inserted text. Each choice must still name the same
	// recipient when it is parsed again on send, including beside @here and @channel.
	const offered = inChannel ? [...named, ...BROADCASTS] : named
	const taken = new Set<string>()
	const repeated = new Set<string>()
	for (const actor of offered) {
		const key = actor.name.trim().toLowerCase()
		if (taken.has(key)) {
			repeated.add(key)
		}
		taken.add(key)
	}
	if (repeated.size === 0) {
		return offered
	}
	return offered.map((actor) => {
		if (actor.kind === "system" || !repeated.has(actor.name.trim().toLowerCase())) {
			return actor
		}
		const detail = actor.kind === "person" ? actor.id : "Bot"
		return { ...actor, name: `${actor.name} (${detail})` }
	})
}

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
export const mentionRuns = (
	body: string,
	people: ReadonlyArray<Person>,
	/** in a channel, "@channel" and "@here" are mentions too */
	broadcasts = false,
): ReadonlyArray<Run> => {
	const runs: Array<Run> = []
	const found = [
		...Array.from(body.matchAll(EMAIL_MENTION), (match) => ({
			at: match.index,
			length: match[0].length,
			email: (match[1] ?? "").toLowerCase(),
			name: people.find((each) => each.email === (match[1] ?? "").toLowerCase())?.name,
		})),
		...(broadcasts
			? Array.from(body.matchAll(BROADCAST_MENTION), (match) => ({
					at: match.index,
					length: match[0].length,
					email: (match[1] ?? "").toLowerCase(),
					name: (match[1] ?? "").toLowerCase(),
				}))
			: []),
	].toSorted((one, other) => one.at - other.at)
	let from = 0
	for (const mention of found) {
		if (mention.name === undefined || mention.at < from) {
			continue
		}
		if (mention.at > from) {
			runs.push({ _tag: "Text", text: body.slice(from, mention.at) })
		}
		runs.push({ _tag: "Mention", name: mention.name, email: mention.email })
		from = mention.at + mention.length
	}
	if (from < body.length) {
		runs.push({ _tag: "Text", text: body.slice(from) })
	}
	return runs
}

/** A stored message as plain text with recipients shown by name. */
export const shownMentions = (
	body: string,
	people: ReadonlyArray<Person>,
	broadcasts = false,
): string =>
	mentionRuns(body, people, broadcasts)
		.map((run) => (run._tag === "Mention" ? `@${run.name}` : run.text))
		.join("")

/** Only replace an address if the composer can turn the label back into that same address. */
export const typedMentions = (
	body: string,
	people: ReadonlyArray<Person>,
	broadcasts = false,
): string => {
	const offered = mentionablesOf(people, broadcasts)
	return shownMentions(
		body,
		offered.map(({ id, name }) => ({ email: id, name })),
		broadcasts,
	)
}

/**
 * A stored message as plain words on one line, the way a row or a search hit quotes it: a mention
 * by name, a link by its words, no Markdown marks or list dashes, its blocks one after another. A
 * message cut off mid-way keeps what can't be read as written.
 */
export const saidIn = (stored: string, people: ReadonlyArray<Person>) =>
	fromMarkdown(shownMentions(stored, people), () => "said")
		.map((block) => plainText(block.content))
		.join(" ")
		.replaceAll(/\s+/gu, " ")
		.trim()
