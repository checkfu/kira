import * as stylex from "@stylexjs/stylex"
import { Automation } from "@kira/board/Automations"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { Bots, failureText, HostedBots, RepeatIssue } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { onRepeatAsked, RepeatedIssue } from "./RepeatAsked.ts"
import {
	DUE_CHOICES,
	everyWeek,
	LAST_DAY,
	RepeatForm,
	repeatOf,
	repeatsWords,
	UNITS,
	WEEKDAYS,
} from "./RepeatForm.ts"
import type { Every } from "./RepeatForm.ts"
import { botsYoursHref } from "./routes.ts"
import { firstRunsAs, runsAsChoices } from "./RunsAs.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { readerTimeZone } from "./ui/uicontext/components/domain/Time.ts"
import { FormField, Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// "Repeat…" on an issue: how often it is filed again, and how each is due. It makes an ordinary
// automation, on from the start, which its page links to.

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.md },
	row: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 7rem), 1fr))",
		gap: space.sm,
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	error: { margin: 0, fontSize: font.sm, color: color.danger },
})

const FIELDS = ["when", "count", "unit", "time", "weekday", "day", "due", "bot"] as const
const Field = Schema.Literals(FIELDS)
type Field = typeof Field.Type

const Message = UiSchema.TaggedEnum({
	Opened: { issue: RepeatedIssue },
	Closed: {},
	Changed: { field: Field, value: Schema.String },
	ToggledSkip: { on: Schema.Boolean },
	Submitted: {},
	Repeats: { automation: Automation },
	Refused: { reason: Schema.String },
})
type Message = typeof Message.Type

const changedEvery = (every: Every, field: Field, value: string): Every => {
	switch (field) {
		case "count":
		case "time":
			return { ...every, [field]: value }
		case "unit":
			return { ...every, unit: UNITS.find(([unit]) => unit === value)?.[0] ?? every.unit }
		case "weekday":
		case "day":
			return { ...every, [field]: Number(value) }
		default:
			return every
	}
}

/** The form with one field changed, as its control gives the value. */
const changed = (form: RepeatForm, field: Field, value: string): RepeatForm => {
	switch (field) {
		case "when":
			return {
				...form,
				when: value === "done" ? { _tag: "WhenDone" } : everyWeek(new Date()),
			}
		case "due":
			return { ...form, dueIn: value === "" ? null : Number(value) }
		case "bot":
			return { ...form, bot: value }
		default:
			return form.when._tag === "Every"
				? { ...form, when: changedEvery(form.when, field, value) }
				: form
	}
}

export const RepeatDialog = Html.component({
	name: "RepeatDialog",
	model: Schema.Struct({
		/** the issue being set to repeat; null while the dialog is closed */
		open: Schema.NullOr(Schema.Struct({ issue: RepeatedIssue, form: RepeatForm })),
		asked: Asked,
	}),
	message: Message,
	queries: {
		bots: { query: Bots, args: ({ model }) => (model.open === null ? undefined : {}) },
		hosted: { query: HostedBots, args: ({ model }) => (model.open === null ? undefined : {}) },
	},
	restore: false,
}).make({
	init: () => ({ open: null, asked: IDLE }),
	subscriptions: () => [onRepeatAsked((issue) => Message.Opened({ issue }))],
	update: ($, message) =>
		Message.match(message, {
			Opened: ({ issue }) =>
				$.evolve({
					open: { issue, form: { when: everyWeek(new Date()), dueIn: null, bot: null } },
					asked: IDLE,
				}),
			Closed: () => $.evolve({ open: null, asked: IDLE }),
			Changed: ({ field, value }) =>
				$.evolve({
					open: (open) =>
						open === null ? null : { ...open, form: changed(open.form, field, value) },
					asked: IDLE,
				}),
			ToggledSkip: ({ on }) =>
				$.evolve({
					open: (open) =>
						open?.form.when._tag === "Every"
							? {
									...open,
									form: { ...open.form, when: { ...open.form.when, skipOpen: on } },
								}
							: open,
				}),
			Submitted: () => {
				const { open } = $.model
				if (open === null || isBusy($.model.asked)) {
					return $.model
				}
				const bot =
					open.form.bot ??
					firstRunsAs(
						runsAsChoices(
							Option.getOrElse(AsyncResult.value($.queries.bots), () => []),
							Option.getOrElse(AsyncResult.value($.queries.hosted), () => []),
						),
					)
				const asked = repeatOf(open.form, readerTimeZone())
				if (bot === "") {
					return $.model
				}
				if ("missing" in asked) {
					return $.evolve({ asked: ended(asked.missing) })
				}
				return $.evolve({ asked: BUSY }).run(
					RepeatIssue.make({ issue: open.issue.id, bot, repeat: asked.repeat }).pipe(
						Command.match({
							onSuccess: (automation) => Message.Repeats({ automation }),
							onFailure: (failure) => Message.Refused({ reason: failureText(failure) }),
						}),
					),
				)
			},
			Repeats: ({ automation }) => {
				const form = $.model.open?.form
				const asked = form === undefined ? undefined : repeatOf(form, readerTimeZone())
				const when = asked !== undefined && "repeat" in asked ? asked.repeat.when : undefined
				return $.evolve({ open: null, asked: IDLE }).send(
					ToastProvider,
					showToast({
						id: `repeats:${automation.id}`,
						title:
							when?._tag === "Scheduled"
								? repeatsWords({ kind: "schedule", ...when }, when.apart)
								: "Repeats when done",
						variant: "success",
					}),
				)
			},
			Refused: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		if (model.open === null) {
			return h.span.attrs({ hidden: "" })
		}
		const { form, issue } = model.open
		const { when } = form
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const bots = Option.getOrUndefined(AsyncResult.value(h.queries.bots))
		const hosted = Option.getOrUndefined(AsyncResult.value(h.queries.hosted))
		const unread =
			(AsyncResult.isFailure(h.queries.bots) && bots === undefined) ||
			(AsyncResult.isFailure(h.queries.hosted) && hosted === undefined)
		const choices = runsAsChoices(bots ?? [], hosted ?? []).filter((each) => each.runs)
		const bot = form.bot ?? firstRunsAs(choices)
		const picks = (
			field: Field,
			label: string,
			options: ReadonlyArray<readonly [string, string]>,
			value: string,
		): View.Content<Message> =>
			FormField(h, { id: `repeat-${field}`, label }, (attrs) =>
				Select(h)
					.attrs(attrs)
					.disabled(busy)
					.on("change", ({ value: picked }) => Message.Changed({ field, value: picked }))
					.children(
						options.map(([each, words]) =>
							h.option
								.key(each)
								.attrs({ value: each, selected: each === value ? "" : undefined })
								.children(words),
						),
					),
			)
		const fields: View.Children<Message, never> = [
			picks(
				"when",
				"Create it again",
				[
					["every", "On a schedule"],
					["done", "When the last one is done"],
				],
				when._tag === "Every" ? "every" : "done",
			),
			when._tag === "Every" &&
				h.div
					.key("every")
					.attrs(sx(styles.row))
					.children(
						FormField(h, { id: "repeat-count", label: "Every" }, (attrs) =>
							Input(h)
								.attrs({ ...attrs, inputmode: "numeric", autocomplete: "off" })
								.disabled(busy)
								.value(when.count)
								.on("input", ({ value }) => Message.Changed({ field: "count", value })),
						),
						picks("unit", "Unit", UNITS, when.unit),
						when.unit === "weeks" &&
							picks(
								"weekday",
								"On",
								WEEKDAYS.map((day, index) => [String(index), day] as const),
								String(when.weekday),
							),
						when.unit === "months" &&
							picks(
								"day",
								"On day",
								Array.from({ length: LAST_DAY }, (_, index) => {
									const day = String(index + 1)
									return [day, day] as const
								}),
								String(when.day),
							),
						FormField(h, { id: "repeat-time", label: "At" }, (attrs) =>
							Input(h)
								.attrs({ ...attrs, type: "time" })
								.disabled(busy)
								.value(when.time)
								.on("input", ({ value }) => Message.Changed({ field: "time", value })),
						),
					),
			picks(
				"due",
				"Due",
				DUE_CHOICES.map(([days, words]) => [days === null ? "" : String(days), words] as const),
				form.dueIn === null ? "" : String(form.dueIn),
			),
			when._tag === "Every" &&
				Checkbox(h, {
					key: "skip",
					checked: when.skipOpen,
					disabled: busy,
					label: "Skip it while the last one is still open",
					onToggle: (on) => Message.ToggledSkip({ on }),
				}),
			choices.length > 1 &&
				picks(
					"bot",
					"Runs as",
					choices.map((each) => [each.id, each.name] as const),
					bot,
				),
			h.p
				.attrs(sx(styles.note))
				.children(
					"Each one is a new issue with this one's title, description, labels, assignee and project, as they are now.",
				),
		]
		const none = bots !== undefined && hosted !== undefined && choices.length === 0
		return Dialog(h, {
			key: "repeat",
			open: true,
			onOpenChange: (open) => (open ? undefined : Message.Closed()),
			title: "Repeat this issue",
			description: issue.title,
			size: "sm",
			onSubmit: Message.Submitted(),
			children: DialogBody(
				h,
				h.div
					.attrs(sx(styles.body))
					.children(
						unread
							? NotLoaded(h, { key: "not-loaded", props: { what: "your bots" } })
							: none
								? [
										h.p
											.attrs(sx(styles.note))
											.children("An issue is filed again by one of your bots. You have none yet."),
										ButtonLink(h, botsYoursHref(), { size: "sm" })
											.on("click", Message.Closed())
											.children("Add a bot"),
									]
								: fields,
						failed !== null && h.p.attrs({ role: "alert", ...sx(styles.error) }).children(failed),
					),
			),
			footer: [
				Button(h, { type: "button", emphasis: "ghost" })
					.on("click", Message.Closed())
					.children("Cancel"),
				Button(h, { type: "submit", tone: "primary" })
					.disabled(busy || bot === "")
					.children(busy ? "Saving…" : "Repeat"),
			],
		})
	},
})
