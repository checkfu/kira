import { Schema } from "effect"
import { emailOf, personOnly } from "./People.ts"
import type { People } from "./People.ts"
import { refusal } from "./Refused.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** An external agent's id, made when its person allows it on the consent page. */
export const AgentId = Schema.String.check(Schema.isPattern(/^agent_[0-9a-f]{32}$/u))

/** The app's own name for itself ("Claude"), shown as "Ada via Claude". */
export const ClientName = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(200),
)

/**
 * An app a person connected over MCP. It acts for that person, and only
 * while it is connected and they are still a member. Kira does not run it.
 */
export const Agent = Schema.Struct({
	id: AgentId,
	client: ClientName,
	owner: Email,
	connected: Schema.Boolean,
	connectedAt: Schema.Int,
	disconnectedAt: Schema.NullOr(Schema.Int),
	/** Paused by its person: every call is refused until they resume it. It stays signed in. */
	paused: Schema.Boolean,
	/** Whether it may change things. A read-only agent reads everything and may still post messages. */
	mayWrite: Schema.Boolean,
	/** Whether its person trusts this sign-in: what an untrusted agent writes is marked as from outside. */
	trusted: Schema.Boolean,
	/**
	 * Whether it may start a coding session on its person's machine without their yes each
	 * time. Off, every start waits for them. Only the person sets it, never the agent.
	 */
	mayStartCode: Schema.Boolean,
})
export type Agent = typeof Agent.Type

/**
 * A connected agent as every member may know it: enough to name it in a
 * message ("Claude · Ada's") and to show that name where it is named.
 * Nothing of what its person chose for it.
 */
export const AgentName = Schema.Struct({
	id: AgentId,
	client: ClientName,
	owner: Email,
	connectedAt: Schema.Int,
})
export type AgentName = typeof AgentName.Type

/** What a person chooses about their agent, on the consent page and after. */
export const AgentChoice = Schema.Literals(["paused", "mayWrite", "trusted", "mayStartCode"])
export type AgentChoice = typeof AgentChoice.Type
const CHOICE_COLUMN = {
	paused: "paused",
	mayWrite: "may_write",
	trusted: "trusted",
	mayStartCode: "may_start_code",
} as const

const Row = Schema.Struct({
	...Agent.fields,
	connected: Flag,
	paused: Flag,
	mayWrite: Flag,
	trusted: Flag,
	mayStartCode: Flag,
})
const shown = (row: typeof Row.Type): Agent => ({
	...row,
	connected: row.connected === 1,
	paused: row.paused === 1,
	mayWrite: row.mayWrite === 1,
	trusted: row.trusted === 1,
	mayStartCode: row.mayStartCode === 1,
})
const SELECT =
	"SELECT id, client, owner, connected, connected_at AS connectedAt, disconnected_at AS disconnectedAt, paused, may_write AS mayWrite, trusted, may_start_code AS mayStartCode FROM agents"

/**
 * Who is calling, as every change records it: a person, or an agent acting
 * for the person who connected it. The caller's identity comes from the
 * gate (Cloudflare Access and the door's sign-in), never from the request.
 */
export const actorOf = (
	member: string,
	agent: string | null,
	door: Actor["door"],
	at: number,
): Actor =>
	agent === null
		? { by: emailOf(member), kind: "person", for: emailOf(member), door, at }
		: { by: agent, kind: "agent", for: emailOf(member), door, at }

/** The UTC day a moment falls on: an agent's session is one such day. */
const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10)

export const makeAgents = (sql: Sql, people: People) => {
	const get = (id: string): Agent | undefined => {
		const [row] = rows(sql, Row, `${SELECT} WHERE id = ?`, id)
		return row === undefined ? undefined : shown(row)
	}
	const marked = (agent: string, at: number): string | undefined =>
		rows(
			sql,
			Schema.Struct({ why: Schema.String }),
			"SELECT why FROM session_marks WHERE agent = ? AND day = ?",
			agent,
			dayOf(at),
		)[0]?.why
	/** An agent its person may change: theirs, and only by them, on a screen. */
	const own = (id: string, actor: Actor): Agent => {
		const agent = get(id)
		if (agent === undefined) {
			throw refusal("NotFound")
		}
		if (agent.owner !== emailOf(actor.by)) {
			throw refusal("NotYours")
		}
		return agent
	}

	return {
		/**
		 * Connects an app for the person who allowed it. Only that person, on a
		 * screen; connecting again changes nothing. An id is used once: a
		 * disconnected agent stays disconnected, and the app signs in anew.
		 */
		connect: (
			id: string,
			client: string,
			actor: Actor,
			/** What the person chose on the consent page: by default it may write and isn't trusted. */
			choices: { readonly mayWrite?: boolean; readonly trusted?: boolean } = {},
		): Agent => {
			personOnly("ConnectAgent", actor)
			if (!Schema.is(AgentId)(id) || !Schema.is(ClientName)(client)) {
				throw refusal("BadInput")
			}
			const before = get(id)
			if (before !== undefined) {
				if (before.owner !== emailOf(actor.by)) {
					throw refusal("NotYours")
				}
				if (!before.connected) {
					throw refusal("IdTaken", "That agent was disconnected. Connect the app again.")
				}
				return before
			}
			if (!people.has(actor.by)) {
				throw refusal("NotAMember")
			}
			sql.run(
				"INSERT INTO agents (id, client, owner, connected, connected_at, may_write, trusted) VALUES (?, ?, ?, 1, ?, ?, ?)",
				id,
				client,
				emailOf(actor.by),
				actor.at,
				choices.mayWrite === false ? 0 : 1,
				choices.trusted === true ? 1 : 0,
			)
			const connected = get(id)
			if (connected === undefined) {
				throw refusal("NotFound")
			}
			return connected
		},

		/** Ends an agent's access. Only its person; disconnecting again changes nothing. */
		disconnect: (id: string, actor: Actor): Agent => {
			personOnly("DisconnectAgent", actor)
			const agent = own(id, actor)
			if (agent.connected) {
				sql.run("UPDATE agents SET connected = 0, disconnected_at = ? WHERE id = ?", actor.at, id)
				// it asks nothing more: the questions it left open are withdrawn, their commands erased
				sql.run(
					`UPDATE approvals SET state = 'withdrawn', input = NULL, shown = command, answered_at = ?
					WHERE agent = ? AND state = 'asked'`,
					actor.at,
					id,
				)
			}
			return get(id) ?? agent
		},

		/**
		 * Changes one of its person's choices: pause or resume it, let it write
		 * or only read, trust it or not. Only its person; it applies from the
		 * agent's next call.
		 */
		set: (id: string, choice: AgentChoice, to: boolean, actor: Actor): Agent => {
			personOnly("ChangeAgent", actor)
			const agent = own(id, actor)
			sql.run(`UPDATE agents SET ${CHOICE_COLUMN[choice]} = ? WHERE id = ?`, to ? 1 : 0, id)
			return get(id) ?? agent
		},

		get,

		/**
		 * Marks an agent's session of that day as having been handed something
		 * from outside the team: once, with the first thing that did it. The
		 * door calls it before it answers with such a thing.
		 */
		mark: (agent: string, at: number, why: string): void => {
			sql.run(
				"INSERT OR IGNORE INTO session_marks (agent, day, at, why) VALUES (?, ?, ?, ?)",
				agent,
				dayOf(at),
				at,
				why,
			)
		},
		/** What marked an agent's session of that day, if anything has. */
		marked,
		/** The connected agents an app calls by this name ("Claude"), whatever the case. */
		connectedNamed: (client: string): ReadonlyArray<Agent> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE connected = 1 AND lower(client) = lower(?) ORDER BY connected_at DESC, id`,
				client.trim(),
			).map(shown),
		/** Every connected agent, by name and person only, in the order they were connected. */
		names: (): ReadonlyArray<AgentName> =>
			rows(
				sql,
				AgentName,
				"SELECT id, client, owner, connected_at AS connectedAt FROM agents WHERE connected = 1 ORDER BY connected_at, id",
			),
		/** A person's agents, newest first. */
		of: (owner: string): ReadonlyArray<Agent> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE owner = ? ORDER BY connected_at DESC, id`,
				emailOf(owner),
			).map(shown),

		/**
		 * The gate's check on every call, reads included: the person is a
		 * member, and an agent is still connected and acts for its own person.
		 * Answers who the call is by; a non-member is NotAMember, an agent no longer
		 * signed in for its person is SignedOut.
		 */
		/**
		 * Whether an app's sign-in still stands: its person is in the workspace
		 * and the agent is connected for them. Paused is still signed in. The
		 * door asks this before every call: when it is false the app is
		 * answered 401 and its grant is ended, so it signs in again or stops.
		 */
		signedIn: (member: string, agent: string): boolean => {
			const found = get(agent)
			return (
				people.has(member) &&
				found !== undefined &&
				found.connected &&
				found.owner === emailOf(member)
			)
		},

		admit: (member: string, agent: string | null, door: Actor["door"], at: number): Actor => {
			if (!people.has(member)) {
				throw refusal("NotAMember")
			}
			if (agent !== null) {
				const found = get(agent)
				if (found === undefined || !found.connected || found.owner !== emailOf(member)) {
					throw refusal("SignedOut", "This app's sign-in has ended. Connect it again.")
				}
				// paused is not signed out: the app keeps its sign-in and is told to wait
				if (found.paused) {
					throw refusal("Paused")
				}
			}
			const actor = actorOf(member, agent, door, at)
			// what an agent its person doesn't trust writes is marked as from outside, and so is
			// what a trusted one writes once its session today was handed something from outside
			if (agent === null) {
				return actor
			}
			if (get(agent)?.trusted !== true) {
				return { ...actor, outside: true, untrusted: true }
			}
			return marked(agent, at) === undefined ? actor : { ...actor, outside: true }
		},
	}
}
export type Agents = ReturnType<typeof makeAgents>
