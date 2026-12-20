import { Schema } from "effect"
import type { Automation, Automations, Definition, Step } from "./Automations.ts"
import { Condition } from "./Conditions.ts"
import { SettableStatus } from "./Issues.ts"
import type { Labels } from "./Labels.ts"
import { LABELS_ON_AN_ISSUE } from "./Labels.ts"
import { emailOf, personOnly } from "./People.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import type { Sql } from "./Sql.ts"
import {
	AfterMatch,
	keepRota,
	keepRules,
	ON_TRIAGE,
	onTriage,
	RULES_MOST,
	rotaKept,
	rulesKept,
} from "./TriageOrder.ts"
import type { RulePlace } from "./TriageOrder.ts"
import { Email, Id, Priority, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Triage's rules: what a new issue that waits there is given on arrival. Each is an ordinary
// automation, made and turned on here by a person, with a step for each thing it sets; its place
// among the others is kept in TriageOrder.ts. One that does not take the issue out leaves it
// waiting, as an issue filed there does with no rule at all.

/** Whom a rule assigns: one person, or whoever is on triage that week. */
const RuleAssignee = Schema.Union([
	Schema.TaggedStruct("Person", { email: Email }),
	Schema.TaggedStruct("OnTriage", {}),
])
type RuleAssignee = typeof RuleAssignee.Type

/** What a rule sets on an issue that matches; null leaves it as it is. */
export const RuleSets = Schema.Struct({
	assignee: Schema.NullOr(RuleAssignee),
	/** put on beside those it has, by id */
	labels: Schema.Array(Id).check(Schema.isMaxLength(LABELS_ON_AN_ISSUE)),
	priority: Schema.NullOr(Priority),
	project: Schema.NullOr(Id),
	/** takes it out of Triage; null leaves it waiting there */
	status: Schema.NullOr(SettableStatus),
})
export type RuleSets = typeof RuleSets.Type

export const NewTriageRule = Schema.Struct({
	automation: Id,
	title: Title,
	bot: Id,
	/** all of them hold; none is every new issue */
	conditions: Schema.Array(Condition).check(Schema.isMaxLength(10)),
	sets: RuleSets,
	after: AfterMatch,
})
export type NewTriageRule = typeof NewTriageRule.Type

/** A rule as Triage lists it, in its place. */
export const TriageRule = Schema.Struct({
	automation: Id,
	title: Schema.String,
	on: Schema.Boolean,
	after: AfterMatch,
})
export type TriageRule = typeof TriageRule.Type

export const TriageRulesShown = Schema.Struct({
	rules: Schema.Array(TriageRule),
	/** who takes turns, a week each, in their order */
	rota: Schema.Array(Email),
	onTriage: Schema.NullOr(Email),
})
export type TriageRulesShown = typeof TriageRulesShown.Type

const ISSUE = "{{trigger.body.key}}"

/** A rule as the automation that does it: a step for each thing it sets, its way out of Triage last. */
const ruleDefinition = (
	rule: NewTriageRule,
	labelOf: (id: string) => string | undefined,
): Definition => {
	const { assignee, labels, priority, project, status } = rule.sets
	const names = labels.map((id) => {
		const name = labelOf(id)
		if (name === undefined) {
			throw refusal("NotFound", "There's no label like that to put on it.")
		}
		return name
	})
	const acts = [
		...(names.length === 0
			? []
			: [["label", "IssueSetLabels", { issue: ISSUE, labels: names, keep: true }] as const]),
		...(priority === null
			? []
			: [["priority", "IssueSetPriority", { issue: ISSUE, priority }] as const]),
		...(assignee === null
			? []
			: [
					[
						"assign",
						"IssueAssign",
						{ issue: ISSUE, assignee: assignee._tag === "Person" ? assignee.email : ON_TRIAGE },
					] as const,
				]),
		...(project === null
			? []
			: [["project", "IssueSetProject", { issue: ISSUE, project }] as const]),
		...(status === null ? [] : [["status", "IssueSetStatus", { issue: ISSUE, status }] as const]),
	]
	const [first] = acts
	if (first === undefined) {
		throw refusal("BadInput", "Say what the rule sets: it sets nothing yet.")
	}
	return {
		trigger: {
			kind: "event",
			on: "issue",
			when: { kind: "created" },
			// an issue filed past Triage is somebody's already
			conditions: [{ field: "status", is: "triage" }, ...rule.conditions],
		},
		start: first[0],
		steps: Object.fromEntries(
			acts.map(([id, command, input], index): readonly [string, Step] => {
				const next = acts.at(index + 1)?.[0] ?? null
				// with nobody on triage the assignee stays as it is, and the rest of the rule still sets
				const failed = id === "assign" && assignee?._tag === "OnTriage" ? { failed: next } : {}
				return [id, { kind: "act", command, input, next, ...failed }]
			}),
		),
		bot: rule.bot,
		// it uses no model
		budget: 25,
	}
}

const ids = (of: ReadonlyArray<RulePlace>) =>
	of
		.map((place) => place.automation)
		.toSorted()
		.join(" ")

export const makeTriageRules = (
	sql: Sql,
	records: Pick<Records, "once" | "beat">,
	automations: Automations,
	labels: Pick<Labels, "get">,
	isMember: (person: string) => boolean,
) => {
	/** The rules whose automation stands, in their places. One archived on its own page is none. */
	const standing = (): ReadonlyArray<{ place: RulePlace; automation: Automation }> =>
		rulesKept(sql).flatMap((place) => {
			const automation = automations.get(place.automation)
			return automation === undefined || automation.archived ? [] : [{ place, automation }]
		})
	const onNow = (at: number) => onTriage(rotaKept(sql), isMember, at)
	const shown = (at: number): TriageRulesShown => ({
		rules: standing().map(({ place, automation }) => ({
			automation: automation.id,
			title: automation.title,
			on: automation.on,
			after: place.after,
		})),
		rota: (rotaKept(sql)?.people ?? []).filter(isMember),
		onTriage: onNow(at),
	})
	return {
		shown,
		/** Who is on triage at a moment, or null when nobody takes turns. */
		onTriage: onNow,

		/** Adds a rule after the others: its automation made and turned on, all in one change. */
		add: (rule: NewTriageRule, actor: Actor, key: string): TriageRulesShown =>
			sql.atomically(() => {
				personOnly("TurnOnAutomation", actor)
				records.once(key, () => {
					const before = standing().map(({ place }) => place)
					if (before.length >= RULES_MOST) {
						throw refusal("NotAllowedHere", `Triage holds ${RULES_MOST} rules at most.`)
					}
					automations.create({ id: rule.automation, title: rule.title }, actor, key)
					const saved = automations.saveDraft(
						rule.automation,
						0,
						ruleDefinition(rule, (id) => labels.get(id)?.name),
						actor,
						`${key}:saved`,
					)
					const [problem] = saved.problems
					if (problem !== undefined) {
						throw refusal("NotAllowedHere", problem.why)
					}
					automations.turnOn(rule.automation, 1, saved.digest, {}, actor, `${key}:on`)
					keepRules(sql, [...before, { automation: rule.automation, after: rule.after }])
					records.beat()
					return rule.automation
				})
				return shown(actor.at)
			}),

		/**
		 * Puts the rules in this order, each with what follows it. Refused when they are not the rules
		 * there are: someone added or removed one since the list was read.
		 */
		arrange: (places: ReadonlyArray<RulePlace>, actor: Actor, key: string): TriageRulesShown => {
			records.once(key, () => {
				personOnly("SetBuiltInRule", actor)
				if (ids(places) !== ids(standing().map(({ place }) => place))) {
					throw refusal("Changed")
				}
				keepRules(sql, places)
				records.beat()
				return "triage_rules"
			})
			return shown(actor.at)
		},

		/** Takes a rule away: its automation is turned off and put away, where it can be restored. */
		remove: (automation: string, actor: Actor, key: string): TriageRulesShown =>
			sql.atomically(() => {
				personOnly("SetBuiltInRule", actor)
				records.once(key, () => {
					if (!rulesKept(sql).some((place) => place.automation === automation)) {
						throw refusal("NotFound")
					}
					automations.turnOff(automation, actor, `${key}:off`)
					automations.edit(automation, "archived", false, true, actor, key)
					keepRules(
						sql,
						rulesKept(sql).filter((place) => place.automation !== automation),
					)
					records.beat()
					return automation
				})
				return shown(actor.at)
			}),

		/** Says who takes turns at Triage, a week each from this one; none is nobody. */
		takeTurns: (people: ReadonlyArray<string>, actor: Actor, key: string): TriageRulesShown => {
			records.once(key, () => {
				personOnly("SetBuiltInRule", actor)
				const each = [...new Set(people.map(emailOf))]
				if (!each.every(isMember)) {
					throw refusal("NotAMember")
				}
				keepRota(sql, { people: each, from: actor.at })
				records.beat()
				return "triage_rota"
			})
			return shown(actor.at)
		},
	}
}
export type TriageRules = ReturnType<typeof makeTriageRules>
