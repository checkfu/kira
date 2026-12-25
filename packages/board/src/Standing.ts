import { botsPersonAlone, yoursAlone } from "./Connections.ts"
import { Schema } from "effect"
import { digestOf } from "./Docs.ts"
import { personOnly } from "./People.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// A standing approval lets one bot use one tool on one connection without a person's yes each
// time: only with the input fields a person fixed, for so many uses, until a day at most thirty
// days away. It never widens: what it covers is fixed when it is granted. It applies on a tool
// set to ask, for an actor that is clean; a marked one (words from outside) never uses it. Each
// use is counted and kept, with what it was used on as a digest and its fields' names, never
// their values. Active until its last use (Spent), a person's revoke or its bot's or
// connection's going (Revoked), or its day (Expired).

/** The furthest ahead a standing approval may end. */
export const STANDING_LASTS_MOST = 30 * 86_400_000
/** The most uses one grant gives. */
export const STANDING_USES_MOST = 100

const StandingState = Schema.Literals(["active", "spent", "revoked", "expired"])
type StandingState = typeof StandingState.Type

/** The input fields a use must match, each exactly. */
export const Fixed = Schema.Record(
	Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_.-]{1,64}$/u)),
	Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Null]),
)
export type Fixed = typeof Fixed.Type

export const NewStanding = Schema.Struct({
	id: Id,
	bot: Schema.String,
	connection: Id,
	tool: Schema.String,
	fixed: Fixed,
	uses: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: STANDING_USES_MOST })),
	expiresAt: Schema.Int,
})
export type NewStanding = typeof NewStanding.Type

export const Standing = Schema.Struct({
	id: Schema.String,
	bot: Schema.String,
	connection: Schema.String,
	tool: Schema.String,
	fixed: Fixed,
	uses: Schema.Int,
	remaining: Schema.Int,
	expiresAt: Schema.Int,
	state: StandingState,
	grantedBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Standing = typeof Standing.Type

const Row = Schema.Struct({
	...Standing.fields,
	fixed: Schema.fromJsonString(Fixed),
})
const COLUMNS =
	"id, bot, connection, tool, fixed, uses, remaining, expires_at AS expiresAt, state, granted_by AS grantedBy, created_at AS createdAt, updated_at AS updatedAt"

/** Whose own account a connection is, if it is one person's. */
const ownAccountOf = (sql: Sql, connection: string) =>
	rows(
		sql,
		Schema.Struct({ own: Schema.NullOr(Schema.String) }),
		"SELECT own_account AS own FROM connections WHERE id = ?",
		connection,
	)[0]?.own

/** A grant is a person's; what it covers never changes after. */
export const standingType = (sql: Sql): RecordType => ({
	name: "standing",
	table: "standing_approvals",
	fields: {},
	facts: ["state"],
	// it is revoked, by an undo of its granting too: put away it would go on standing
	neverPutAway: true,
	undoEnds: { field: "state", from: "active", to: "revoked" },
	mayChange: (record, actor) => {
		personOnly("Standing", actor)
		yoursAlone(sql, ownAccountOf(sql, String(record["connection"])), actor)
	},
})

/** What a call was sent with: its fields, each a JSON value. */
export type Input = Readonly<Record<string, Schema.Json>>

/** What a use is kept as: the input's digest, and the names of the fields it set. */
const keptOf = (input: Input) => ({
	digest: digestOf(
		JSON.stringify(Object.entries(input).toSorted(([a], [b]) => a.localeCompare(b))),
	),
	summary: Object.keys(input).toSorted().join(", ").slice(0, 500),
})

const system = (at: number): Actor => ({
	by: "standing",
	kind: "system",
	for: null,
	door: "system",
	at,
})

export const makeStanding = (sql: Sql, records: Records) => {
	const read = (id: string): Standing | undefined =>
		rows(sql, Row, `SELECT ${COLUMNS} FROM standing_approvals WHERE id = ?`, id)[0]
	const existing = (id: string): Standing => {
		const found = read(id)
		if (found === undefined) {
			throw refusal("NotFound", "There's no such standing approval.")
		}
		return found
	}
	const settle = (id: string, state: StandingState, actor: Actor, key: string) =>
		records.set("standing", id, "state", state, actor, key)

	return {
		get: read,

		/** A connection's standing approvals, active first, newest first. */
		list: (connection: string): ReadonlyArray<Standing> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM standing_approvals WHERE connection = ?
				ORDER BY state != 'active', created_at DESC LIMIT 200`,
				connection,
			),

		/** A person lets a bot of theirs use one tool without asking, within what they fix. */
		grant: (standing: NewStanding, actor: Actor, key: string): Standing =>
			existing(
				records.once(key, () => {
					personOnly("Standing", actor)
					if (!Schema.is(NewStanding)(standing)) {
						throw refusal(
							"BadInput",
							`A standing approval names a bot, a connection and a tool, the fields it fixes, and 1 to ${STANDING_USES_MOST} uses.`,
						)
					}
					if (
						standing.expiresAt <= actor.at ||
						standing.expiresAt > actor.at + STANDING_LASTS_MOST
					) {
						throw refusal("BadInput", "A standing approval ends within thirty days.")
					}
					if (read(standing.id) !== undefined) {
						throw refusal("IdTaken")
					}
					yoursAlone(sql, ownAccountOf(sql, standing.connection), actor)
					botsPersonAlone(sql, standing.bot, actor)
					if (
						!any(
							sql,
							`SELECT 1 FROM connections JOIN connection_tools ON connection_tools.connection = connections.id
							WHERE connections.id = ? AND connections.state = 'working'
								AND (connections.owner = ? OR (
									connections.owner = 'workspace' AND EXISTS (
										SELECT 1 FROM connection_bots WHERE connection = connections.id AND bot = ?
									)
								))
								AND connection_tools.name = ? AND connection_tools.archived = 0`,
							standing.connection,
							standing.bot,
							standing.bot,
							standing.tool,
						)
					) {
						throw refusal("NotFound", "That tool isn't listed on a working connection of that bot.")
					}
					sql.run(
						`INSERT INTO standing_approvals (id, bot, connection, tool, fixed, uses, remaining, expires_at, state, granted_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
						standing.id,
						standing.bot,
						standing.connection,
						standing.tool,
						JSON.stringify(standing.fixed),
						standing.uses,
						standing.uses,
						standing.expiresAt,
						actor.by,
						actor.at,
						actor.at,
					)
					records.created(
						"standing",
						standing.id,
						{
							bot: standing.bot,
							connection: standing.connection,
							tool: standing.tool,
							uses: standing.uses,
						},
						actor,
						key,
					)
					return standing.id
				}),
			),

		/**
		 * A call that would wait for a yes, covered by a standing approval if one fits: the bot's,
		 * for this tool on this connection, still active and in its time, every fixed field equal to
		 * the input's. A marked actor never uses one, and only a tool set to ask or each needs one.
		 * The use is counted; the last spends it. Answers the one used, or nothing.
		 */
		use: (
			call: {
				readonly bot: string
				readonly connection: string
				readonly tool: string
				readonly input: Input
				readonly marked: boolean
			},
			at: number,
		): Standing | undefined =>
			sql.atomically(() => {
				if (call.marked) {
					return undefined
				}
				const policy = rows(
					sql,
					Schema.Struct({ policy: Schema.String }),
					"SELECT policy FROM connection_tools WHERE id = ? AND archived = 0",
					`${call.connection}/${call.tool}`,
				)[0]?.policy
				if (policy !== "ask" && policy !== "each") {
					return undefined
				}
				const fits = rows(
					sql,
					Row,
					`SELECT ${COLUMNS} FROM standing_approvals
					WHERE bot = ? AND connection = ? AND tool = ? AND state = 'active' AND expires_at > ? AND remaining > 0
					ORDER BY expires_at, created_at`,
					call.bot,
					call.connection,
					call.tool,
					at,
				).find((standing) =>
					Object.entries(standing.fixed).every(
						([field, value]) => Object.hasOwn(call.input, field) && call.input[field] === value,
					),
				)
				if (fits === undefined) {
					return undefined
				}
				// one use taken at once: two calls can't both take the last
				const [taken] = rows(
					sql,
					Schema.Struct({ remaining: Schema.Int }),
					"UPDATE standing_approvals SET remaining = remaining - 1, updated_at = ? WHERE id = ? AND remaining > 0 RETURNING remaining",
					at,
					fits.id,
				)
				if (taken === undefined) {
					return undefined
				}
				const kept = keptOf(call.input)
				sql.run(
					"INSERT INTO standing_uses (standing, at, digest, summary) VALUES (?, ?, ?, ?)",
					fits.id,
					at,
					kept.digest,
					kept.summary,
				)
				if (taken.remaining === 0) {
					settle(fits.id, "spent", system(at), `standing:${fits.id}:spent`)
				}
				return existing(fits.id)
			}),

		/** A person takes a standing approval back. */
		revoke: (id: string, actor: Actor, key: string): Standing =>
			existing(
				records.once(key, () => {
					personOnly("Standing", actor)
					const found = existing(id)
					yoursAlone(sql, ownAccountOf(sql, found.connection), actor)
					if (found.state !== "active") {
						throw refusal("NotAllowedHere", "Only an active standing approval is revoked.")
					}
					settle(id, "revoked", actor, key)
					return id
				}),
			),

		/** Those whose day has come are over. */
		expire: (at: number): void =>
			sql.atomically(() => {
				for (const { id } of rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM standing_approvals WHERE state = 'active' AND expires_at <= ?",
					at,
				)) {
					settle(id, "expired", system(at), `standing:${id}:expired`)
				}
			}),

		/** A bot or a connection that went takes its standing approvals with it. */
		revokeFor: (of: { readonly bot?: string; readonly connection?: string }, at: number): void => {
			for (const { id } of rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM standing_approvals WHERE state = 'active' AND (bot = ? OR connection = ?)",
				of.bot ?? null,
				of.connection ?? null,
			)) {
				settle(id, "revoked", system(at), `standing:${id}:revoked:${at}`)
			}
		},

		/** How many times a standing approval was used, newest first. */
		uses: (id: string): ReadonlyArray<{ readonly at: number; readonly summary: string }> =>
			rows(
				sql,
				Schema.Struct({ at: Schema.Int, summary: Schema.String }),
				"SELECT at, summary FROM standing_uses WHERE standing = ? ORDER BY at DESC LIMIT 100",
				id,
			),
	}
}
