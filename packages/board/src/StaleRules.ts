import { Option, Schema } from "effect"
import { dayNumber } from "./AutomationDates.ts"
import { Status } from "./Issues.ts"
import { personOnly } from "./People.ts"
import type { Records } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// The built-in rules for issues nobody touches: one closes those left open, one archives those
// finished. Both are off until a person turns them on, for everywhere or for one project in its
// place. An issue is untouched since its last change or the last message on it, whichever is later.
// What a person set is kept in settings, one row each, as the pull request rules are.

/** Each rule; its name is also who its changes are by (SYSTEM_NAMES), so history says which did it. */
export const StaleRule = Schema.Literals(["close_stale", "archive_finished"])
export type StaleRule = typeof StaleRule.Type

/** The statuses each rule may be for. */
export const STALE_STATUSES: Readonly<Record<StaleRule, ReadonlyArray<Status>>> = {
	close_stale: ["triage", "backlog", "todo", "in_progress", "in_review"],
	archive_finished: ["done", "canceled", "duplicate"],
}

/** The longest a rule waits, in months. */
export const MONTHS_MOST = 60

/** What a rule does: nothing, or acts on issues in these statuses untouched for so many months. */
export const StaleAfter = Schema.TaggedStruct("After", {
	months: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MONTHS_MOST })),
	statuses: Schema.Array(Status).check(Schema.isMinLength(1), Schema.isMaxLength(8)),
})
export type StaleAfter = typeof StaleAfter.Type
export const StaleDoes = Schema.Union([Schema.TaggedStruct("Off", {}), StaleAfter])
export type StaleDoes = typeof StaleDoes.Type

/** What each rule is offered as, before a person says otherwise. */
export const STALE_OFFERED: Readonly<Record<StaleRule, StaleAfter>> = {
	close_stale: { _tag: "After", months: 6, statuses: ["backlog", "todo"] },
	archive_finished: { _tag: "After", months: 6, statuses: ["done", "canceled", "duplicate"] },
}

/** A rule as a person set it: for a project, or for everywhere when it names none. */
export const StaleSet = Schema.Struct({
	rule: StaleRule,
	project: Schema.NullOr(Id),
	does: StaleDoes,
	by: Schema.String,
	at: Schema.Int,
})
export type StaleSet = typeof StaleSet.Type

const OFF: StaleDoes = { _tag: "Off" }

/** What a rule does in a project: what was set for it, else for everywhere, else nothing. */
export const staleIn = (
	set: ReadonlyArray<StaleSet>,
	rule: StaleRule,
	project: string | null,
): StaleDoes => {
	const at = (where: string | null) =>
		set.find((each) => each.rule === rule && each.project === where)?.does
	return (project === null ? undefined : at(project)) ?? at(null) ?? OFF
}

/** The most issues one pass changes, so a first one over an old board comes a few at a time. */
export const STALE_AT_ONCE = 50
/** How long until the next pass, when there may be more, and when there is not. */
export const STALE_MORE_IN = 10 * 60_000
const DAY = 24 * 60 * 60_000
export const STALE_EVERY = DAY

/** So many calendar months before a moment; a day the earlier month lacks is its last one. */
export const monthsBefore = (at: number, months: number): number => {
	const day = new Date(at).getUTCDate()
	const back = new Date(at)
	back.setUTCDate(1)
	back.setUTCMonth(back.getUTCMonth() - months)
	const last = new Date(Date.UTC(back.getUTCFullYear(), back.getUTCMonth() + 1, 0)).getUTCDate()
	back.setUTCDate(Math.min(day, last))
	return back.getTime()
}

/** A rule's name in settings, and for one project's, the project. */
const KEPT = "stale:"
const keptAs = (rule: StaleRule, project: string | null): string =>
	`${KEPT}${rule}${project === null ? "" : `:${project}`}`
/** When the next pass is due; none kept is at once, while a rule is on. */
const DUE = "stale_due"

const readSet = Schema.decodeUnknownOption(Schema.fromJsonString(StaleSet))
const Found = Schema.Struct({ id: Schema.String, status: Status })

/** What a closed issue's message says. */
const closedWords = (months: number): string =>
	`Closed: nobody changed this or wrote here for ${months === 1 ? "a month" : `${months} months`}. A built-in rule, “Close stale issues” in Automations, does that. Reopen it and it stays open for that long again.`

export const makeStaleRules = (
	sql: Sql,
	records: Pick<Records, "once" | "beat">,
	board: {
		/** whether every automation is paused: then these wait too */
		readonly paused: () => boolean
		readonly edit: (
			id: string,
			field: "status" | "archived",
			was: Status | boolean,
			to: Status | boolean,
			actor: Actor,
			key: string,
		) => void
		readonly say: (id: string, issue: string, body: string, actor: Actor, key: string) => void
	},
) => {
	/** Every rule a person set. One this build can't read is left out: it does nothing. */
	const kept = (): ReadonlyArray<StaleSet> =>
		rows(
			sql,
			Schema.Struct({ value: Schema.String }),
			`SELECT value FROM settings WHERE name LIKE '${KEPT}%' ORDER BY name`,
		).flatMap(({ value }) => Option.toArray(readSet(value)))
	/**
	 * What a rule's issues are, as a condition and its values: in one project, or for everywhere, in
	 * none or in one with no answer of its own. One with a sub-issue still there is left until that
	 * one is finished, or, to be archived, put away: archiving takes what is below with it. One due
	 * on a day still ahead is not closed, someone plans it; a day is over once it is everywhere.
	 */
	const where = (
		set: ReadonlyArray<StaleSet>,
		rule: StaleRule,
		project: string | null,
		does: StaleAfter,
		now: number,
	) => {
		const before = monthsBefore(now, does.months)
		const own = set.flatMap((each) =>
			each.rule === rule && each.project !== null ? [each.project] : [],
		)
		return {
			clause: `archived = 0 AND status IN (SELECT value FROM json_each(?)) AND updated_at <= ?
				AND ${
					project === null
						? "(project IS NULL OR project NOT IN (SELECT value FROM json_each(?)))"
						: "project = ?"
				}
				AND NOT EXISTS (SELECT 1 FROM messages WHERE home_type = 'issue' AND home = issues.id AND created_at > ?)
				AND NOT EXISTS (SELECT 1 FROM issues AS below WHERE below.parent = issues.id AND below.archived = 0
					${rule === "close_stale" ? "AND below.status NOT IN ('done', 'canceled', 'duplicate')" : ""})
				${rule === "close_stale" ? "AND (due IS NULL OR due < ?)" : ""}`,
			binds: [
				JSON.stringify(does.statuses),
				before,
				project ?? JSON.stringify(own),
				before,
				...(rule === "close_stale" ? [dayNumber(now - DAY)] : []),
			],
		}
	}
	const mayBe = (rule: StaleRule, does: StaleAfter): void => {
		if (!does.statuses.every((status) => STALE_STATUSES[rule].includes(status))) {
			throw refusal("BadInput", "That rule isn't for issues in one of those statuses.")
		}
	}
	/** Each rule that is on, and where. */
	const on = (set: ReadonlyArray<StaleSet>) =>
		set.flatMap(({ rule, project, does }) =>
			does._tag === "After" ? [{ rule, project, does }] : [],
		)
	const keep = (name: string, value: string) =>
		sql.run(
			"INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
			name,
			value,
		)
	return {
		shown: kept,
		/** How many issues a rule would change now, were it to do this there. */
		count: (rule: StaleRule, project: string | null, does: StaleAfter, now: number): number => {
			mayBe(rule, does)
			const { clause, binds } = where(kept(), rule, project, does, now)
			return (
				rows(
					sql,
					Schema.Struct({ many: Schema.Int }),
					`SELECT COUNT(*) AS many FROM issues WHERE ${clause}`,
					...binds,
				)[0]?.many ?? 0
			)
		},
		/**
		 * Sets what a rule does, everywhere or in one project, by a person; null takes back what was
		 * set there. The next pass then comes at once.
		 */
		set: (
			rule: StaleRule,
			project: string | null,
			does: StaleDoes | null,
			actor: Actor,
			key: string,
		): ReadonlyArray<StaleSet> => {
			records.once(key, () => {
				personOnly("SetBuiltInRule", actor)
				if (
					project !== null &&
					!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", project)
				) {
					throw refusal("NotFound")
				}
				if (does?._tag === "After") {
					mayBe(rule, does)
				}
				const name = keptAs(rule, project)
				if (does === null) {
					sql.run("DELETE FROM settings WHERE name = ?", name)
				} else {
					const row: StaleSet = { rule, project, does, by: actor.by, at: actor.at }
					keep(name, JSON.stringify(row))
				}
				sql.run("DELETE FROM settings WHERE name = ?", DUE)
				records.beat()
				return name
			})
			return kept()
		},
		/** When the next pass is due; null while no rule is on, or automations are paused. */
		nextDue: (now: number): number | null => {
			if (board.paused() || on(kept()).length === 0) {
				return null
			}
			const due = rows(
				sql,
				Schema.Struct({ value: Schema.String }),
				"SELECT value FROM settings WHERE name = ?",
				DUE,
			)[0]
			return due === undefined ? now : Number(due.value)
		},
		/**
		 * One pass: each rule that is on changes the issues it is for, the longest untouched first,
		 * STALE_AT_ONCE in all. Each is its own change by the rule, which one undo puts back; a
		 * closed one is told why in a message. Answers the issues changed.
		 */
		tend: (now: number): ReadonlyArray<string> => {
			if (board.paused()) {
				return []
			}
			const set = kept()
			const changed: Array<string> = []
			// each message a name of its own, within the pass
			let said = 0
			for (const { rule, project, does } of on(set)) {
				const { clause, binds } = where(set, rule, project, does, now)
				const found = rows(
					sql,
					Found,
					`SELECT id, status FROM issues WHERE ${clause} ORDER BY updated_at, id LIMIT ?`,
					...binds,
					STALE_AT_ONCE - changed.length,
				)
				for (const { id, status } of found) {
					const actor: Actor = { by: rule, kind: "system", for: null, door: "system", at: now }
					const key = `${rule}:${id}:${now}`
					try {
						sql.atomically(() => {
							if (rule === "archive_finished") {
								board.edit(id, "archived", false, true, actor, key)
								return
							}
							said += 1
							board.say(
								`msg_stale_${now}_${said}`,
								id,
								closedWords(does.months),
								actor,
								`${key}:why`,
							)
							board.edit(id, "status", status, "canceled", actor, key)
						})
						changed.push(id)
					} catch (error) {
						// a change the board will not make is left, as a person's would be
						if (!isRefused(error)) {
							throw error
						}
					}
				}
			}
			keep(DUE, String(now + (changed.length >= STALE_AT_ONCE ? STALE_MORE_IN : STALE_EVERY)))
			return changed
		},
	}
}
