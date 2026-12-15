import { Option, Schema } from "effect"
import type { Status } from "./Issues.ts"
import { personOnly } from "./People.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// The rules Kira comes with: what a pull request does to the issues it says it fixes. Each is a
// moment and what happens then, set for everywhere and, where a project differs, for that project.
// One never set does what it always did, so a workspace that set nothing sees nothing change. Only
// what a person set is kept, one row of settings each.

/** Each rule, by the moment it waits for. */
export const BuiltInRule = Schema.Literals(["pr_opened", "pr_ready", "pr_merged", "pr_closed"])
export type BuiltInRule = typeof BuiltInRule.Type

/** A status a rule may move an issue to. */
export const RuleStatus = Schema.Literals([
	"backlog",
	"todo",
	"in_progress",
	"in_review",
	"done",
	"canceled",
])
export type RuleStatus = typeof RuleStatus.Type

/** What a rule does: nothing, or moves the issue to a status. */
export const RuleDoes = Schema.Union([
	Schema.TaggedStruct("Off", {}),
	Schema.TaggedStruct("Move", { to: RuleStatus }),
])
export type RuleDoes = typeof RuleDoes.Type

/** What each rule does until a person says otherwise: an opened one starts the issue, a merged one finishes it. */
export const RULE_USUAL: Readonly<Record<BuiltInRule, RuleDoes>> = {
	pr_opened: { _tag: "Move", to: "in_progress" },
	pr_ready: { _tag: "Off" },
	pr_merged: { _tag: "Move", to: "done" },
	pr_closed: { _tag: "Off" },
}

/** The statuses each rule may move to, the one a person most likely wants first. */
export const RULE_TARGETS: Readonly<Record<BuiltInRule, ReadonlyArray<RuleStatus>>> = {
	pr_opened: ["in_progress", "in_review", "todo"],
	pr_ready: ["in_review", "in_progress"],
	pr_merged: ["done", "in_review"],
	pr_closed: ["todo", "backlog", "in_progress", "canceled"],
}

/** An issue's way forward. Triage waits for a person, and a finished one stays finished. */
const FORWARD: ReadonlyArray<Status> = ["backlog", "todo", "in_progress", "in_review", "done"]
const FINISHED: ReadonlySet<Status> = new Set<Status>(["done", "canceled", "duplicate"])

/**
 * Whether a rule moves an issue from where it is: only ever forward, but for a pull request closed
 * without merging, which takes it back or cancels it. Never out of triage, never a finished one.
 */
export const ruleMoves = (rule: BuiltInRule, from: Status, to: RuleStatus): boolean => {
	if (FINISHED.has(from) || !FORWARD.includes(from)) {
		return false
	}
	if (to === "canceled") {
		return rule === "pr_closed"
	}
	const ahead = FORWARD.indexOf(to) - FORWARD.indexOf(from)
	return rule === "pr_closed" ? ahead < 0 : ahead > 0
}

/** A rule as a person set it: for a project, or for everywhere when it names none. */
export const RuleSet = Schema.Struct({
	rule: BuiltInRule,
	project: Schema.NullOr(Id),
	does: RuleDoes,
	by: Schema.String,
	at: Schema.Int,
})
export type RuleSet = typeof RuleSet.Type

/** What a rule does in a project: what was set for it, else for everywhere, else the usual. */
export const ruleIn = (
	set: ReadonlyArray<RuleSet>,
	rule: BuiltInRule,
	project: string | null,
): RuleDoes => {
	const at = (where: string | null) =>
		set.find((each) => each.rule === rule && each.project === where)?.does
	return (project === null ? undefined : at(project)) ?? at(null) ?? RULE_USUAL[rule]
}

/** The rules as their page shows them. */
export const RulesShown = Schema.Struct({
	set: Schema.Array(RuleSet),
	/** whether the code host ever told of a pull request: until it does, none of them starts */
	heard: Schema.Boolean,
})
export type RulesShown = typeof RulesShown.Type

/** A rule's name in settings, before its moment and, for one project's, the project. */
const KEPT = "rule:"
const keptAs = (rule: BuiltInRule, project: string | null): string =>
	`${KEPT}${rule}${project === null ? "" : `:${project}`}`

const readSet = Schema.decodeUnknownOption(Schema.fromJsonString(RuleSet))

export const makeBuiltInRules = (
	sql: Sql,
	records: Pick<Records, "once" | "beat">,
	heard: () => boolean,
) => {
	/** Every rule a person set. One this build can't read is left out: it does the usual. */
	const kept = (): ReadonlyArray<RuleSet> =>
		rows(
			sql,
			Schema.Struct({ value: Schema.String }),
			`SELECT value FROM settings WHERE name LIKE '${KEPT}%' ORDER BY name`,
		).flatMap(({ value }) => Option.toArray(readSet(value)))
	const shown = (): RulesShown => ({ set: kept(), heard: heard() })
	return {
		shown,
		/** What a rule does for an issue in this project. */
		does: (rule: BuiltInRule, project: string | null): RuleDoes => ruleIn(kept(), rule, project),
		/**
		 * Sets what a rule does, everywhere or in one project, by a person; null takes back what was
		 * set there, so the project does as everywhere, and everywhere the usual.
		 */
		set: (
			rule: BuiltInRule,
			project: string | null,
			does: RuleDoes | null,
			actor: Actor,
			key: string,
		): RulesShown => {
			records.once(key, () => {
				personOnly("SetBuiltInRule", actor)
				if (
					project !== null &&
					!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", project)
				) {
					throw refusal("NotFound")
				}
				if (does?._tag === "Move" && !RULE_TARGETS[rule].includes(does.to)) {
					throw refusal("BadInput", "That rule can't move an issue there.")
				}
				const name = keptAs(rule, project)
				if (does === null) {
					sql.run("DELETE FROM settings WHERE name = ?", name)
				} else {
					const row: RuleSet = { rule, project, does, by: actor.by, at: actor.at }
					sql.run(
						"INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
						name,
						JSON.stringify(row),
					)
				}
				records.beat()
				return name
			})
			return shown()
		},
	}
}
