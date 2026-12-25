import type { StaleDoes, StaleSet } from "@kira/board/StaleRules"
import {
	STALE_OFFERED,
	STALE_STATUSES,
	StaleAfter,
	staleIn,
	StaleRule,
} from "@kira/board/StaleRules"
import { Status } from "@kira/board/Issues"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { lookingOf, lookingSource } from "./Looking.ts"
import { statusLabel } from "./Issue.ts"
import { readFailed, SetStaleRule, settledAs, StaleRuleCountOf, StaleRulesOf } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { builtInRulesHref } from "./routes.ts"
import { listed } from "./ScheduleWords.ts"
import { failed, header, part } from "./settings/parts.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import type { Item } from "./ui/uicontext/components/domain/Record.ts"
import { Select } from "./ui/uicontext/components/FormControls.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"
import { plural } from "./Plural.ts"
import { stillOpen } from "./StillOpen.ts"

// The built-in rules for issues nobody touches, each with how long it waits, which statuses it is
// for, and how many issues it would change now. Nothing is changed until that number was seen and
// said yes to.

const styles = stylex.create({
	top: { marginBlockStart: space.xl },
	// a settings row, laid out down: its padding and the line above it are the row's
	rule: { flexDirection: "column", alignItems: "stretch", gap: space.sm },
	line: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	name: { flexGrow: 1 },
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
})

const NAMES: Readonly<Record<StaleRule, string>> = {
	close_stale: "Close stale issues",
	archive_finished: "Archive finished issues",
}
const VERBS: Readonly<Record<StaleRule, string>> = {
	close_stale: "Closes",
	archive_finished: "Archives",
}
const MONTHS = [1, 2, 3, 6, 9, 12, 18, 24] as const

const long = (months: number): string => (months === 1 ? "1 month" : `${months} months`)

/** What a rule does, in words: "Closes issues in Backlog and Todo untouched for 6 months". */
const staleWords = (rule: StaleRule, does: StaleDoes): string =>
	does._tag === "Off"
		? "Does nothing"
		: `${VERBS[rule]} issues in ${listed(does.statuses.map((status) => statusLabel[status]))} untouched for ${long(does.months)}`

/** These rules as the automations list shows them, beside the other built-in ones. */
export const staleItems = (set: ReadonlyArray<StaleSet>): ReadonlyArray<Item> =>
	StaleRule.literals.map((rule) => {
		const does = staleIn(set, rule, null)
		const projects = set.filter((each) => each.rule === rule && each.project !== null).length
		return {
			id: `rule:${rule}`,
			title: NAMES[rule],
			note:
				projects === 0
					? staleWords(rule, does)
					: `${staleWords(rule, does)}, and differs in ${plural(projects, "project")}`,
			href: builtInRulesHref(),
			values: {
				starts: "date",
				state: does._tag === "Off" ? "Off" : "On",
				bot: "",
				last: "",
				next: "",
				spent: "",
				draft: "Built in",
			},
		}
	})

/** How many issues a rule would change now, as it is written. */
const StaleCount = Html.component({
	name: "StaleCount",
	props: Schema.Struct({
		rule: StaleRule,
		project: Schema.NullOr(Schema.String),
		does: StaleAfter,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { count: { query: StaleRuleCountOf, args: ({ props }) => props } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { count } = h.queries
		const many = Option.getOrUndefined(stillOpen(count))
		const verb = h.props.rule === "close_stale" ? "close" : "archive"
		return h.span
			.attrs({ role: "status", ...sx(part.hint, part.hintWrap) })
			.children(
				many !== undefined
					? many === 0
						? `Nothing to ${verb} now.`
						: `${plural(many, "issue")} to ${verb} now.`
					: AsyncResult.isFailure(count)
						? `How many it would ${verb} couldn't be read.`
						: "Counting…",
			)
	},
})

const sameAs = (one: StaleAfter, other: StaleDoes): boolean =>
	other._tag === "After" &&
	one.months === other.months &&
	one.statuses.length === other.statuses.length &&
	one.statuses.every((status) => other.statuses.includes(status))

const Draft = Schema.Struct({ rule: StaleRule, does: StaleAfter })

const StaleMessage = UiSchema.TaggedEnum({
	PickedMonths: { rule: StaleRule, does: StaleAfter, months: Schema.Int },
	ToggledStatus: { rule: StaleRule, does: StaleAfter, status: Status },
	/** asked to be turned on, or changed while on: said yes to first, with how many it is for */
	Asked: { rule: StaleRule, does: StaleAfter },
	Confirmed: {},
	Canceled: {},
	TurnedOff: { rule: StaleRule },
	/** a project's own answer taken back: it does as everywhere */
	TookBack: { rule: StaleRule },
	Saved: { rule: StaleRule, reason: Schema.NullOr(Schema.String) },
})

export const StaleRuleRows = Html.component({
	name: "StaleRuleRows",
	props: Schema.Struct({ project: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({
		/** what each rule is being changed to, not saved yet */
		drafts: Schema.Array(Draft),
		confirming: Schema.NullOr(Draft),
		error: Schema.NullOr(Schema.String),
	}),
	message: StaleMessage,
	reads: { looking: lookingSource },
	queries: { rules: { query: StaleRulesOf, args: () => ({}) } },
}).make({
	init: () => ({ drafts: [], confirming: null, error: null }),
	update: ($, message) => {
		const without = (rule: StaleRule) => $.model.drafts.filter((each) => each.rule !== rule)
		const draft = (rule: StaleRule, does: StaleAfter) =>
			$.evolve({ drafts: [...without(rule), { rule, does }], error: null })
		const set = (rule: StaleRule, does: StaleDoes | null) =>
			$.evolve({ confirming: null, error: null }).run(
				SetStaleRule.make({ rule, project: $.props.project, does }).pipe(
					settledAs((reason) => StaleMessage.Saved({ rule, reason })),
				),
			)
		return StaleMessage.match(message, {
			PickedMonths: ({ rule, does, months }) => draft(rule, { ...does, months }),
			ToggledStatus: ({ rule, does, status }) => {
				const has = does.statuses.includes(status)
				// for one status at least: the last one stays
				return has && does.statuses.length === 1
					? $.model
					: draft(rule, {
							...does,
							statuses: STALE_STATUSES[rule].filter((each) =>
								each === status ? !has : does.statuses.includes(each),
							),
						})
			},
			Asked: ({ rule, does }) => $.evolve({ confirming: { rule, does }, error: null }),
			Confirmed: () =>
				$.model.confirming === null
					? $.model
					: set($.model.confirming.rule, $.model.confirming.does),
			Canceled: () => $.evolve({ confirming: null }),
			TurnedOff: ({ rule }) => set(rule, { _tag: "Off" }),
			TookBack: ({ rule }) => set(rule, null),
			// what was written stays when it couldn't be saved
			Saved: ({ rule, reason }) =>
				$.evolve({ error: reason, drafts: reason === null ? without(rule) : $.model.drafts }),
		})
	},
	view: (h, model) => {
		const { project } = h.props
		const looking = lookingOf(h)
		const set = Option.getOrElse(
			stillOpen(h.queries.rules),
			(): ReadonlyArray<StaleSet> | null => null,
		)
		const ruleRow = (rule: StaleRule, rules: ReadonlyArray<StaleSet>) => {
			const saved = staleIn(rules, rule, project)
			const on = saved._tag === "After"
			const does =
				model.drafts.find((each) => each.rule === rule)?.does ??
				(saved._tag === "After" ? saved : STALE_OFFERED[rule])
			const changed = on && !sameAs(does, saved)
			const own =
				project !== null && rules.some((each) => each.rule === rule && each.project === project)
			const name = NAMES[rule]
			return h.div
				.key(rule)
				.attrs({ role: "group", "aria-label": name, ...sx(part.row, styles.rule) })
				.children(
					h.div.attrs(sx(styles.line)).children(
						h.span.attrs(sx(part.label, styles.name)).children(name),
						own &&
							!looking &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": `${name}: do as everywhere` })
								.on("click", StaleMessage.TookBack({ rule }))
								.children("As everywhere"),
						changed &&
							Button(h, { size: "sm", tone: "primary" })
								.attrs({ "aria-label": `${name}: save` })
								.on("click", StaleMessage.Asked({ rule, does }))
								.children("Save"),
						Switch(h, {
							key: `stale-${rule}`,
							checked: on,
							ariaLabel: name,
							readOnly: looking,
							onToggle: (to) =>
								to ? StaleMessage.Asked({ rule, does }) : StaleMessage.TurnedOff({ rule }),
						}),
					),
					h.div.attrs(sx(styles.line)).children(
						h.span.attrs(sx(part.hint)).children("Untouched for"),
						Select(h, { size: "sm", style: styles.fit })
							.attrs({
								"aria-label": `${name}: untouched for`,
								disabled: looking ? "" : undefined,
							})
							.on("change", ({ value }) =>
								StaleMessage.PickedMonths({
									rule,
									does,
									months:
										[...MONTHS, does.months].find((each) => String(each) === value) ?? does.months,
								}),
							)
							.children(
								[...new Set([...MONTHS, does.months])]
									.toSorted((a, b) => a - b)
									.map((each) =>
										h.option
											.key(String(each))
											.attrs({
												value: String(each),
												selected: each === does.months ? "" : undefined,
											})
											.children(long(each)),
									),
							),
						h.span.attrs(sx(part.hint)).children("in"),
						STALE_STATUSES[rule].map((status) => {
							const picked = does.statuses.includes(status)
							return Button(h, { size: "sm", ...(picked ? {} : { emphasis: "ghost" as const }) })
								.key(status)
								.attrs({
									"aria-pressed": picked ? "true" : "false",
									disabled: looking ? "" : undefined,
								})
								.on("click", StaleMessage.ToggledStatus({ rule, does, status }))
								.children(statusLabel[status])
						}),
					),
					StaleCount(h, { key: `count:${rule}`, props: { rule, project, does } }),
					project !== null &&
						h.span
							.attrs(sx(part.hint))
							.children(
								own
									? `${staleWords(rule, saved)}, in this project only`
									: `${staleWords(rule, saved)}, as everywhere`,
							),
				)
		}
		const asking = model.confirming
		return h.section.attrs(sx(styles.top)).children(
			...header(
				h,
				"Issues nobody touches",
				"Untouched means no change and no message. A closed issue is moved to Canceled with a message that says why, and each one can be undone. One with a sub-issue still open, or due on a day still ahead, is not closed. Looked at once a day, at most 50 at a time.",
			),
			readFailed(h.queries.rules)
				? NotLoaded(h, {
						key: "not-loaded",
						props: { what: "the rules for issues nobody touches" },
					})
				: set !== null &&
						h.div
							.attrs(sx(part.card))
							.children(StaleRule.literals.map((rule) => ruleRow(rule, set))),
			failed(h, model.error),
			ConfirmDialog(h, {
				key: "stale-on",
				open: asking !== null,
				title: asking === null ? "Turn it on?" : `${NAMES[asking.rule]}?`,
				description:
					asking === null
						? ""
						: `${staleWords(asking.rule, asking.does)}${project === null ? "" : ", in this project"}. It starts right away.`,
				confirmLabel:
					asking !== null && set !== null && staleIn(set, asking.rule, project)._tag === "After"
						? "Save"
						: "Turn on",
				confirmTone: "accent",
				onCancel: StaleMessage.Canceled(),
				onConfirm: StaleMessage.Confirmed(),
				...(asking === null
					? {}
					: {
							body: [
								StaleCount(h, {
									key: "count:asking",
									props: { rule: asking.rule, project, does: asking.does },
								}),
							],
						}),
			}),
		)
	},
})
