import type { BuiltInRule, RuleDoes, RulesShown } from "@kira/board/BuiltInRules"
import {
	BuiltInRule as Rule,
	RULE_TARGETS,
	RULE_USUAL,
	ruleIn,
	RuleStatus,
} from "@kira/board/BuiltInRules"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { lookingOf, lookingSource } from "./Looking.ts"
import { keptDrawn } from "./Drawn.ts"
import { statusLabel } from "./Issue.ts"
import { SlaRules } from "./SlaRules.ts"
import { StaleRuleRows } from "./StaleRuleRows.ts"
import {
	BuiltInRulesOf,
	GetMe,
	prefixShown,
	Projects,
	readFailed,
	SetBuiltInRule,
	settledAs,
} from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { AppRoute, automationsHref, builtInRulesHref } from "./routes.ts"
import { failed, header, part, row } from "./settings/parts.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import type { Item } from "./ui/uicontext/components/domain/Record.ts"
import { Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"
import { plural } from "./Plural.ts"
import { stillOpen } from "./StillOpen.ts"

// The rules kira comes with, each a switch and what it does: what a pull request does to the issues
// it says it fixes, what becomes of issues nobody touches (StaleRuleRows.ts), and how long one may
// take to reach a status (SlaRules.ts). Set for
// everywhere, or for one project in its place.

const styles = stylex.create({
	body: {
		boxSizing: "border-box",
		inlineSize: "100%",
		maxInlineSize: 720,
		marginInline: "auto",
		padding: space.lg,
		overflow: "auto",
	},
	scope: { marginBlockEnd: space.lg, display: "flex", alignItems: "center", gap: space.sm },
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
	acts: { display: "flex", alignItems: "center", gap: space.sm, flexShrink: 0 },
})

/** Each rule by the moment it waits for, as its row and its line in the list say it. */
const RULE_WORDS: Readonly<Record<BuiltInRule, string>> = {
	pr_opened: "A pull request opens",
	pr_ready: "A pull request is ready for review",
	pr_merged: "A pull request merges",
	pr_closed: "A pull request closes without merging",
}

/** What a rule does, in words: "Moves the issues it fixes to In Review". */
const doesWords = (does: RuleDoes): string =>
	does._tag === "Off" ? "Does nothing" : `Moves the issues it fixes to ${statusLabel[does.to]}`

/** The built-in rules as the automations list shows them, after the ones people made. */
export const builtInItems = (shown: RulesShown): ReadonlyArray<Item> =>
	Rule.literals.map((rule) => {
		const does = ruleIn(shown.set, rule, null)
		const projects = shown.set.filter((each) => each.rule === rule && each.project !== null).length
		return {
			id: `rule:${rule}`,
			title: RULE_WORDS[rule],
			note:
				projects === 0
					? doesWords(does)
					: `${doesWords(does)}, and differs in ${plural(projects, "project")}`,
			href: builtInRulesHref(),
			values: {
				starts: "event",
				state: does._tag === "Off" ? "Off" : "On",
				bot: "",
				last: "",
				next: "",
				spent: "",
				draft: "Built in",
			},
		}
	})

/** Turned on: what it usually does, or the status most likely wanted. */
const turnedOn = (rule: BuiltInRule): RuleDoes => {
	const usual = RULE_USUAL[rule]
	const [first = "in_review"] = RULE_TARGETS[rule]
	return usual._tag === "Move" ? usual : { _tag: "Move", to: first }
}

const RulesMessage = UiSchema.TaggedEnum({
	PickedScope: { project: Schema.NullOr(Schema.String) },
	Toggled: { rule: Rule, on: Schema.Boolean },
	PickedStatus: { rule: Rule, to: RuleStatus },
	/** a project's own answer taken back: it does as everywhere */
	TookBack: { rule: Rule },
	Saved: { reason: Schema.NullOr(Schema.String) },
})

export const BuiltInRulesPage = Html.component({
	name: "BuiltInRulesPage",
	model: Schema.Struct({
		/** the project whose answers are shown; null for everywhere */
		project: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: RulesMessage,
	reads: { looking: lookingSource },
	queries: {
		rules: { query: BuiltInRulesOf, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ project: null, error: null }),
	update: ($, message) => {
		const set = (rule: BuiltInRule, does: RuleDoes | null) =>
			$.evolve({ error: null }).run(
				SetBuiltInRule.make({ rule, project: $.model.project, does }).pipe(
					settledAs((reason) => RulesMessage.Saved({ reason })),
				),
			)
		return RulesMessage.match(message, {
			PickedScope: ({ project }) => $.evolve({ project, error: null }),
			Toggled: ({ rule, on }) => set(rule, on ? turnedOn(rule) : { _tag: "Off" }),
			PickedStatus: ({ rule, to }) => set(rule, { _tag: "Move", to }),
			TookBack: ({ rule }) => set(rule, null),
			Saved: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	head: () => [Head.title("Built-in automations")],
	view: keptDrawn((h, model) => {
		const unread = readFailed(h.queries.rules)
		const shown = Option.getOrElse(stillOpen(h.queries.rules), (): RulesShown | null => null)
		const projects = Option.getOrElse(stillOpen(h.queries.projects), () => []).filter(
			(project) => !project.archived,
		)
		const { project } = model
		const looking = lookingOf(h)
		const ruleRow = (rule: BuiltInRule, rules: RulesShown) => {
			const does = ruleIn(rules.set, rule, project)
			const own =
				project !== null && rules.set.some((each) => each.rule === rule && each.project === project)
			const hint =
				project === null
					? doesWords(does)
					: own
						? `${doesWords(does)}, in this project only`
						: `${doesWords(does)}, as everywhere`
			return row(
				h,
				RULE_WORDS[rule],
				h.span.attrs(sx(part.hint, part.hintWrap)).children(hint),
				h.div.attrs(sx(styles.acts)).children(
					own &&
						!looking &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-label": `${RULE_WORDS[rule]}: do as everywhere` })
							.on("click", RulesMessage.TookBack({ rule }))
							.children("As everywhere"),
					does._tag === "Move" &&
						Select(h, { size: "sm", style: styles.fit })
							.attrs({
								"aria-label": `${RULE_WORDS[rule]}: move to`,
								disabled: looking ? "" : undefined,
							})
							.on("change", ({ value }) =>
								RulesMessage.PickedStatus({
									rule,
									to: RULE_TARGETS[rule].find((status) => status === value) ?? does.to,
								}),
							)
							.children(
								RULE_TARGETS[rule].map((status) =>
									h.option
										.key(status)
										.attrs({ value: status, selected: status === does.to ? "" : undefined })
										.children(statusLabel[status]),
								),
							),
					Switch(h, {
						key: `rule-${rule}`,
						checked: does._tag === "Move",
						ariaLabel: RULE_WORDS[rule],
						readOnly: looking,
						onToggle: (on) => RulesMessage.Toggled({ rule, on }),
					}),
				),
			)
		}
		return Page(
			h,
			{ trail: [{ label: "Automations", href: automationsHref() }, { label: "Built in" }] },
			h.div.attrs(sx(styles.body)).children(
				h.label.attrs(sx(styles.scope)).children(
					"For",
					Select(h, { size: "sm", style: styles.fit })
						.attrs({ "aria-label": "Where these rules are for" })
						.on("change", ({ value }) =>
							RulesMessage.PickedScope({ project: value === "" ? null : value }),
						)
						.children(
							h.option
								.key("")
								.attrs({ value: "", selected: project === null ? "" : undefined })
								.children("Every project"),
							projects.map((each) =>
								h.option
									.key(each.id)
									.attrs({ value: each.id, selected: each.id === project ? "" : undefined })
									.children(
										shown?.set.some((one) => one.project === each.id) === true
											? `${each.title} (differs)`
											: each.title,
									),
							),
						),
				),
				...header(
					h,
					"Pull requests",
					`What a pull request does to the issues its description says it fixes, such as “Fixes ${prefixShown(h.queries.me)}-12”. The issue has to be in a project set to the pull request's repository. An issue only moves forward, or back when its pull request closes; one a person moved since is left alone.`,
				),
				unread
					? NotLoaded(h, { key: "not-loaded", props: { what: "the built-in rules" } })
					: shown !== null && [
							!shown.heard &&
								InlineNotice(h, {
									tone: "info",
									text: "No pull request has reached this workspace yet. These start with the first one, once GitHub is connected.",
									...(!looking && {
										action: h.a
											.attrs({
												href: AppRoute.SettingsSection.href({ params: { section: "github" } }),
												...sx(part.inlineLink),
											})
											.children("Connect GitHub"),
									}),
								}),
							h.div
								.attrs(sx(part.card))
								.children(Rule.literals.map((rule) => ruleRow(rule, shown))),
						],
				failed(h, model.error),
				StaleRuleRows(h, { key: `stale:${project ?? ""}`, props: { project } }),
				SlaRules(h, { key: "slas", props: {} }),
			),
		)
	}),
})
