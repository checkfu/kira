import { lookingOf, lookingSource } from "./Looking.ts"
import * as stylex from "@stylexjs/stylex"
import { PRIORITY_WORDS, STATUS_WORDS } from "@kira/board/FieldWords"
import { ON_TRIAGE } from "@kira/board/TriageOrder"
import type { RulePlace } from "@kira/board/TriageOrder"
import type { TriageRule } from "@kira/board/TriageRules"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { labelsOf } from "./ActionsPalette.ts"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { ConditionsPart } from "./AutomationConditions.ts"
import { FormEdit } from "./AutomationForm.ts"
import { namesFrom } from "./AutomationNames.ts"
import {
	actorsOf,
	ALL_LABELS,
	BotNames,
	Bots,
	failureText,
	HostedBots,
	CyclesOf,
	LabelsOf,
	People,
	peopleOf,
	Projects,
	projectsOf,
} from "./Kira.ts"
import type { RefreshAll } from "./Kira.ts"
import {
	AddTriageRule,
	ArrangeTriageRules,
	RemoveTriageRule,
	TakeTriageTurns,
	TriageRulesOf,
} from "./kira/Triage.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { automationHref, botsYoursHref } from "./routes.ts"
import { firstRunsAs, runsAsChoices } from "./RunsAs.ts"
import { askedWith, newRule, PICKS, pickedWith, RuleForm, ruleOf } from "./TriageRuleForm.ts"
import type { Pick } from "./TriageRuleForm.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { FormField, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "./StillOpen.ts"

// "Rules" on Triage: what a new issue is given on arrival, rule by rule in the order they are
// tried, and who is on triage this week. Each rule is an automation, opened by its name.

/** What a rule is never asked of: a new issue in Triage is in Triage, and is not archived. */
const NEVER_VARIES: ReadonlyArray<string> = ["status", "archived"]

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.lg },
	part: { display: "flex", flexDirection: "column", gap: space.sm },
	heading: { margin: 0, fontSize: font.sm, fontWeight: 500, color: color.muted },
	list: {
		margin: 0,
		padding: 0,
		listStyle: "none",
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
	},
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	name: {
		flexGrow: 1,
		flexBasis: "14rem",
		minInlineSize: 0,
		fontSize: font.base,
		color: color.fg,
		overflowWrap: "anywhere",
	},
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
	sets: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 10rem), 1fr))",
		gap: space.sm,
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	up: { transform: "rotate(180deg)" },
})

/** What the dialog shows: shut, the rules, or one being written. */
const Shown = Schema.Union([
	Schema.TaggedStruct("Shut", {}),
	Schema.TaggedStruct("Rules", {}),
	Schema.TaggedStruct("Adding", { form: RuleForm }),
])
const SHUT: typeof Shown.Type = { _tag: "Shut" }
const RULES: typeof Shown.Type = { _tag: "Rules" }

const Message = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	ClickedAdd: {},
	ClickedBack: {},
	Edited: { edit: FormEdit },
	Picked: { pick: Schema.Literals(PICKS), value: Schema.String },
	Submitted: {},
	Moved: { automation: Schema.String, by: Schema.Literals([-1, 1]) },
	SetAfter: { automation: Schema.String, value: Schema.String },
	ClickedRemove: { automation: Schema.String },
	ToggledTurn: { person: Schema.String, on: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})
type Message = typeof Message.Type

const placesOf = (rules: ReadonlyArray<TriageRule>): ReadonlyArray<RulePlace> =>
	rules.map(({ automation, after }) => ({ automation, after }))

/** The rules with one moved a place up or down. */
const moved = (
	places: ReadonlyArray<RulePlace>,
	automation: string,
	by: -1 | 1,
): ReadonlyArray<RulePlace> => {
	const at = places.findIndex((place) => place.automation === automation)
	const place = places[at]
	if (place === undefined) {
		return places
	}
	const rest = places.filter((each) => each !== place)
	return [...rest.slice(0, at + by), place, ...rest.slice(at + by)]
}

const PICK_LABELS = {
	assignee: "Assignee",
	label: "Label",
	priority: "Priority",
	project: "Project",
	status: "Status",
} as const satisfies Readonly<Record<Pick, string>>

export const TriageRules = Html.component({
	name: "TriageRules",
	reads: { looking: lookingSource },
	props: Schema.Struct({}),
	model: Schema.Struct({ shown: Shown, asked: Asked }),
	message: Message,
	queries: {
		rules: {
			query: TriageRulesOf,
			args: ({ model }) => (model.shown._tag === "Shut" ? undefined : {}),
		},
		people: { query: People, args: ({ model }) => (model.shown._tag === "Shut" ? undefined : {}) },
		named: { query: BotNames, args: ({ model }) => (model.shown._tag === "Shut" ? undefined : {}) },
		bots: { query: Bots, args: ({ model }) => (model.shown._tag === "Shut" ? undefined : {}) },
		hosted: {
			query: HostedBots,
			args: ({ model }) => (model.shown._tag === "Shut" ? undefined : {}),
		},
		projects: {
			query: Projects,
			args: ({ model }) => (model.shown._tag === "Shut" ? undefined : {}),
		},
		labels: {
			query: LabelsOf,
			args: ({ model }) => (model.shown._tag === "Shut" ? undefined : ALL_LABELS),
		},
		cycles: {
			query: CyclesOf,
			args: ({ model }) => (model.shown._tag === "Shut" ? undefined : {}),
		},
	},
	restore: false,
}).make({
	init: () => ({ shown: SHUT, asked: IDLE }),
	update: ($, message) => {
		const read = Option.getOrUndefined(stillOpen($.queries.rules))
		const places = placesOf(read?.rules ?? [])
		const settled = {
			onSuccess: () => Message.Settled({ reason: null }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				Message.Settled({ reason: failureText(failure) }),
		}
		/** One ask at a time: the next waits for the rules as this one leaves them. */
		const arrange = (rules: ReadonlyArray<RulePlace>) =>
			isBusy($.model.asked)
				? $.model
				: $.evolve({ asked: BUSY }).run(
						ArrangeTriageRules.make({ rules }).pipe(
							Command.match(settled),
							Command.afterRefetch("5 seconds"),
						),
					)
		/** What was refused is answered by the next change: it is not said over a form that has it now. */
		const answered = isBusy($.model.asked) ? $.model.asked : IDLE
		return Message.match(message, {
			ChangedOpen: ({ open }) => $.evolve({ shown: open ? RULES : SHUT, asked: IDLE }),
			ClickedAdd: () => $.evolve({ shown: { _tag: "Adding", form: newRule() }, asked: IDLE }),
			ClickedBack: () => $.evolve({ shown: RULES, asked: IDLE }),
			Edited: ({ edit }) =>
				$.evolve({
					asked: answered,
					shown: (shown) =>
						shown._tag === "Adding" ? { ...shown, form: askedWith(shown.form, edit) } : shown,
				}),
			Picked: ({ pick, value }) =>
				$.evolve({
					asked: answered,
					shown: (shown) =>
						shown._tag === "Adding"
							? { ...shown, form: pickedWith(shown.form, pick, value) }
							: shown,
				}),
			Submitted: () => {
				const { shown } = $.model
				if (shown._tag !== "Adding" || isBusy($.model.asked)) {
					return $.model
				}
				const bot = firstRunsAs(
					runsAsChoices(
						Option.getOrElse(stillOpen($.queries.bots), () => []),
						Option.getOrElse(stillOpen($.queries.hosted), () => []),
					),
				)
				const said = ruleOf(
					shown.form,
					bot,
					namesFrom({
						people: peopleOf($.queries.people),
						actors: actorsOf($.queries.people, $.queries.bots, $.queries.named),
						projects: projectsOf($.queries.projects),
						labels: labelsOf($.queries.labels),
						cycles: Option.getOrElse(stillOpen($.queries.cycles), () => []),
						channels: [],
						tables: [],
					}),
				)
				if (bot === "") {
					return $.model
				}
				return "missing" in said
					? $.evolve({ asked: ended(said.missing) })
					: $.evolve({ asked: BUSY }).run(
							AddTriageRule.make({ rule: said.rule }).pipe(
								Command.match(settled),
								Command.afterRefetch("5 seconds"),
							),
						)
			},
			Moved: ({ automation, by }) => arrange(moved(places, automation, by)),
			SetAfter: ({ automation, value }) =>
				arrange(
					places.map((place) =>
						place.automation === automation
							? { ...place, after: value === "continue" ? "continue" : "stop" }
							: place,
					),
				),
			ClickedRemove: ({ automation }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							RemoveTriageRule.make({ automation }).pipe(
								Command.match(settled),
								Command.afterRefetch("5 seconds"),
							),
						),
			ToggledTurn: ({ person, on }) => {
				const rota = read?.rota ?? []
				return isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							TakeTriageTurns.make({
								people: on ? [...rota, person] : rota.filter((each) => each !== person),
							}).pipe(Command.match(settled), Command.afterRefetch("5 seconds")),
						)
			},
			// what was asked is done: a rule written is in the list now
			Settled: ({ reason }) =>
				reason === null
					? $.evolve({
							shown: (shown) => (shown._tag === "Adding" ? RULES : shown),
							asked: IDLE,
						})
					: $.evolve({ asked: ended(reason) }),
		})
	},
	view: (h, model) => {
		const { shown } = model
		const read = Option.getOrUndefined(stillOpen(h.queries.rules))
		const failed = failureOf(model.asked)
		// a viewer reads the rules: nothing here takes a change from them
		const looking = lookingOf(h)
		const busy = looking || isBusy(model.asked)
		const people = peopleOf(h.queries.people)
		const names = namesFrom({
			people,
			actors: actorsOf(h.queries.people, h.queries.bots, h.queries.named),
			projects: projectsOf(h.queries.projects),
			labels: labelsOf(h.queries.labels),
			cycles: Option.getOrElse(stillOpen(h.queries.cycles), () => []),
			channels: [],
			tables: [],
		})
		const members = (names.person ?? []).filter((each) => each.stands)
		// only those who have signed in can take a week on triage: an invited person is not yet there
		const joined = new Set(people.flatMap((each) => (each.state === "active" ? [each.email] : [])))
		const turns = members.filter((each) => joined.has(each.id))
		const standing = (of: "label" | "project") =>
			(names[of] ?? []).flatMap((each) => (each.stands ? [[each.id, each.name] as const] : []))
		const choices: Readonly<Record<Pick, ReadonlyArray<readonly [string, string]>>> = {
			assignee: [
				[ON_TRIAGE, "Whoever is on triage"],
				...members.map((each) => [each.id, each.name] as const),
			],
			label: standing("label"),
			priority: Object.entries(PRIORITY_WORDS),
			project: standing("project"),
			status: (["backlog", "todo", "in_progress", "in_review", "done", "canceled"] as const).map(
				(status) => [status, STATUS_WORDS[status]] as const,
			),
		}

		const row = (rule: TriageRule, at: number, all: ReadonlyArray<TriageRule>) => {
			const tool = (
				label: string,
				icon: "chevronDown" | "trash",
				press: Message,
				up = false,
			): View.Content<Message> =>
				Button(h, { size: "sm", emphasis: "ghost", iconOnly: true, style: up && styles.up })
					.attrs({ "aria-label": `${label}: ${rule.title}`, title: label })
					.disabled(busy)
					.on("click", press)
					.children(FrameIcon(h, icon))
			return h.li
				.key(rule.automation)
				.attrs(sx(styles.row))
				.children(
					h.a
						.attrs({ href: automationHref(rule.automation), ...sx(styles.name) })
						.children(`${rule.title}${rule.on ? "" : " (off)"}`),
					Select(h, { size: "sm", style: styles.fit })
						.attrs({ "aria-label": `After ${rule.title}` })
						.disabled(busy)
						.on("change", ({ value }) => Message.SetAfter({ automation: rule.automation, value }))
						.children(
							(
								[
									["stop", "Then stop"],
									["continue", "Then try the next"],
								] as const
							).map(([value, words]) =>
								h.option
									.key(value)
									.attrs({ value, selected: value === rule.after ? "" : undefined })
									.children(words),
							),
						),
					!looking &&
						at > 0 &&
						tool(
							"Move up",
							"chevronDown",
							Message.Moved({ automation: rule.automation, by: -1 }),
							true,
						),
					!looking &&
						at < all.length - 1 &&
						tool("Move down", "chevronDown", Message.Moved({ automation: rule.automation, by: 1 })),
					!looking &&
						tool("Remove", "trash", Message.ClickedRemove({ automation: rule.automation })),
				)
		}

		const rules = (): View.Children<Message, RefreshAll> => {
			if (read === undefined) {
				return AsyncResult.isFailure(h.queries.rules)
					? [NotLoaded(h, { key: "not-loaded", props: { what: "Triage's rules" } })]
					: [h.p.attrs(sx(styles.note)).children("Loading…")]
			}
			return [
				h.section
					.key("rules")
					.attrs({ "aria-label": "Rules", ...sx(styles.part) })
					.children(
						h.p
							.attrs(sx(styles.note))
							.children(
								"When a new issue enters Triage, kira checks the rules from top to bottom. If no rule moves it out of Triage, it stays here for review.",
							),
						read.rules.length > 0 && h.ul.attrs(sx(styles.list)).children(read.rules.map(row)),
						!looking &&
							h.div.children(
								Button(h, { size: "sm" }).on("click", Message.ClickedAdd()).children("Add a rule"),
							),
					),
				h.section
					.key("turns")
					.attrs({ "aria-label": "On triage", ...sx(styles.part) })
					.children(
						h.h3
							.attrs(sx(styles.heading))
							.children(
								read.onTriage === null
									? "On triage this week: nobody"
									: `On triage this week: ${members.find((each) => each.id === read.onTriage)?.name ?? read.onTriage}`,
							),
						h.p
							.attrs(sx(styles.note))
							.children("Those who take turns have a week each, Monday to Sunday."),
						turns.map((each) =>
							Checkbox(h, {
								key: `turn:${each.id}`,
								checked: read.rota.includes(each.id),
								disabled: busy,
								label: each.name,
								onToggle: (on) => Message.ToggledTurn({ person: each.id, on }),
							}),
						),
					),
			]
		}

		const adding = (form: RuleForm): View.Children<Message, never> => {
			const bots = Option.getOrUndefined(stillOpen(h.queries.bots))
			const hosted = Option.getOrUndefined(stillOpen(h.queries.hosted))
			if (
				bots !== undefined &&
				hosted !== undefined &&
				firstRunsAs(runsAsChoices(bots, hosted)) === ""
			) {
				return [
					h.p
						.attrs(sx(styles.note))
						.children("A rule is carried out by one of your bots. You have none yet."),
					ButtonLink(h, botsYoursHref(), { size: "sm" })
						.on("click", Message.ChangedOpen({ open: false }))
						.children("Add a bot"),
				]
			}
			const { trigger } = form.asks
			return [
				h.section
					.key("asks")
					.attrs({ "aria-label": "If", ...sx(styles.part) })
					.children(
						h.h3
							.attrs(sx(styles.heading))
							.children(trigger.conditions.length === 0 ? "For every new issue" : "If"),
						trigger.conditions.length > 0 &&
							// a rule asks what a new issue is, not who changed it
							ConditionsPart(
								h,
								{ on: trigger.on, conditions: trigger.conditions },
								trigger.conditions,
								{},
								names,
								(edit) => Message.Edited({ edit }),
								[],
								NEVER_VARIES,
							),
						h.div.children(
							Button(h, { size: "sm", emphasis: "ghost", type: "button" })
								.on("click", Message.Edited({ edit: { _tag: "AddCondition" } }))
								.children(trigger.conditions.length === 0 ? "Only if…" : "And only if…"),
						),
					),
				h.section
					.key("sets")
					.attrs({ "aria-label": "Set", ...sx(styles.part) })
					.children(
						h.h3.attrs(sx(styles.heading)).children("Set"),
						h.div.attrs(sx(styles.sets)).children(
							PICKS.map((pick) =>
								FormField(h, { id: `triage-${pick}`, label: PICK_LABELS[pick] }, (attrs) =>
									Select(h)
										.attrs(attrs)
										.disabled(busy)
										.on("change", ({ value }) => Message.Picked({ pick, value }))
										.children(
											[
												["", pick === "status" ? "Leave it in Triage" : "Leave as it is"] as const,
												...choices[pick],
											].map(([value, words]) =>
												h.option
													.key(value)
													.attrs({
														value,
														selected: value === form.picks[pick] ? "" : undefined,
													})
													.children(words),
											),
										),
								),
							),
						),
					),
			]
		}

		return Dialog(h, {
			key: "triage-rules",
			open: shown._tag !== "Shut",
			onOpenChange: (open) => Message.ChangedOpen({ open }),
			title: shown._tag === "Adding" ? "New rule" : "Triage rules",
			size: "lg",
			trigger: (dialog) =>
				dialog.trigger(Button(h, { size: "sm", emphasis: "ghost" })).children("Rules"),
			...(shown._tag === "Adding"
				? {
						onSubmit: Message.Submitted(),
						footer: [
							Button(h, { type: "button", emphasis: "ghost" })
								.on("click", Message.ClickedBack())
								.children("Back"),
							Button(h, { type: "submit", tone: "primary" })
								.disabled(busy)
								.children(busy ? "Adding…" : "Add rule"),
						],
					}
				: {}),
			children: DialogBody(
				h,
				h.div
					.attrs(sx(styles.body))
					.children(
						shown._tag === "Adding" ? adding(shown.form) : rules(),
						failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
					),
			),
		})
	},
})
