import { Option, Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email, Id } from "./Values.ts"

// What Triage keeps beside the automations that are its rules: the order they are tried in, what
// follows one that matches, and who takes turns at it. A rule is an ordinary automation; being in
// this list is what makes it one of Triage's. Both are settings, one row each.

/** What follows a rule that matches an issue: the rules after it are left alone, or tried too. */
export const AfterMatch = Schema.Literals(["stop", "continue"])
export type AfterMatch = typeof AfterMatch.Type

export const RulePlace = Schema.Struct({ automation: Id, after: AfterMatch })
export type RulePlace = typeof RulePlace.Type

/** The most rules Triage holds: each is asked of every new issue. */
export const RULES_MOST = 50
const RuleList = Schema.Array(RulePlace).check(Schema.isMaxLength(RULES_MOST))

/** Who takes turns at Triage, a week each, in this order; the first one's week is the one of `from`. */
export const Rota = Schema.Struct({
	people: Schema.Array(Email).check(Schema.isMaxLength(50)),
	from: Schema.Int,
})
export type Rota = typeof Rota.Type

const RULES = "triage_rules"
const ROTA = "triage_rota"

const kept = <A>(
	sql: Sql,
	name: string,
	read: (value: string) => Option.Option<A>,
): A | undefined =>
	rows(
		sql,
		Schema.Struct({ value: Schema.String }),
		"SELECT value FROM settings WHERE name = ?",
		name,
	).flatMap(({ value }) => Option.toArray(read(value)))[0]

const readRules = Schema.decodeUnknownOption(Schema.fromJsonString(RuleList))
const readRota = Schema.decodeUnknownOption(Schema.fromJsonString(Rota))

const keep = (sql: Sql, name: string, value: string) =>
	sql.run(
		"INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
		name,
		value,
	)

/** Triage's rules, in the order they are tried. */
export const rulesKept = (sql: Sql): ReadonlyArray<RulePlace> => kept(sql, RULES, readRules) ?? []
export const keepRules = (sql: Sql, rules: ReadonlyArray<RulePlace>) =>
	keep(sql, RULES, JSON.stringify(rules))

export const rotaKept = (sql: Sql): Rota | undefined => kept(sql, ROTA, readRota)
export const keepRota = (sql: Sql, rota: Rota) => keep(sql, ROTA, JSON.stringify(rota))

/**
 * Of the automations a new issue matches, those that run: every one that is no rule of Triage's,
 * and its rules in their order up to the first that stops there.
 */
export const afterRules = <A extends { readonly id: string }>(
	matched: ReadonlyArray<A>,
	rules: ReadonlyArray<RulePlace>,
): ReadonlyArray<A> => {
	const ofTriage = rules.flatMap((rule) => {
		const automation = matched.find((each) => each.id === rule.automation)
		return automation === undefined ? [] : [{ automation, after: rule.after }]
	})
	const stops = ofTriage.findIndex(({ after }) => after === "stop")
	return [
		...matched.filter((each) => !rules.some((rule) => rule.automation === each.id)),
		...ofTriage
			.slice(0, stops === -1 ? ofTriage.length : stops + 1)
			.map(({ automation }) => automation),
	]
}

const WEEK = 7 * 86_400_000
/** The Monday, 00:00 UTC, of a moment's week: the first of them all was 1970-01-05. */
const MONDAY = 4 * 86_400_000
const weekOf = (at: number) => Math.floor((at - MONDAY) / WEEK)

/** Who is on triage at a moment: of those who take turns and are still here, the one whose week it is. */
export const onTriage = (
	rota: Rota | undefined,
	here: (person: string) => boolean,
	at: number,
): string | null => {
	const people = rota?.people.filter(here) ?? []
	const turn = rota === undefined ? 0 : Math.max(0, weekOf(at) - weekOf(rota.from))
	return people.at(people.length === 0 ? 0 : turn % people.length) ?? null
}

/** How an assignee names whoever is on triage that week, at the door and in a rule's step. */
export const ON_TRIAGE = "on triage"
