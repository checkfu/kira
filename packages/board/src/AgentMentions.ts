import { Schema } from "effect"
import { AgentId } from "./Agents.ts"
import type { Line } from "./Notices.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

/** How many mentions one read hands an agent, oldest first. */
export const MENTIONS_A_READ = 20

/** How long a mention waits to be read. An older one is left out, and deleted by the next read. */
export const MENTION_KEPT_MS = 30 * 24 * 60 * 60 * 1000

/** A message that names an agent, and when it did. */
export const AgentMention = Schema.Struct({ message: Schema.String, at: Schema.Int })
export type AgentMention = typeof AgentMention.Type

/** An agent is named by its id: "@agent_…". Only one agent has it, whatever its app calls itself. */
const NAMED = /@(agent_[0-9a-f]{32})(?![0-9a-z_])/gu

/** The agents a message names, each once, in the order written. */
export const agentsIn = (body: string): ReadonlyArray<string> => [
	...new Set([...body.matchAll(NAMED)].flatMap((match) => match[1] ?? [])),
]

/** The agent an actor is. Mentions are an agent's own: a person has notices. */
const agentOf = (actor: Actor): string => {
	if (actor.kind !== "agent" || !Schema.is(AgentId)(actor.by)) {
		throw refusal("BadInput", "Only an agent has mentions of its own. A person has an inbox.")
	}
	return actor.by
}

/**
 * Messages that name an agent: the agent's own state about threads, as
 * notices are a person's. Plain rows beside history, never in it and never
 * undone. A row is made in one place, `tell`, in the same transaction as the
 * message, and only for an agent that is connected then.
 *
 * A mention is a request from whoever wrote it. It gives the agent nothing
 * it could not do before: what it does in answer is checked as always.
 */
export const makeAgentMentions = (sql: Sql) => {
	const name = (message: string, agents: ReadonlyArray<string>, actor: Actor) => {
		for (const agent of agents) {
			// naming yourself tells you nothing
			if (agent === actor.by) {
				continue
			}
			sql.run(
				`INSERT INTO agent_mentions (agent, message, at)
				SELECT id, ?, ? FROM agents WHERE id = ? AND connected = 1
				ON CONFLICT DO NOTHING`,
				message,
				actor.at,
				agent,
			)
		}
	}
	/** Unread, still kept, and of a message that stands. */
	const WAITING = `FROM agent_mentions n JOIN messages m ON m.id = n.message AND m.archived = 0
		WHERE n.agent = ? AND n.seen_at IS NULL AND n.at > ?`

	return {
		/** Called for every line of history: a new message names its agents, an edit only those it newly names. */
		tell: (line: Line): void => {
			if (line.type !== "message") {
				return
			}
			if (line.field === "created") {
				const body = rows(
					sql,
					Schema.Struct({ body: Schema.String }),
					"SELECT body FROM messages WHERE id = ?",
					line.record,
				)[0]?.body
				if (body !== undefined) {
					name(line.record, agentsIn(body), line.actor)
				}
				return
			}
			if (line.field === "body" && typeof line.now === "string") {
				const before = new Set(typeof line.was === "string" ? agentsIn(line.was) : [])
				name(
					line.record,
					agentsIn(line.now).filter((agent) => !before.has(agent)),
					line.actor,
				)
			}
		},

		/** How many messages name this agent and wait to be read. */
		count: (actor: Actor): number =>
			rows(
				sql,
				Schema.Struct({ count: Schema.Int }),
				`SELECT COUNT(*) AS count ${WAITING}`,
				agentOf(actor),
				actor.at - MENTION_KEPT_MS,
			)[0]?.count ?? 0,

		/**
		 * The oldest messages that name this agent and it has not read, and how
		 * many more wait. Reading marks seen what is handed back, nothing else;
		 * mentions too old to keep are deleted here, so no job is needed.
		 */
		read: (
			actor: Actor,
		): { readonly mentions: ReadonlyArray<AgentMention>; readonly more: number } => {
			const agent = agentOf(actor)
			const since = actor.at - MENTION_KEPT_MS
			return sql.atomically(() => {
				sql.run("DELETE FROM agent_mentions WHERE agent = ? AND at <= ?", agent, since)
				const mentions = rows(
					sql,
					AgentMention,
					`SELECT n.message, n.at ${WAITING} ORDER BY n.at, n.message LIMIT ?`,
					agent,
					since,
					MENTIONS_A_READ,
				)
				for (const mention of mentions) {
					sql.run(
						"UPDATE agent_mentions SET seen_at = ? WHERE agent = ? AND message = ?",
						actor.at,
						agent,
						mention.message,
					)
				}
				const more =
					rows(
						sql,
						Schema.Struct({ count: Schema.Int }),
						`SELECT COUNT(*) AS count ${WAITING}`,
						agent,
						since,
					)[0]?.count ?? 0
				return { mentions, more }
			})
		},
	}
}
export type AgentMentions = ReturnType<typeof makeAgentMentions>
