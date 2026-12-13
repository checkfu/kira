import type { BotTask } from "@kira/board/BotTasks"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { AddBotTask, BotTasks, EditBotTask, RemoveBotTask, settledAs } from "../Kira.ts"
import { botChatHref } from "../routes.ts"
import { text } from "../text.stylex.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"

// What a bot does on its own, on a schedule: each time comes round, a new chat starts with the
// task's words, and its person hears the answer in their inbox. Set here, or by asking the bot.

/** The days a task runs on, as the form offers them, with the cron weekday field each means. */
const DAYS = [
	{ value: "*", label: "Every day" },
	{ value: "1-5", label: "Weekdays" },
	{ value: "1", label: "Mondays" },
	{ value: "2", label: "Tuesdays" },
	{ value: "3", label: "Wednesdays" },
	{ value: "4", label: "Thursdays" },
	{ value: "5", label: "Fridays" },
	{ value: "6", label: "Saturdays" },
	{ value: "0", label: "Sundays" },
] as const

/** The browser's own time zone: where its person's "nine o'clock" is. */
const zoneHere = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** A schedule in words where it is one the form makes, else the line itself. */
export const scheduleWords = (cron: string) => {
	const found = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|[0-6])$/u.exec(cron.trim())
	if (found === null) {
		return cron
	}
	const [, minute = "0", hour = "0", days = "*"] = found
	const at = `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`
	return `${DAYS.find((each) => each.value === days)?.label ?? days} at ${at}`
}

/** The cron line for a time ("09:30") on some days. */
export const cronOf = (time: string, days: string) => {
	const [hour = "9", minute = "0"] = time.split(":")
	return `${Number(minute)} ${Number(hour)} * * ${days}`
}

const TasksMessage = UiSchema.TaggedEnum({
	TypedPrompt: { value: Schema.String },
	PickedTime: { value: Schema.String },
	PickedDays: { value: Schema.String },
	ClickedAdd: {},
	ClickedPause: { id: Schema.String, paused: Schema.Boolean },
	ClickedRemove: { id: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
	Added: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	task: {
		display: "flex",
		alignItems: "center",
		gap: 12,
		paddingBlock: 10,
		paddingInline: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
	},
	words: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flexGrow: 1 },
	prompt: {
		fontSize: text.base,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	form: { display: "flex", flexDirection: "column", gap: 8, marginBlockStart: 12 },
	when: { display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" },
	actions: { display: "flex", justifyContent: "flex-end" },
})

/** One bot's tasks, and a form to set another. */
export const Tasks = Html.component({
	name: "BotTasks",
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({
		prompt: Schema.String,
		time: Schema.String,
		days: Schema.String,
		adding: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: TasksMessage,
	queries: { tasks: { query: BotTasks, args: ({ props }) => ({ bot: props.bot }) } },
}).make({
	init: () => ({ prompt: "", time: "09:00", days: "1-5", adding: false, error: null }),
	update: ($, message) => {
		const settled = settledAs((reason) => TasksMessage.Settled({ reason }))
		return TasksMessage.match(message, {
			TypedPrompt: ({ value }) => $.evolve({ prompt: value }),
			PickedTime: ({ value }) => $.evolve({ time: value }),
			PickedDays: ({ value }) => $.evolve({ days: value }),
			ClickedAdd: () =>
				$.model.adding || $.model.prompt.trim() === ""
					? $.model
					: $.evolve({ adding: true, error: null }).run(
							AddBotTask.make({
								bot: $.props.bot,
								prompt: $.model.prompt.trim(),
								cron: cronOf($.model.time, $.model.days),
								timezone: zoneHere(),
							}).pipe(settledAs((reason) => TasksMessage.Added({ reason }))),
						),
			Added: ({ reason }) =>
				reason === null
					? $.evolve({ adding: false, prompt: "" })
					: $.evolve({ adding: false, error: reason }),
			ClickedPause: ({ id, paused }) =>
				$.evolve({ error: null }).run(EditBotTask.make({ id, edit: { paused } }).pipe(settled)),
			ClickedRemove: ({ id }) =>
				$.evolve({ error: null }).run(RemoveBotTask.make({ id }).pipe(settled)),
			Settled: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const tasks: ReadonlyArray<BotTask> = Option.getOrElse(
			AsyncResult.value(h.queries.tasks),
			() => [],
		)
		return h.div.children(
			tasks.length === 0
				? h.p
						.attrs(sx(part.hint))
						.children(
							`Nothing yet. Set ${h.props.name} something to do on its own, or ask it in a chat ("every Monday at nine, tell me what's stuck").`,
						)
				: h.ul.attrs(sx(styles.list)).children(
						tasks.map((task) =>
							h.li
								.key(task.id)
								.attrs(sx(styles.task))
								.children(
									h.div
										.attrs(sx(styles.words))
										.children(
											h.span.attrs(sx(styles.prompt)).children(task.prompt),
											h.span
												.attrs(sx(part.hint))
												.children(
													`${scheduleWords(task.cron)} (${task.timezone})`,
													task.paused
														? " · paused"
														: task.nextAt === null
															? ""
															: ` · next ${new Date(task.nextAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}`,
													task.runs > 0
														? ` · ran ${task.runs} ${task.runs === 1 ? "time" : "times"}`
														: "",
												),
										),
									task.lastChat !== null &&
										h.a
											.attrs({ href: botChatHref(task.lastChat), ...sx(part.hint) })
											.children("Last answer"),
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", TasksMessage.ClickedPause({ id: task.id, paused: !task.paused }))
										.children(task.paused ? "Resume" : "Pause"),
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({ "aria-label": `Remove the task: ${task.prompt}` })
										.on("click", TasksMessage.ClickedRemove({ id: task.id }))
										.children("Remove"),
								),
						),
					),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			h.form
				.attrs({ "aria-label": "Set a task", ...sx(styles.form) })
				.on("submit", TasksMessage.ClickedAdd())
				.children(
					FormField(h, { id: `task-prompt-${h.props.bot}`, label: "What to do" }, (attrs) =>
						Textarea(h, { size: "sm" })
							.attrs({
								...attrs,
								rows: "2",
								placeholder: "Tell me what's due this week and what's stuck.",
							})
							.value(model.prompt)
							.on("input", ({ value }) => TasksMessage.TypedPrompt({ value })),
					),
					h.div.attrs(sx(styles.when)).children(
						FormField(h, { id: `task-days-${h.props.bot}`, label: "When" }, (attrs) =>
							Select(h, { size: "sm" })
								.attrs(attrs)
								.on("change", ({ value }) => TasksMessage.PickedDays({ value }))
								.children(
									DAYS.map((each) =>
										h.option
											.key(each.value)
											.attrs({
												value: each.value,
												selected: each.value === model.days ? "" : undefined,
											})
											.children(each.label),
									),
								),
						),
						FormField(h, { id: `task-time-${h.props.bot}`, label: "At" }, (attrs) =>
							Input(h, { size: "sm" })
								.attrs({ ...attrs, type: "time" })
								.value(model.time)
								.on("input", ({ value }) => TasksMessage.PickedTime({ value })),
						),
						h.div.attrs(sx(styles.actions)).children(
							Button(h, { size: "sm" })
								.attrs({
									type: "submit",
									disabled: model.adding || model.prompt.trim() === "" ? "" : undefined,
								})
								.children(model.adding ? "Setting…" : "Set task"),
						),
					),
				),
		)
	},
})
