import { Effect, Schema } from "effect"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** A machine's id: the connector makes it once and keeps it. */
export const MachineId = Schema.String.check(Schema.isPattern(/^machine_[0-9a-f]{32}$/u))

/** What its person calls it: "Studio Mac mini". */
export const MachineName = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(80),
)

/**
 * A computer a person connected, to run coding sessions on with their own
 * tools and logins. kira holds that it is theirs and what they call it.
 * Whether it is reachable right now is not kept here: the object that holds
 * its line knows.
 */
export const Machine = Schema.Struct({
	/** what it said it can do at its last hello: an agent session that is not a terminal. The
	 * row keeps 0/1; the field is said. */
	/** the row keeps 0/1, as the column does; saidAcpOf reads it as said */
	canAcp: Schema.optional(Schema.Finite).pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	/** whether its connector said it can run a bot of its person's; kept as 0/1 too */
	runsBots: Schema.optional(Schema.Finite).pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),

	id: MachineId,
	owner: Email,
	name: MachineName,
	connectedAt: Schema.Int,
	/** When its line last came up or went down. Null until it first connects. */
	lastSeenAt: Schema.NullOr(Schema.Int),
	/** The version of the connector it last called with; null until it has called since kira kept it. */
	connector: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Set once its person revoked it: it may not connect again. */
	revokedAt: Schema.NullOr(Schema.Int),
})
export type Machine = typeof Machine.Type

/** A machine as it is listed: with whether its line to kira is up right now. */
export const MachineListed = Schema.Struct({ ...Machine.fields, online: Schema.Boolean })
export type MachineListed = typeof MachineListed.Type

export const NewMachine = Schema.Struct({ id: MachineId, name: MachineName })
export type NewMachine = typeof NewMachine.Type

const SELECT =
	"SELECT id, owner, name, connected_at AS connectedAt, last_seen_at AS lastSeenAt, revoked_at AS revokedAt, can_acp AS canAcp, runs_bots AS runsBots, connector FROM machines"

/**
 * Machines: the computers people connected. Everyone in the workspace sees
 * every machine and may watch its sessions. Only its owner steers one: a
 * session there runs on its owner's own logins, so nobody else types into
 * it, and only its owner renames or revokes the machine.
 *
 * All of it is a person's to do, never an agent's, whoever it acts for:
 * what a terminal shows is words from outside. Plain rows outside history.
 * Nothing typed or shown in a terminal is ever kept here.
 */
export const makeMachines = (sql: Sql) => {
	const read = (id: string): Machine | undefined =>
		rows(sql, Machine, `${SELECT} WHERE id = ?`, id)[0]

	/** A machine, as any person in the workspace may see it. */
	const seen = (id: string, actor: Actor): Machine => {
		personOnly("Machine", actor)
		const machine = read(id)
		if (machine === undefined) {
			throw refusal("NotFound")
		}
		return machine
	}
	/** The person's own machine: someone else's is theirs to change, not this person's. */
	const own = (id: string, actor: Actor): Machine => {
		const machine = seen(id, actor)
		if (machine.owner !== actor.by) {
			throw refusal("NotYours")
		}
		return machine
	}

	return {
		/**
		 * Connects a machine for the person. Connected again under the same
		 * id, it answers with the machine as it stands; an id that is someone
		 * else's, or one that was revoked, is refused.
		 */
		connect: (machine: NewMachine, actor: Actor): Machine => {
			personOnly("Machine", actor)
			if (!Schema.is(NewMachine)(machine)) {
				throw refusal("BadInput")
			}
			return sql.atomically(() => {
				const before = read(machine.id)
				if (before !== undefined) {
					if (before.owner !== actor.by) {
						throw refusal("IdTaken")
					}
					if (before.revokedAt !== null) {
						throw refusal("NotFound", "This machine was revoked. Connect it again as a new one.")
					}
					return before
				}
				sql.run(
					"INSERT INTO machines (id, owner, name, connected_at) VALUES (?, ?, ?, ?)",
					machine.id,
					actor.by,
					machine.name,
					actor.at,
				)
				return own(machine.id, actor)
			})
		},

		rename: (id: string, name: string, actor: Actor): Machine => {
			if (!Schema.is(MachineName)(name)) {
				throw refusal("BadInput")
			}
			return sql.atomically(() => {
				own(id, actor)
				sql.run("UPDATE machines SET name = ? WHERE id = ?", name, id)
				return own(id, actor)
			})
		},

		/** The person's own machine, to read or change how it is set up. Nobody else's, and not a revoked one. */
		arranged: (id: string, actor: Actor): Machine => {
			const machine = own(id, actor)
			if (machine.revokedAt !== null) {
				throw refusal("NotFound")
			}
			return machine
		},

		/** Revokes a machine: its line is refused from now on. Revoked again, nothing changes. */
		revoke: (id: string, actor: Actor): Machine =>
			sql.atomically(() => {
				own(id, actor)
				sql.run(
					"UPDATE machines SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
					actor.at,
					id,
				)
				return own(id, actor)
			}),

		get: (id: string, actor: Actor): Machine => seen(id, actor),

		/** Every machine in the workspace that still stands, the newest first. Only a person looks. */
		all: (actor: Actor): ReadonlyArray<Machine> => {
			personOnly("Machine", actor)
			return rows(sql, Machine, `${SELECT} WHERE revoked_at IS NULL ORDER BY connected_at DESC, id`)
		},

		/**
		 * Whether this person may open a terminal on a machine, and how: anyone
		 * in the workspace may watch, and only its owner may type. A revoked
		 * machine has no terminals to open.
		 */
		open: (id: string, actor: Actor) => {
			const machine = seen(id, actor)
			if (machine.revokedAt !== null) {
				throw refusal("NotFound")
			}
			return { machine, steer: machine.owner === actor.by }
		},

		/** Whether a machine is this person's to steer: nobody steers one that was revoked. */
		steers: (id: string, actor: Actor): boolean => {
			const machine = seen(id, actor)
			return machine.revokedAt === null && machine.owner === actor.by
		},

		/** A person's machines, the newest first; revoked ones only when asked for. */
		of: (owner: string, options: { readonly revoked?: boolean } = {}): ReadonlyArray<Machine> =>
			rows(
				sql,
				Machine,
				`${SELECT} WHERE owner = ?${options.revoked === true ? "" : " AND revoked_at IS NULL"}
				ORDER BY connected_at DESC, id`,
				owner,
			),

		/**
		 * Whether a machine's own line may come up for this person: it is
		 * theirs and was not revoked.
		 */
		admit: (id: string, owner: string): Machine => {
			const machine = read(id)
			if (machine === undefined || machine.owner !== owner || machine.revokedAt !== null) {
				throw refusal("NotFound")
			}
			return machine
		},

		/** Whether it was revoked, whoever asks: it never comes back under this id. */
		revoked: (id: string): boolean => {
			const machine = read(id)
			return machine !== undefined && machine.revokedAt !== null
		},

		/** Every machine that still stands, whoever's it is, and those revoked since a moment. */
		standingSince: (since: number) =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String, revoked: Schema.Int }),
				`SELECT id, revoked_at IS NOT NULL AS revoked FROM machines
				WHERE revoked_at IS NULL OR revoked_at >= ? ORDER BY id`,
				since,
			),

		/** Its line came up or went down. Not a change: no history, and no page reads again for it. */
		seen: (id: string, at: number): void =>
			sql.run("UPDATE machines SET last_seen_at = ? WHERE id = ?", at, id),

		/** What it said it can do at its hello: that it runs agent sessions that are not terminals. */
		saidAcp: (id: string, can: boolean): void =>
			sql.run("UPDATE machines SET can_acp = ? WHERE id = ?", can ? 1 : 0, id),

		/** Whether its connector can run a bot of its person's: written only as it changes. */
		saidRunsBots: (id: string, can: boolean): void =>
			sql.run(
				"UPDATE machines SET runs_bots = ?1 WHERE id = ?2 AND runs_bots <> ?1",
				can ? 1 : 0,
				id,
			),

		/** Which connector it runs, said on every call: written only as it changes. */
		saidConnector: (id: string, version: string): void =>
			sql.run(
				"UPDATE machines SET connector = ? WHERE id = ? AND connector IS NOT ?",
				version,
				id,
				version,
			),

		/** Whether the machine has said it runs agent sessions that are not terminals. */
		saidAcpOf: (id: string): boolean => (read(id)?.canAcp ?? 0) === 1,
	}
}
export type Machines = ReturnType<typeof makeMachines>
