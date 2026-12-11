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
})
export type Agent = typeof Agent.Type

const Row = Schema.Struct({ ...Agent.fields, connected: Flag })
const SELECT =
	"SELECT id, client, owner, connected, connected_at AS connectedAt, disconnected_at AS disconnectedAt FROM agents"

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

export const makeAgents = (sql: Sql, people: People) => {
	const get = (id: string): Agent | undefined => {
		const [row] = rows(sql, Row, `${SELECT} WHERE id = ?`, id)
		return row === undefined ? undefined : { ...row, connected: row.connected === 1 }
	}

	return {
		/**
		 * Connects an app for the person who allowed it. Only that person, on a
		 * screen; connecting again changes nothing. An id is used once: a
		 * disconnected agent stays disconnected, and the app signs in anew.
		 */
		connect: (id: string, client: string, actor: Actor): Agent => {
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
				"INSERT INTO agents (id, client, owner, connected, connected_at) VALUES (?, ?, ?, 1, ?)",
				id,
				client,
				emailOf(actor.by),
				actor.at,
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
			const agent = get(id)
			if (agent === undefined) {
				throw refusal("NotFound")
			}
			if (agent.owner !== emailOf(actor.by)) {
				throw refusal("NotYours")
			}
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

		get,
		/** The connected agents an app calls by this name ("Claude"), whatever the case. */
		connectedNamed: (client: string): ReadonlyArray<Agent> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE connected = 1 AND lower(client) = lower(?) ORDER BY connected_at DESC, id`,
				client.trim(),
			).map((row) => ({ ...row, connected: true })),
		/** A person's agents, newest first. */
		of: (owner: string): ReadonlyArray<Agent> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE owner = ? ORDER BY connected_at DESC, id`,
				emailOf(owner),
			).map((row) => ({ ...row, connected: row.connected === 1 })),

		/**
		 * The gate's check on every call, reads included: the person is a
		 * member, and an agent is still connected and acts for its own person.
		 * Answers who the call is by; a non-member is NotAMember, an agent no longer
		 * signed in for its person is SignedOut.
		 */
		admit: (member: string, agent: string | null, door: Actor["door"], at: number): Actor => {
			if (!people.has(member)) {
				throw refusal("NotAMember")
			}
			if (agent !== null) {
				const found = get(agent)
				if (found === undefined || !found.connected || found.owner !== emailOf(member)) {
					throw refusal("SignedOut", "This app's sign-in has ended. Connect it again.")
				}
			}
			return actorOf(member, agent, door, at)
		},
	}
}
export type Agents = ReturnType<typeof makeAgents>
