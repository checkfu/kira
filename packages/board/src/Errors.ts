import { Effect, Schema } from "effect"
import { digestOf } from "./Docs.ts"
import { fingerprintOf, scrubbed, titleOf } from "./ErrorPrints.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"
import type { NewIssue } from "./Issues.ts"

// Errors from the team's own Worker, grouped by kind. The collector hands the board what it saw;
// the board keeps a group per kind (its fingerprint), a count per group, release and ten minutes,
// and at most five scrubbed samples per group and release. A group is a record: it is assigned,
// put in a project, resolved, ignored and opened again, each a line of its history. What an error
// says (its message, its sample) is outside text; a group's title is built from its name and the
// function it was thrown in, never from its words.

/** The ten minutes a count is for. */
export const WINDOW = 10 * 60_000
/** How long counts and samples are kept. */
export const KEPT = 30 * 24 * 60 * 60_000
/** Samples kept per group and release. */
export const SAMPLES_A_RELEASE = 5
/** New groups a source may open in a minute, and in a day; the rest go to its overflow group. */
export const NEW_A_MINUTE = 20
export const NEW_A_DAY = 200
/** The most errors one hand-over may carry. */
export const SEEN_AT_ONCE = 500

/** A spike: at least this many in a window, and this many times the group's usual window. */
export const SPIKE_LEAST = 10
export const SPIKE_TIMES = 5
/** Issues the board files for spikes in a day; past that a spike is only a line on its group. */
export const FILED_A_DAY = 10

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** Who writes what the collector saw: the board itself, never a person or a bot. */
export const errorsActor = (at: number): Actor => ({
	by: "errors",
	kind: "system",
	for: null,
	door: "system",
	at,
})

export const ErrorState = Schema.Literals(["open", "resolved", "ignored"])
export type ErrorState = typeof ErrorState.Type
/** How a group was resolved: by a person's hand, or as quiet after a deploy. */
export const ResolvedHow = Schema.Literals(["hand", "quiet"])

const short = (most: number) => Schema.String.check(Schema.isMaxLength(most))

/** One error the collector saw, as it hands it over. */
export const Seen = Schema.Struct({
	/** the Worker it came from, by script name */
	source: short(200).check(Schema.isMinLength(1)),
	/** the version of the Worker the call ran on */
	release: short(200),
	name: short(500),
	message: short(20_000),
	stack: short(50_000),
	/** what else the call said: its request line, its logs */
	text: short(50_000),
	at: Schema.Int,
})
export type Seen = typeof Seen.Type

export const ErrorGroup = Schema.Struct({
	id: Id,
	source: Schema.String,
	fingerprint: Schema.String,
	title: Schema.String,
	state: ErrorState,
	how: Schema.NullOr(ResolvedHow),
	firstRelease: Schema.String,
	lastRelease: Schema.String,
	resolvedRelease: Schema.NullOr(Schema.String),
	spikeWindow: Schema.NullOr(Schema.Int),
	/** the issue the board filed for it when it spiked: null before (and from a server before it) */
	issue: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** how many times it has opened: 1 when first seen */
	opened: Schema.Int,
	project: Schema.NullOr(Id),
	assignee: Schema.NullOr(Schema.String),
	archived: Schema.Boolean,
	/** whether it holds the errors past its source's cap on new groups */
	overflow: Schema.Boolean,
	lastSeen: Schema.Int,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type ErrorGroup = typeof ErrorGroup.Type

/** A group as the list shows it: with how many times it was seen in the last day. */
export const ErrorListed = Schema.Struct({
	...ErrorGroup.fields,
	// a list from a server before this field reads as none
	lastDay: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
})
export type ErrorListed = typeof ErrorListed.Type

/** A sample: outside text, scrubbed before it was kept. */
export const ErrorSample = Schema.Struct({
	release: Schema.String,
	at: Schema.Int,
	message: Schema.String,
	text: Schema.String,
})
export type ErrorSample = typeof ErrorSample.Type

/** How many times a group was seen in one release, in all and in the last day. */
export const ReleaseCount = Schema.Struct({
	release: Schema.String,
	count: Schema.Int,
	lastDay: Schema.Int,
})

export const ErrorField = Schema.Literals(["state", "project", "assignee", "archived"])
export type ErrorField = typeof ErrorField.Type

const GroupRow = Schema.Struct({
	id: Id,
	source: Schema.String,
	fingerprint: Schema.String,
	title: Schema.String,
	state: ErrorState,
	how: Schema.NullOr(ResolvedHow),
	firstRelease: Schema.String,
	lastRelease: Schema.String,
	resolvedRelease: Schema.NullOr(Schema.String),
	spikeWindow: Schema.NullOr(Schema.Int),
	issue: Schema.NullOr(Id),
	opened: Schema.Int,
	project: Schema.NullOr(Id),
	assignee: Schema.NullOr(Schema.String),
	archived: Flag,
	overflow: Flag,
	lastSeen: Schema.Int,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
const COLUMNS = `id, source, fingerprint, title, state, how, first_release AS firstRelease,
	last_release AS lastRelease, resolved_release AS resolvedRelease, spike_window AS spikeWindow,
	issue, opened, project, assignee, archived, overflow, last_seen AS lastSeen, created_at AS createdAt,
	updated_at AS updatedAt`
const shown = (row: typeof GroupRow.Type): ErrorGroup => ({
	...row,
	archived: row.archived === 1,
	overflow: row.overflow === 1,
})

/** A group's id: from its source and fingerprint, so one kind is one group wherever it is seen. */
export const groupIdOf = (source: string, fingerprint: string) =>
	`err_${digestOf(`${source}\n${fingerprint}`).replace("-", "_")}`

/** The fingerprint of a source's overflow group. */
const OVERFLOW = "overflow"

/** Where a state may go: open to resolved or ignored, and back to open. */
const NEXT: Readonly<Record<ErrorState, ReadonlyArray<ErrorState>>> = {
	open: ["resolved", "ignored"],
	resolved: ["open"],
	ignored: ["open"],
}

export const errorType = (sql: Sql): RecordType => ({
	name: "error",
	table: "error_groups",
	fields: {
		state: ErrorState,
		project: Schema.NullOr(Id),
		assignee: Schema.NullOr(Schema.String),
	},
	facts: [
		"how",
		"last_release",
		"resolved_release",
		"spike_window",
		"issue",
		"opened",
		"last_seen",
		"first_release",
	],
	check: (field, value) => {
		if (
			field === "project" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ?", value)
		) {
			throw refusal("NotFound", "There is no project like that.")
		}
		if (
			field === "assignee" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", value)
		) {
			throw refusal("BadInput", "An error group is assigned to a member.")
		}
	},
	checkChange: (record, field, to) => {
		const from = record["state"]
		if (field === "state" && Schema.is(ErrorState)(from) && Schema.is(ErrorState)(to)) {
			if (!NEXT[from].includes(to)) {
				throw refusal("BadInput", `An error group that is ${from} can't become ${to}.`)
			}
		}
	},
	// resolving keeps the release it was resolved in, and how; opening again clears both
	follow: (record, field, to) => {
		if (field !== "state") {
			return
		}
		if (to === "resolved") {
			sql.run(
				"UPDATE error_groups SET how = COALESCE(how, 'hand'), resolved_release = last_release WHERE id = ?",
				String(record["id"]),
			)
		} else {
			sql.run(
				"UPDATE error_groups SET how = NULL, resolved_release = NULL WHERE id = ?",
				String(record["id"]),
			)
		}
	},
})

/** What the board does with issues when a group spikes: files one, posts in one, asks after one. */
export interface Filing {
	readonly file: (issue: NewIssue, actor: Actor, key: string) => void
	readonly post: (
		message: {
			readonly id: string
			readonly homeType: "issue"
			readonly home: string
			readonly body: string
		},
		actor: Actor,
		key: string,
	) => void
	/** whether an issue stands and is still to do: not done, canceled, a duplicate, or archived */
	readonly isOpen: (issue: string) => boolean
}

/** What one turn of the clock did: groups marked as spiking, issues filed, groups it couldn't file for. */
export interface Tended {
	readonly spiked: number
	readonly filed: number
	readonly failed: number
	/** groups resolved as quiet after a deploy */
	readonly quieted: number
}

/** The issue a group's opening files: one per group and opening, so a second spike files none. */
export const issueIdOf = (group: string, opened: number) => `iss_${group}_${opened}`

/** What the board knows of a Worker's deploys, for releases to be compared and quiet watched. */
export interface Releases {
	/** a release's place among its Worker's deploys; undefined for one Kira never saw serve */
	readonly numberOf: (worker: string, version: string) => number | undefined
	/** the Worker's first deploy first seen after then */
	readonly firstAfter: (
		worker: string,
		at: number,
	) => { readonly version: string; readonly firstSeen: number } | undefined
}

/** Quiet: the group's usual rate would have shown this many in this long, and none came. */
export const QUIET_LEAST = 5
export const QUIET_WINDOW = 30 * 60_000
/** A rarer group waits this many of its usual gaps, and at most this long. */
export const QUIET_GAPS = 3
export const QUIET_MOST = 7 * 24 * 60 * 60_000

export const makeErrors = (sql: Sql, records: Records, filing: Filing, releases: Releases) => {
	/** Whether a release came after the one a group was resolved in, by its Worker's deploys. */
	const newer = (group: ErrorGroup, release: string) => {
		const was =
			group.resolvedRelease === null
				? undefined
				: releases.numberOf(group.source, group.resolvedRelease)
		const now = releases.numberOf(group.source, release)
		return was !== undefined && now !== undefined && now > was
	}

	/**
	 * Resolves as quiet an open group whose issue a merged change fixes, once a deploy of its
	 * Worker after that merge has run long enough that its usual rate would have shown it, and it
	 * has not been seen since. A group with no merged fix is never resolved as quiet.
	 */
	const quiet = (now: number): number => {
		const watched = rows(
			sql,
			Schema.Struct({ id: Schema.String, merged: Schema.Int }),
			`SELECT error_groups.id AS id, MIN(code_changes.merged_at) AS merged
			FROM error_groups
			JOIN code_change_fixes ON code_change_fixes.issue = error_groups.issue
			JOIN code_changes ON code_changes.id = code_change_fixes.change AND code_changes.state = 'merged'
				AND code_changes.merged_at IS NOT NULL
			WHERE error_groups.state = 'open' AND error_groups.archived = 0 AND error_groups.overflow = 0
			GROUP BY error_groups.id`,
		)
		let resolved = 0
		for (const { id, merged } of watched) {
			const group = read(id)
			const deploy = group === undefined ? undefined : releases.firstAfter(group.source, merged)
			if (group === undefined || deploy === undefined || group.lastSeen >= deploy.firstSeen) {
				continue
			}
			const before =
				rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					"SELECT COALESCE(SUM(count), 0) AS count FROM error_counts WHERE group_id = ? AND slot >= ? AND slot < ?",
					id,
					deploy.firstSeen - DAY,
					deploy.firstSeen,
				)[0]?.count ?? 0
			const expected = (before / DAY) * QUIET_WINDOW
			const wait =
				expected >= QUIET_LEAST
					? QUIET_WINDOW
					: before === 0
						? QUIET_MOST
						: Math.min(QUIET_GAPS * (DAY / before), QUIET_MOST)
			if (now - deploy.firstSeen < wait) {
				continue
			}
			sql.atomically(() => {
				const actor = errorsActor(now)
				sql.run("UPDATE error_groups SET how = 'quiet' WHERE id = ?", id)
				records.edit(
					"error",
					id,
					"state",
					"open",
					"resolved",
					actor,
					`error:${id}:quiet:${deploy.version}`,
				)
				sql.run("UPDATE error_groups SET resolved_release = ? WHERE id = ?", deploy.version, id)
			})
			resolved += 1
		}
		return resolved
	}

	const read = (id: string): ErrorGroup | undefined => {
		const [row] = rows(sql, GroupRow, `SELECT ${COLUMNS} FROM error_groups WHERE id = ?`, id)
		return row === undefined ? undefined : shown(row)
	}
	const newSince = (source: string, since: number) =>
		rows(
			sql,
			Schema.Struct({ count: Schema.Int }),
			"SELECT COUNT(*) AS count FROM error_groups WHERE source = ? AND overflow = 0 AND created_at >= ?",
			source,
			since,
		)[0]?.count ?? 0

	/** Issues the board filed since then. */
	const filedSince = (since: number) =>
		rows(
			sql,
			Schema.Struct({ count: Schema.Int }),
			"SELECT COUNT(*) AS count FROM changes WHERE type = 'issue' AND field = 'created' AND by = 'errors' AND at >= ?",
			since,
		)[0]?.count ?? 0

	const forgetOld = (now: number) => {
		sql.run("DELETE FROM error_counts WHERE slot < ?", now - KEPT)
		sql.run("DELETE FROM error_samples WHERE at < ?", now - KEPT)
	}

	/** Opens a group, by the board itself: a line of history like any record's start. */
	const open = (id: string, seen: Seen, fingerprint: string, title: string, overflow: boolean) => {
		const actor = errorsActor(seen.at)
		sql.run(
			`INSERT INTO error_groups (id, source, fingerprint, title, first_release, last_release,
				overflow, last_seen, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			id,
			seen.source,
			fingerprint,
			title,
			seen.release,
			seen.release,
			overflow ? 1 : 0,
			seen.at,
			seen.at,
			seen.at,
		)
		records.created("error", id, { source: seen.source, title }, actor, `error:${id}`)
	}

	/** The group an error goes in: its own kind's, or, past its source's caps, the overflow. */
	const groupFor = (seen: Seen) => {
		const error = { source: seen.source, name: seen.name, message: seen.message, stack: seen.stack }
		const fingerprint = fingerprintOf(error)
		const id = groupIdOf(seen.source, fingerprint)
		if (read(id) !== undefined) {
			return id
		}
		const flooded =
			newSince(seen.source, seen.at - MINUTE) >= NEW_A_MINUTE ||
			newSince(seen.source, seen.at - DAY) >= NEW_A_DAY
		if (!flooded) {
			open(id, seen, fingerprint, titleOf(error), false)
			return id
		}
		const overflow = groupIdOf(seen.source, OVERFLOW)
		if (read(overflow) === undefined) {
			open(overflow, seen, OVERFLOW, "More new kinds of error than a source may open", true)
		}
		return overflow
	}

	const take = (seen: Seen) => {
		const id = groupFor(seen)
		const group = read(id)
		if (group === undefined) {
			return
		}
		sql.run(
			`UPDATE error_groups SET last_seen = MAX(last_seen, ?), last_release = ?, updated_at = ?
			WHERE id = ?`,
			seen.at,
			seen.release,
			seen.at,
			id,
		)
		sql.run(
			`INSERT INTO error_counts (group_id, release, slot, count) VALUES (?, ?, ?, 1)
			ON CONFLICT (group_id, release, slot) DO UPDATE SET count = count + 1`,
			id,
			seen.release,
			Math.floor(seen.at / WINDOW) * WINDOW,
		)
		const samples =
			rows(
				sql,
				Schema.Struct({ count: Schema.Int }),
				"SELECT COUNT(*) AS count FROM error_samples WHERE group_id = ? AND release = ?",
				id,
				seen.release,
			)[0]?.count ?? 0
		if (samples < SAMPLES_A_RELEASE) {
			// scrubbed before it is ever kept
			sql.run(
				"INSERT INTO error_samples (group_id, release, at, message, text) VALUES (?, ?, ?, ?, ?)",
				id,
				seen.release,
				seen.at,
				scrubbed(seen.message),
				scrubbed(seen.text),
			)
		}
		// resolved by hand: seen again, it opens again; resolved as quiet: only seen in a newer
		// release than the one that quieted it
		if (
			group.state === "resolved" &&
			!group.archived &&
			(group.how === "hand" || (group.how === "quiet" && newer(group, seen.release)))
		) {
			records.edit(
				"error",
				id,
				"state",
				"resolved",
				"open",
				errorsActor(seen.at),
				`error:${id}:open:${seen.at}`,
			)
			sql.run("UPDATE error_groups SET opened = opened + 1 WHERE id = ?", id)
		}
	}

	return {
		get: read,

		/** The groups, the most lately seen first: open ones unless a state is asked for. */
		list: (state: ErrorState = "open", now = 0): ReadonlyArray<ErrorListed> =>
			rows(
				sql,
				Schema.Struct({ ...GroupRow.fields, lastDay: Schema.Int }),
				`SELECT ${COLUMNS},
					(SELECT COALESCE(SUM(count), 0) FROM error_counts
						WHERE group_id = error_groups.id AND slot >= ?) AS lastDay
				FROM error_groups WHERE state = ? AND archived = 0
				ORDER BY last_seen DESC, id LIMIT 500`,
				now - DAY,
				state,
			).map((row) => ({ ...shown(row), lastDay: row.lastDay })),

		/**
		 * Joins an issue someone filed for a group to it, so the board's own watch of a fix (`quiet`:
		 * merged, deployed, and not seen since) judges that issue, and a spike posts on it. A group
		 * keeps one open issue: one that has it is refused.
		 */
		link: (id: string, issue: string, actor: Actor, key = `error:${id}:link:${issue}`): void => {
			// sent again under its key it is the same call: no look at how the group stands now
			if (records.ran(key) !== undefined) {
				return
			}
			const group = read(id)
			if (group === undefined) {
				throw refusal("NotFound", "There's no error group with that id.")
			}
			if (group.issue === issue) {
				return
			}
			if (group.issue !== null && filing.isOpen(group.issue)) {
				throw refusal(
					"IdTaken",
					"This error already has an open issue: keep it, or close it first.",
				)
			}
			if (!any(sql, "SELECT 1 FROM issues WHERE id = ? AND archived = 0", issue)) {
				throw refusal("NotFound", "There's no issue like that.")
			}
			records.set("error", id, "issue", issue, actor, key)
		},

		/** A group's samples, newest first. */
		samples: (id: string): ReadonlyArray<ErrorSample> =>
			rows(
				sql,
				ErrorSample,
				`SELECT release, at, message, text FROM error_samples WHERE group_id = ?
				ORDER BY at DESC LIMIT 50`,
				id,
			),

		/** How many times a group was seen in each release it was seen in, the latest first. */
		counts: (id: string, now: number): ReadonlyArray<typeof ReleaseCount.Type> =>
			rows(
				sql,
				ReleaseCount,
				`SELECT release, SUM(count) AS count,
					SUM(CASE WHEN slot >= ? THEN count ELSE 0 END) AS lastDay
				FROM error_counts WHERE group_id = ? GROUP BY release ORDER BY MAX(slot) DESC`,
				now - DAY,
				id,
			),

		/**
		 * Takes what the collector saw, all of it or none: each error into its group, counted, and
		 * sampled while its group and release have room.
		 */
		seen: (batch: ReadonlyArray<Seen>): number => {
			if (batch.length > SEEN_AT_ONCE || !batch.every(Schema.is(Seen))) {
				throw refusal(
					"BadInput",
					`At most ${SEEN_AT_ONCE} errors at once, each as the collector sends it.`,
				)
			}
			sql.atomically(() => batch.forEach(take))
			return batch.length
		},

		/** Assigns a group, puts it in a project, resolves, ignores or opens it, or archives it. */
		edit: (id: string, field: ErrorField, was: Value, to: Value, actor: Actor, key: string) => {
			records.edit("error", id, field, was, to, actor, key)
			const group = read(id)
			if (group === undefined) {
				throw refusal("NotFound")
			}
			return group
		},

		/**
		 * The clock's ten minutes: each group that spiked in the window just ended is marked, once
		 * a window. One that is open and has no open issue about it gets one filed, in triage, in
		 * its project and assigned as it is, by the board, at most ten a day; one whose issue is
		 * open gets a line in that issue's thread, once a day. Then old counts and samples go.
		 * A group the board can't file for is left for the next window; the others go on.
		 */
		tend: (now: number): Tended => {
			const window = Math.floor(now / WINDOW) * WINDOW - WINDOW
			const usual = DAY / WINDOW
			const counted = rows(
				sql,
				Schema.Struct({ id: Schema.String, count: Schema.Int, before: Schema.Int }),
				`SELECT counts.group_id AS id, SUM(counts.count) AS count,
					(SELECT COALESCE(SUM(day.count), 0) FROM error_counts AS day
						WHERE day.group_id = counts.group_id AND day.slot >= ? AND day.slot < ?) AS before
				FROM error_counts AS counts
				JOIN error_groups ON error_groups.id = counts.group_id
				WHERE counts.slot = ? AND error_groups.archived = 0
					AND (error_groups.spike_window IS NULL OR error_groups.spike_window < ?)
				GROUP BY counts.group_id
				HAVING SUM(counts.count) >= ?`,
				window - DAY,
				window,
				window,
				window,
				SPIKE_LEAST,
			)
			const day = Math.floor(now / DAY)
			let spiked = 0
			let filed = 0
			let failed = 0
			for (const { id, count, before } of counted) {
				const baseline = before / usual
				if (count < SPIKE_TIMES * baseline) {
					continue
				}
				try {
					sql.atomically(() => {
						const actor = errorsActor(now)
						records.set("error", id, "spike_window", window, actor, `error:${id}:spike:${window}`)
						spiked += 1
						const group = read(id)
						if (group === undefined || group.state !== "open") {
							return
						}
						if (group.issue !== null && filing.isOpen(group.issue)) {
							if (
								!any(sql, "SELECT 1 FROM error_groups WHERE id = ? AND posted_day = ?", id, day)
							) {
								filing.post(
									{
										id: `msg_${id}_${window}`,
										homeType: "issue",
										home: group.issue,
										body: `This error spiked again: ${count} in ten minutes, against about ${Math.round(baseline)} usually. See [${group.title}](/error/${id}).`,
									},
									actor,
									`error:${id}:post:${window}`,
								)
								sql.run("UPDATE error_groups SET posted_day = ? WHERE id = ?", day, id)
							}
							return
						}
						const issue = issueIdOf(id, group.opened)
						if (issue === group.issue || filedSince(now - DAY) >= FILED_A_DAY) {
							return
						}
						filing.file(
							{
								id: issue,
								title: `Error: ${group.title}`,
								description: `Filed by Kira because this error spiked: ${count} in ten minutes, against about ${Math.round(baseline)} usually. See [${group.title}](/error/${id}).`,
								status: "triage",
								assignee: group.assignee,
								project: group.project,
							},
							actor,
							`error:${id}:file:${group.opened}`,
						)
						records.set("error", id, "issue", issue, actor, `error:${id}:issue:${group.opened}`)
						filed += 1
					})
				} catch {
					failed += 1
				}
			}
			const quieted = quiet(now)
			forgetOld(now)
			return { spiked, filed, failed, quieted }
		},

		/** Forgets counts and samples past what is kept. */
		forgetOld,

		/** Whether any group stands: while none does, the clock need not wake for errors. */
		any: (): boolean => any(sql, "SELECT 1 FROM error_groups WHERE archived = 0"),
	}
}

export type Errors = ReturnType<typeof makeErrors>
