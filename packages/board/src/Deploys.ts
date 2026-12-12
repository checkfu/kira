import { Schema } from "effect"
import { digestOf } from "./Docs.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Deploys of the team's Workers, as Kira sees them: each Worker version that served a call is a
// deploy, numbered per Worker in the order Kira first saw it. They come from the traces Kira's
// collector already reads, so no key to Cloudflare is needed. A deploy is written by the board
// itself and takes no command from anyone: it is a mirror. Going back to a version seen before is
// that deploy being current again, not a new one; rollouts that send calls to two versions at once
// would otherwise make up deploys.

/** The most versions one hand-over may carry. */
export const VERSIONS_AT_ONCE = 50
/** How stale a deploy's last-seen may grow before a sighting writes it again. */
export const SEEN_EVERY = 10 * 60_000
/** How long the current version must go unseen before an older one serving again is a rollback. */
export const QUIET_BEFORE_BACK = 3 * SEEN_EVERY

/** Who writes what the collector saw of versions: the board itself. */
export const deploysActor = (at: number): Actor => ({
	by: "deploys",
	kind: "system",
	for: null,
	door: "system",
	at,
})

const short = (most: number) => Schema.String.check(Schema.isMaxLength(most))

/** One Worker version the collector saw serve a call. */
export const VersionSeen = Schema.Struct({
	worker: short(200).check(Schema.isMinLength(1)),
	version: short(200).check(Schema.isMinLength(1)),
	/** what the deploy named it: a tag and a message, either of which may carry a commit */
	tag: short(300),
	message: short(300),
	at: Schema.Int,
})
export type VersionSeen = typeof VersionSeen.Type

export const Deploy = Schema.Struct({
	id: Id,
	worker: Schema.String,
	version: Schema.String,
	/** its place among the Worker's deploys, from 1, in the order Kira first saw them */
	number: Schema.Int,
	tag: Schema.String,
	message: Schema.String,
	/** the commit, when its tag or message names one */
	sha: Schema.NullOr(Schema.String),
	/** whether it is the version the Worker serves now, as last seen */
	current: Schema.Boolean,
	firstSeen: Schema.Int,
	lastSeen: Schema.Int,
})
export type Deploy = typeof Deploy.Type

const Row = Schema.Struct({ ...Deploy.fields, current: Flag })
const COLUMNS = `id, worker, version, number, tag, message, sha, current,
	first_seen AS firstSeen, last_seen AS lastSeen`
const shown = (row: typeof Row.Type): Deploy => ({ ...row, current: row.current === 1 })

export const deployIdOf = (worker: string, version: string) =>
	`dep_${digestOf(`${worker}\n${version}`).slice(0, 32)}`

/** A commit named in a deploy's tag or message: the first run of 7 to 40 hex digits on its own. */
export const shaIn = (...texts: ReadonlyArray<string>): string | null => {
	for (const text of texts) {
		const found = /(?:^|[^0-9a-f])([0-9a-f]{7,40})(?![0-9a-f])/iu.exec(text)?.[1]
		if (found !== undefined) {
			return found.toLowerCase()
		}
	}
	return null
}

export const deployType = (): RecordType => ({
	name: "deploy",
	table: "deploys",
	// a mirror: nothing about it is anyone's to change
	fields: {},
	facts: ["current", "last_seen"],
	check: () => {
		throw refusal(
			"NotAllowedHere",
			"A deploy is a mirror of what ran: nothing on it is changed here.",
		)
	},
})

export const makeDeploys = (sql: Sql, records: Records) => {
	const read = (id: string): Deploy | undefined => {
		const [row] = rows(sql, Row, `SELECT ${COLUMNS} FROM deploys WHERE id = ?`, id)
		return row === undefined ? undefined : shown(row)
	}
	/** One sighting; whether it wrote anything. */
	const take = (seen: VersionSeen): boolean => {
		const id = deployIdOf(seen.worker, seen.version)
		const found = read(id)
		const actor = deploysActor(seen.at)
		if (found === undefined) {
			const number =
				(rows(
					sql,
					Schema.Struct({ last: Schema.NullOr(Schema.Int) }),
					"SELECT MAX(number) AS last FROM deploys WHERE worker = ?",
					seen.worker,
				)[0]?.last ?? 0) + 1
			sql.run("UPDATE deploys SET current = 0 WHERE worker = ? AND current = 1", seen.worker)
			sql.run(
				`INSERT INTO deploys (id, worker, version, number, tag, message, sha, current,
					first_seen, last_seen, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
				id,
				seen.worker,
				seen.version,
				number,
				seen.tag,
				seen.message,
				shaIn(seen.tag, seen.message),
				seen.at,
				seen.at,
				seen.at,
				seen.at,
			)
			records.created(
				"deploy",
				id,
				{ worker: seen.worker, version: seen.version, number },
				actor,
				`deploy:${id}`,
			)
			return true
		}
		// an older version serving again, once the current one has gone quiet, is that deploy
		// current again; while both serve, as in a rollout, the current one stays
		const now = found.current
			? undefined
			: rows(
					sql,
					Schema.Struct({ id: Schema.String, lastSeen: Schema.Int }),
					"SELECT id, last_seen AS lastSeen FROM deploys WHERE worker = ? AND current = 1",
					seen.worker,
				)[0]
		const back = !found.current && (now === undefined || now.lastSeen < seen.at - QUIET_BEFORE_BACK)
		// nothing moved: no write
		if (!back && seen.at < found.lastSeen + SEEN_EVERY) {
			return false
		}
		sql.run("UPDATE deploys SET last_seen = MAX(last_seen, ?) WHERE id = ?", seen.at, id)
		if (back) {
			if (now !== undefined) {
				records.set("deploy", now.id, "current", 0, actor, `deploy:${now.id}:off:${seen.at}`)
			}
			records.set("deploy", id, "current", 1, actor, `deploy:${id}:on:${seen.at}`)
		}
		return true
	}

	return {
		get: read,

		/** A Worker's deploy by the version it ran. */
		ofVersion: (worker: string, version: string): Deploy | undefined =>
			read(deployIdOf(worker, version)),

		/** The deploys, newest first: of one Worker, or of all. */
		list: (worker?: string): ReadonlyArray<Deploy> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM deploys ${worker === undefined ? "" : "WHERE worker = ?"}
				ORDER BY first_seen DESC, number DESC LIMIT 500`,
				...(worker === undefined ? [] : [worker]),
			).map(shown),

		/** A Worker's first deploy first seen after then, if any. */
		firstAfter: (worker: string, at: number): Deploy | undefined => {
			const [row] = rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM deploys WHERE worker = ? AND first_seen > ?
				ORDER BY first_seen, number LIMIT 1`,
				worker,
				at,
			)
			return row === undefined ? undefined : shown(row)
		},

		/**
		 * What the collector saw of versions: each a deploy the first time, numbered after the
		 * Worker's last; one seen again, after another took over, is current again. All of a
		 * hand-over or none. Answers how many sightings wrote anything.
		 */
		seen: (batch: ReadonlyArray<VersionSeen>): number => {
			if (batch.length > VERSIONS_AT_ONCE || !batch.every(Schema.is(VersionSeen))) {
				throw refusal(
					"BadInput",
					`At most ${VERSIONS_AT_ONCE} versions at once, each as the collector sends it.`,
				)
			}
			return sql.atomically(() => [...batch].sort((a, b) => a.at - b.at).filter(take).length)
		},
	}
}

export type Deploys = ReturnType<typeof makeDeploys>
