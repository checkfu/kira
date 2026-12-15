import { RunsIn } from "@kira/board/ConversationRuns"
import {
	everyHours,
	everyMinutes,
	momentIn,
	monthlyOn,
	repeatOf,
	repeatWords,
	zonesFor,
} from "./TaskTimes.ts"
import type { BotTask, TaskRunState } from "@kira/board/BotTasks"
import { TaskSpent } from "@kira/board/Costs"
import {
	Asked,
	askedAtRest,
	BUSY,
	ended,
	failureOf,
	IDLE,
	isBusy,
	withoutFailure,
} from "../Asked.ts"
import { Command, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	AddBotTask,
	BotTaskRuns,
	BotTasks,
	EditBotTask,
	GetMe,
	readFailed,
	RemoveBotTask,
	RunBotTask,
	settledAs,
} from "../Kira.ts"
import {
	Kept,
	KEPT,
	leaveAsked,
	Leaving,
	SENT,
	STAYING,
	submitRow,
	typedWords,
	UnsavedText,
	unsavedGuard,
	unsavedKey,
	unsavedOf,
} from "../UnsavedText.ts"
import { costWords } from "../CostWords.ts"
import { botChatHref } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { FormField, Input, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { nowOf, nowSource } from "../Now.ts"
import { notRead, part } from "./parts.ts"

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

/** A cron line the form makes: a minute, an hour, and one of its days. */
const FORM_CRON = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|[0-6])$/u

/** A time of day as its reader writes it. */
const timeOf = (hour: string, minute: string) =>
	new Date(Date.UTC(2000, 0, 1, Number(hour), Number(minute))).toLocaleTimeString([], {
		hour: "numeric",
		minute: "2-digit",
		timeZone: "UTC",
	})

/** A schedule in words where it is one the form makes, else the line itself. */
export const scheduleWords = (cron: string, once = false) => {
	if (once) {
		const [minute = "0", hour = "0", day = "1", month = "1"] = cron.trim().split(/\s+/u)
		const date = new Date(Date.UTC(2000, Number(month) - 1, Number(day))).toLocaleDateString([], {
			month: "short",
			day: "numeric",
			timeZone: "UTC",
		})
		return `Once, ${date} at ${timeOf(hour, minute)}`
	}
	const other = repeatWords(cron, timeOf)
	if (other !== undefined) {
		return other
	}
	const found = FORM_CRON.exec(cron.trim())
	if (found === null) {
		return cron
	}
	const [, minute = "0", hour = "0", days = "*"] = found
	// the hour as the row's other times say theirs: "9:00 AM"
	const at = new Date(Date.UTC(2000, 0, 1, Number(hour), Number(minute))).toLocaleTimeString([], {
		hour: "numeric",
		minute: "2-digit",
		timeZone: "UTC",
	})
	return `${DAYS.find((each) => each.value === days)?.label ?? days} at ${at}`
}

/** The day a moment falls on in a zone, as a count of days, to tell today from tomorrow. */
const dayIn = (at: number, timeZone: string | undefined) => {
	const [year = 0, month = 1, day = 1] = new Date(at)
		.toLocaleDateString("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone })
		.split("-")
		.map(Number)
	return Math.round(Date.UTC(year, month - 1, day) / 86_400_000)
}

/**
 * A moment on a task's row, in the reader's own zone and one form wherever the row says one:
 * "today, 9:00 PM", "tomorrow, 9:00 AM", "yesterday, 9:00 AM", else "Mon, Dec 21, 9:00 AM". The
 * day is named when it is near: "next Mon" on a Monday said next week of a run due that night.
 * (`timeZone` is the reader's unless a test says another.)
 */
export const whenWords = (at: number, now: number, timeZone?: string) => {
	const time = new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone })
	const days = dayIn(at, timeZone) - dayIn(now, timeZone)
	const near = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : null
	return near === null
		? `${new Date(at).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", timeZone })}, ${time}`
		: `${near}, ${time}`
}

/** A task's schedule is in its own zone, named beside it: whether that is the reader's zone. */
const readersZone = (timeZone: string) =>
	Intl.DateTimeFormat().resolvedOptions().timeZone === timeZone

/** Words cut to a length, with an ellipsis where they were cut. */
const cut = (words: string, most: number) =>
	words.length > most ? `${words.slice(0, most - 1).trimEnd()}…` : words

/** The cron line for a time ("09:30") on some days. */
export const cronOf = (time: string, days: string) => {
	const [hour = "9", minute = "0"] = time.split(":")
	return `${Number(minute)} ${Number(hour)} * * ${days}`
}

interface FormWhen {
	readonly time: string
	readonly days: string
	readonly every?: string
	readonly day?: string
}

/** A cron line back as the form's way of saying when; null when it is one the form doesn't make. */
const whenOf = (cron: string): FormWhen | null => {
	const found = FORM_CRON.exec(cron.trim())
	if (found !== null) {
		const [, minute = "0", hour = "0", days = "*"] = found
		return { time: `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`, days }
	}
	const other = repeatOf(cron)
	if (other === undefined) {
		return null
	}
	return other.repeat === "monthly"
		? { time: other.time, days: "monthly", day: other.day }
		: { time: BLANK.time, days: other.repeat, every: other.every }
}

/** The form as it opens: nothing written, weekdays at nine. */
const BLANK = {
	prompt: "",
	time: "09:00",
	days: "1-5",
	runsIn: "conversation" as RunsIn,
	/** the number of minutes or hours, the day of the month, and the date of one set for once */
	every: "15",
	day: "1",
	date: "",
	zone: "",
	catchUp: false,
}

/** The other ways the form says when, beside a day or days. */
const OTHER_WHEN = [
	{ value: "minutes", label: "Every few minutes" },
	{ value: "hours", label: "Every few hours" },
	{ value: "monthly", label: "Monthly, on a day" },
	{ value: "once", label: "Once, at a date and time" },
] as const

/** The schedule the form says, as the board takes it; undefined while it says none. */
const scheduleOf = (form: {
	readonly days: string
	readonly time: string
	readonly every: string
	readonly day: string
	readonly date: string
	readonly zone: string
}): { readonly cron: string; readonly once?: number } | undefined => {
	switch (form.days) {
		case "minutes": {
			const cron = everyMinutes(form.every)
			return cron === undefined ? undefined : { cron }
		}
		case "hours": {
			const cron = everyHours(form.every)
			return cron === undefined ? undefined : { cron }
		}
		case "monthly": {
			const cron = monthlyOn(form.day, form.time)
			return cron === undefined ? undefined : { cron }
		}
		case "once": {
			const once = momentIn(form.date, form.time, form.zone)
			// the board reads its own line from the moment: this one stands for it
			return once === undefined ? undefined : { cron: "0 0 1 1 *", once }
		}
		default:
			return { cron: cronOf(form.time, form.days) }
	}
}

/** Where a task runs, as the form says it. */
const RUNS_IN_WORDS = {
	conversation: "Your conversation with it",
	chat: "A chat of its own",
} as const

const TasksMessage = UiSchema.TaggedEnum({
	TypedPrompt: { value: Schema.String },
	/** what to do, typed before a reload and not set or saved: the form's again */
	RestoredPrompt: { text: Schema.String },
	/** Discard: what to do, typed and not set, is let go of */
	DiscardedPrompt: {},
	/** Undo, after Discard: the form is as it was, the task it was changing too */
	UndidDiscard: {},
	PickedTime: { value: Schema.String },
	PickedDays: { value: Schema.String },
	PickedRunsIn: { value: RunsIn },
	PickedEvery: { value: Schema.String },
	PickedDay: { value: Schema.String },
	PickedDate: { value: Schema.String },
	PickedZone: { value: Schema.String },
	ToggledCatchUp: { value: Schema.Boolean },
	ClickedAdd: {},
	/** the one Add button: the form opens in place, with the caret in what to do */
	OpenedForm: {},
	/** Cancel on a new task's form with nothing typed: it closes */
	ClosedForm: {},
	/** a task's row opened in the form, to change its words or when it runs */
	ClickedEdit: {
		id: Schema.String,
		prompt: Schema.String,
		cron: Schema.String,
		runsIn: RunsIn,
		timezone: Schema.String,
		once: Schema.Boolean,
		catchUp: Schema.Boolean,
	},
	CanceledEdit: {},
	ClickedSave: {},
	ClickedPause: { id: Schema.String, paused: Schema.Boolean },
	ClickedRemove: { id: Schema.String },
	CanceledRemove: {},
	ConfirmedRemove: {},
	ClickedRun: { id: Schema.String },
	ClickedHistory: { id: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** a run asked for by hand was answered: started, or not, with why */
	Ran: { reason: Schema.NullOr(Schema.String) },
	Added: { reason: Schema.NullOr(Schema.String) },
	Saved: { reason: Schema.NullOr(Schema.String) },
	/** a move away while what to do is typed and not set or saved: asked about first */
	Leaving: { attempt: Router.Attempt },
	KeptEditing: {},
	Left: {},
})

/**
 * The task the form is changing, in place of setting a new one. `schedule`: its schedule is one
 * the form makes, so the form shows it; else (one set in a chat) the form changes its words only.
 */
const Editing = Schema.Struct({ id: Schema.String, schedule: Schema.Boolean })

/** When the form says, beside its time and days, and whether a missed run is caught up. */
const WhenFields = {
	/** the number of minutes or hours, the day of the month, and the date of one set for once */
	every: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(BLANK.every))),
	day: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(BLANK.day))),
	date: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(BLANK.date))),
	/** empty for the browser's own */
	zone: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(BLANK.zone))),
	catchUp: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(BLANK.catchUp))),
}

/**
 * What Discard let go of: the form as it was, and the task it was changing, if any. Until it is
 * typed over, used, or brought back with Undo.
 */
const LetGo = Schema.Union([
	Kept,
	Schema.TaggedStruct("Discarded", {
		prompt: Schema.String,
		time: Schema.String,
		days: Schema.String,
		runsIn: RunsIn.pipe(Schema.withDecodingDefaultKey(Effect.succeed(BLANK.runsIn))),
		...WhenFields,
		editing: Schema.NullOr(Editing),
	}),
])

/**
 * What to do, against what is set: nothing for a new task, the task's own words for one being
 * changed. Sent with Set task or Save, nothing asks about them while they are on their way.
 */
const unsavedHere = (
	model: {
		readonly prompt: string
		readonly asked: Asked
		readonly editing: typeof Editing.Type | null
	},
	tasks: ReadonlyArray<BotTask>,
) => {
	const editing = model.editing
	const saved =
		editing === null ? "" : (tasks.find((task) => task.id === editing.id)?.prompt ?? model.prompt)
	return {
		saved,
		unsaved: unsavedOf(saved, isBusy(model.asked) ? SENT : typedWords(model.prompt)),
	}
}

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
		flexWrap: "wrap",
		alignItems: "center",
		gap: 12,
		paddingBlock: 10,
		paddingInline: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
	},
	words: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		minWidth: 0,
		flexGrow: 1,
		// wide enough to read: on a narrow screen the buttons go under the words, not beside them
		flexBasis: 220,
	},
	prompt: {
		fontSize: font.base,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	buttons: { display: "flex", alignItems: "center", flexShrink: 0 },
	// the one Add, under the list: room between them
	addRow: { marginBlockStart: 8 },
	runs: { flexBasis: "100%" },
	runList: {
		display: "flex",
		flexDirection: "column",
		gap: 4,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	form: { display: "flex", flexDirection: "column", gap: 8, marginBlockStart: 12 },
	// in a task's row, in place of its words: the row's whole width
	formInRow: { flexBasis: "100%", marginBlockStart: 0 },
	when: { display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" },
	catchUp: { display: "flex", gap: 8, alignItems: "center", fontSize: font.sm, color: color.muted },
})

/** " · about $0.12 a run": what it costs each time, or nothing where that was never read. */
const runCost = (spent: TaskSpent | undefined): string =>
	spent === undefined
		? ""
		: spent.each._tag === "NotKnown"
			? " · what a run costs is not known"
			: ` · ${spent.each._tag === "Known" ? "about " : ""}${costWords(spent.each)} a run`

/** How long a run took, in a few words. */
export const tookWords = (ms: number): string => {
	const seconds = Math.round(ms / 1000)
	if (seconds < 1) {
		return "under a second"
	}
	if (seconds < 60) {
		return `${seconds} s`
	}
	const minutes = Math.round(seconds / 60)
	return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** How a time a task ran went, in a few words. */
const runWords = (state: TaskRunState): string => {
	switch (state) {
		case "waiting":
			return "waiting for its answer"
		case "answered":
			return "answered"
		case "failed":
			return "didn't start"
		case "stopped":
			return "stopped: it asked for approval"
		case "skipped":
			return "skipped"
	}
}

/** The latest times one task ran, each a link to the chat it started. */
const TaskRuns = Html.component({
	name: "BotTaskRuns",
	reads: { now: nowSource },
	props: Schema.Struct({ task: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { runs: { query: BotTaskRuns, args: ({ props }) => ({ id: props.task }) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const runs = Option.getOrElse(AsyncResult.value(h.queries.runs), () => [])
		return h.div.attrs(sx(styles.runs)).children(
			runs.length === 0 &&
				h.p
					.attrs(sx(part.hint))
					.children(
						readFailed(h.queries.runs)
							? "Its history couldn't be read. Try again in a moment."
							: AsyncResult.isInitial(h.queries.runs)
								? "Reading its history…"
								: "It hasn't run yet.",
					),
			runs.length > 0 &&
				h.ul.attrs({ "aria-label": "The times it ran", ...sx(styles.runList) }).children(
					runs.map((run) =>
						h.li
							.key(`${run.at}:${run.chat}`)
							.attrs(sx(part.hint))
							.children(
								run.chat === ""
									? whenWords(run.at, nowOf(h) ?? run.at)
									: h.a
											.attrs({ href: botChatHref(run.chat) })
											.children(whenWords(run.at, nowOf(h) ?? run.at)),
								` · ${run.tried === true ? "tried by hand, " : ""}${runWords(run.state)}${run.why === undefined ? "" : `: ${run.why}`}${run.took === undefined ? "" : ` · took ${tookWords(run.took)}`}`,
							),
					),
				),
		)
	},
})

/** One bot's tasks, and a form to set another. */
const PromptField = Html.ref("BotTasks.prompt", "textarea")

export const Tasks = Html.component({
	name: "BotTasks",
	reads: { now: nowSource },
	props: Schema.Struct({
		bot: Schema.String,
		name: Schema.String,
		/** its bot is paused: its tasks wait, and none is run by hand */
		botPaused: Schema.optional(Schema.Boolean),
		/** what a run of each of its tasks costs on average, for those whose cost was read */
		spends: Schema.Array(TaskSpent),
	}),
	model: Schema.Struct({
		prompt: Schema.String,
		time: Schema.String,
		days: Schema.String,
		...WhenFields,
		/** where each run happens */
		runsIn: RunsIn,
		/** the add or change on its way, or the last thing asked here that did not happen */
		asked: Asked,
		/** the task the form is changing; null while it sets a new one */
		editing: Schema.NullOr(Editing),
		/** the form for a new task is open: Add opens it, and a task set (or Cancel) closes it */
		adding: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the task whose history is shown, if any */
		open: Schema.NullOr(Schema.String),
		/** the task whose removal is being asked about, if any */
		removing: Schema.NullOr(Schema.String),
		/** the task a run was asked for by hand and not yet answered: starting its chat takes a while */
		starting: Schema.NullOr(Schema.String),
		/** a move away asked about while what to do is not set or saved */
		leaving: Leaving,
		/** what Discard let go of, for Undo */
		letGo: LetGo.pipe(Schema.withDecodingDefaultKey(Effect.succeed(KEPT))),
	}),
	message: TasksMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked), starting: null }),
	queries: {
		tasks: { query: BotTasks, args: ({ props }) => ({ bot: props.bot }) },
		// who is typing: a task's words are kept for them alone until set or saved
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({
		...BLANK,
		asked: IDLE,
		editing: null,
		adding: false,
		open: null,
		removing: null,
		starting: null,
		leaving: STAYING,
		letGo: KEPT,
	}),
	subscriptions: ($) =>
		unsavedGuard(
			`task:${$.props.bot}`,
			unsavedHere(
				$.model,
				Option.getOrElse(AsyncResult.value($.queries.tasks), () => []),
			).unsaved,
			$.model.leaving,
			(attempt) => TasksMessage.Leaving({ attempt }),
		),
	update: ($, message) => {
		const settled = settledAs((reason) => TasksMessage.Settled({ reason }))
		/** The form as it is, for Undo after Discard. */
		const letGoNow = (): typeof LetGo.Type => ({
			_tag: "Discarded",
			prompt: $.model.prompt,
			time: $.model.time,
			days: $.model.days,
			runsIn: $.model.runsIn,
			every: $.model.every,
			day: $.model.day,
			date: $.model.date,
			zone: $.model.zone,
			catchUp: $.model.catchUp,
			editing: $.model.editing,
		})
		return TasksMessage.match(message, {
			TypedPrompt: ({ value }) => $.evolve({ prompt: value, letGo: KEPT }),
			RestoredPrompt: ({ text }) => $.evolve({ prompt: text, letGo: KEPT }),
			DiscardedPrompt: () => $.evolve({ prompt: "", letGo: letGoNow() }),
			UndidDiscard: () => {
				const letGo = $.model.letGo
				return letGo._tag === "Discarded" && !isBusy($.model.asked)
					? $.evolve({
							prompt: letGo.prompt,
							time: letGo.time,
							days: letGo.days,
							runsIn: letGo.runsIn,
							every: letGo.every,
							day: letGo.day,
							date: letGo.date,
							zone: letGo.zone,
							catchUp: letGo.catchUp,
							editing: letGo.editing,
							letGo: KEPT,
						})
					: $.model
			},
			PickedTime: ({ value }) => $.evolve({ time: value }),
			PickedDays: ({ value }) => $.evolve({ days: value }),
			PickedRunsIn: ({ value }) => $.evolve({ runsIn: value }),
			PickedEvery: ({ value }) => $.evolve({ every: value }),
			PickedDay: ({ value }) => $.evolve({ day: value }),
			PickedDate: ({ value }) => $.evolve({ date: value }),
			PickedZone: ({ value }) => $.evolve({ zone: value }),
			ToggledCatchUp: ({ value }) => $.evolve({ catchUp: value }),
			OpenedForm: () =>
				$.evolve({ adding: true }).run(
					HtmlCommand.Focus.make({ ref: PromptField }).pipe(Command.asNoop),
				),
			ClosedForm: () =>
				isBusy($.model.asked) || $.model.prompt.trim() !== ""
					? $.model
					: $.evolve({
							...BLANK,
							adding: false,
							asked: withoutFailure($.model.asked),
							letGo: KEPT,
						}),
			ClickedAdd: () => {
				const zone = $.model.zone === "" ? zoneHere() : $.model.zone
				const when = scheduleOf({ ...$.model, zone })
				return isBusy($.model.asked) || $.model.prompt.trim() === "" || when === undefined
					? $.model
					: $.evolve({ asked: BUSY }).run(
							AddBotTask.make({
								bot: $.props.bot,
								prompt: $.model.prompt.trim(),
								cron: when.cron,
								timezone: zone,
								runsIn: $.model.runsIn,
								...(when.once === undefined ? {} : { once: when.once }),
								...($.model.catchUp ? { catchUp: true } : {}),
							}).pipe(settledAs((reason) => TasksMessage.Added({ reason }))),
						)
			},
			Added: ({ reason }) =>
				reason === null
					? $.evolve({ asked: IDLE, prompt: "", adding: false, letGo: KEPT })
					: $.evolve({ asked: ended(reason) }),
			// the form takes the task's words and time, in place of a new one half written
			ClickedEdit: ({ id, prompt, cron, runsIn, timezone, once, catchUp }) => {
				if (isBusy($.model.asked)) {
					return $.model
				}
				// one set for a time has none to change: its words, where it runs and catching up
				const when = once ? null : whenOf(cron)
				// the form opens in the task's row with the caret in what to do
				return $.evolve({
					...(when ?? BLANK),
					prompt,
					runsIn,
					zone: timezone,
					catchUp,
					editing: { id, schedule: when !== null },
					asked: withoutFailure($.model.asked),
					letGo: KEPT,
				}).run(HtmlCommand.Focus.make({ ref: PromptField }).pipe(Command.asNoop))
			},
			// its words changed and not saved, Discard lets them go, and Undo brings the change back
			CanceledEdit: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({
							...BLANK,
							editing: null,
							asked: withoutFailure($.model.asked),
							letGo:
								unsavedHere(
									$.model,
									Option.getOrElse(AsyncResult.value($.queries.tasks), () => []),
								).unsaved._tag === "Dirty"
									? letGoNow()
									: KEPT,
						}),
			ClickedSave: () => {
				const editing = $.model.editing
				const prompt = $.model.prompt.trim()
				return editing === null || isBusy($.model.asked) || prompt === ""
					? $.model
					: $.evolve({ asked: BUSY }).run(
							EditBotTask.make({
								id: editing.id,
								edit: editing.schedule
									? {
											prompt,
											cron: scheduleOf({ ...$.model, zone: $.model.zone })?.cron ?? "",
											timezone: $.model.zone === "" ? zoneHere() : $.model.zone,
											runsIn: $.model.runsIn,
											catchUp: $.model.catchUp,
										}
									: { prompt, runsIn: $.model.runsIn, catchUp: $.model.catchUp },
							}).pipe(settledAs((reason) => TasksMessage.Saved({ reason }))),
						)
			},
			Saved: ({ reason }) =>
				reason === null
					? $.evolve({ ...BLANK, editing: null, asked: IDLE, letGo: KEPT })
					: $.evolve({ asked: ended(reason) }),
			ClickedPause: ({ id, paused }) =>
				$.evolve({ asked: withoutFailure($.model.asked) }).run(
					EditBotTask.make({ id, edit: { paused } }).pipe(settled),
				),
			// asked first: a task removed is gone for good
			ClickedRemove: ({ id }) => $.evolve({ removing: id }),
			CanceledRemove: () => $.evolve({ removing: null }),
			ConfirmedRemove: () => {
				const id = $.model.removing
				return id === null
					? $.model
					: $.evolve({ removing: null, asked: withoutFailure($.model.asked) }).run(
							RemoveBotTask.make({ id }).pipe(settled),
						)
			},
			// its history opens with it, so the run just asked for is seen starting
			// one at a time: the button says it is starting until the answer, so it is not asked twice
			ClickedRun: ({ id }) =>
				$.model.starting !== null
					? $.model
					: $.evolve({ asked: withoutFailure($.model.asked), open: id, starting: id }).run(
							RunBotTask.make({ id }).pipe(settledAs((reason) => TasksMessage.Ran({ reason }))),
						),
			ClickedHistory: ({ id }) => $.evolve({ open: (open) => (open === id ? null : id) }),
			// a failure is said; a thing that happened takes down none but its own
			Settled: ({ reason }) => (reason === null ? $.model : $.evolve({ asked: ended(reason) })),
			Ran: ({ reason }) =>
				$.evolve({ starting: null, asked: reason === null ? $.model.asked : ended(reason) }),
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked($.model.leaving)
				return left === null ? $.model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
		})
	},
	view: (h, model) => {
		const failed = failureOf(model.asked)
		const tasks: ReadonlyArray<BotTask> = Option.getOrElse(
			AsyncResult.value(h.queries.tasks),
			() => [],
		)
		const unread = notRead(h, h.queries.tasks)
		const editing = model.editing
		const changing = editing === null ? undefined : tasks.find((task) => task.id === editing.id)
		const busy = isBusy(model.asked)
		const { saved, unsaved } = unsavedHere(model, tasks)
		// one form: it sets a new task, or, in a task's row, changes that one
		const form = h.form
			.attrs({
				"aria-label": editing === null ? "Set a task" : "Change the task",
				...sx(styles.form, editing !== null && styles.formInRow),
			})
			.on("submit", editing === null ? TasksMessage.ClickedAdd() : TasksMessage.ClickedSave())
			.children(
				FormField(h, { id: `task-prompt-${h.props.bot}`, label: "What to do" }, (attrs) =>
					Textarea(h, { size: "sm" })
						.ref(PromptField)
						.attrs({
							...attrs,
							rows: "2",
							placeholder: "Tell me what's due this week and what's stuck.",
						})
						.value(model.prompt)
						.on("input", ({ value }) => TasksMessage.TypedPrompt({ value })),
				),
				editing !== null &&
					!editing.schedule &&
					h.p
						.attrs(sx(part.hint))
						.children(
							`It runs ${changing === undefined ? "as it was set" : scheduleWords(changing.cron)}, as set in a chat: ask ${h.props.name} there to change when.`,
						),
				FormField(h, { id: `task-runs-in-${h.props.bot}`, label: "Runs in" }, (attrs) =>
					Select(h, { size: "sm" })
						.attrs(attrs)
						.on("change", ({ value }) =>
							TasksMessage.PickedRunsIn({ value: value === "chat" ? "chat" : "conversation" }),
						)
						.children(
							(["conversation", "chat"] as const).map((each) =>
								h.option
									.key(each)
									.attrs({ value: each, selected: each === model.runsIn ? "" : undefined })
									.children(RUNS_IN_WORDS[each]),
							),
						),
				),
				h.div.attrs(sx(styles.when)).children(
					(editing === null || editing.schedule) && [
						FormField(h, { id: `task-days-${h.props.bot}`, label: "When" }, (attrs) =>
							Select(h, { size: "sm" })
								.attrs(attrs)
								.on("change", ({ value }) => TasksMessage.PickedDays({ value }))
								.children(
									[...DAYS, ...OTHER_WHEN].map((each) =>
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
						(model.days === "minutes" || model.days === "hours") &&
							FormField(
								h,
								{
									id: `task-every-${h.props.bot}`,
									label: model.days === "minutes" ? "Every (minutes)" : "Every (hours)",
								},
								(attrs) =>
									Input(h, { size: "sm" })
										.attrs({ ...attrs, type: "number", min: "1", max: "59" })
										.value(model.every)
										.on("input", ({ value }) => TasksMessage.PickedEvery({ value })),
							),
						model.days === "monthly" &&
							FormField(h, { id: `task-day-${h.props.bot}`, label: "On day" }, (attrs) =>
								Input(h, { size: "sm" })
									.attrs({ ...attrs, type: "number", min: "1", max: "31" })
									.value(model.day)
									.on("input", ({ value }) => TasksMessage.PickedDay({ value })),
							),
						model.days === "once" &&
							FormField(h, { id: `task-date-${h.props.bot}`, label: "On" }, (attrs) =>
								Input(h, { size: "sm" })
									.attrs({ ...attrs, type: "date" })
									.value(model.date)
									.on("input", ({ value }) => TasksMessage.PickedDate({ value })),
							),
						model.days !== "minutes" &&
							model.days !== "hours" &&
							FormField(h, { id: `task-time-${h.props.bot}`, label: "At" }, (attrs) =>
								Input(h, { size: "sm" })
									.attrs({ ...attrs, type: "time" })
									.value(model.time)
									.on("input", ({ value }) => TasksMessage.PickedTime({ value })),
							),
						FormField(h, { id: `task-zone-${h.props.bot}`, label: "Time zone" }, (attrs) =>
							Select(h, { size: "sm" })
								.attrs(attrs)
								.on("change", ({ value }) => TasksMessage.PickedZone({ value }))
								.children(
									zonesFor(zoneHere()).map((zone) =>
										h.option
											.key(zone)
											.attrs({
												value: zone,
												selected:
													zone === (model.zone === "" ? zoneHere() : model.zone) ? "" : undefined,
											})
											.children(zone.replaceAll("_", " ")),
									),
								),
						),
					],
					// whether a time that came while Kira was away is caught up: off, it is skipped and says so
					h.div.attrs(sx(styles.catchUp)).children(
						Switch(h, {
							key: "catch-up",
							checked: model.catchUp,
							ariaLabel: "If a run was missed, run it once when back",
							onToggle: (to) => TasksMessage.ToggledCatchUp({ value: to }),
						}),
						h.span.children("If a run was missed, run it once when back"),
					),
					submitRow(h, {
						// what to do, typed and not set or saved: kept for a reload, asked about before leaving
						before: UnsavedText(h, {
							key: `unsaved:task:${h.props.bot}`,
							props: {
								draftKey: unsavedKey(
									h.queries.me,
									`task-prompt:${h.props.bot}:${editing?.id ?? "new"}`,
								),
								saved,
								typed: model.prompt,
								leaving: model.leaving,
							},
							onEmit: {
								Restored: ({ text }) => TasksMessage.RestoredPrompt({ text }),
								KeptEditing: () => TasksMessage.KeptEditing(),
								Left: () => TasksMessage.Left(),
							},
						}),
						submit: Button(h, { size: "sm" })
							.attrs({
								type: "submit",
								disabled: busy || model.prompt.trim() === "" ? "" : undefined,
							})
							.children(
								editing === null ? (busy ? "Setting…" : "Set task") : busy ? "Saving…" : "Save",
							),
						unsaved,
						letGo: model.letGo,
						// a task being changed lets its words go by its own Cancel, said Discard once they changed
						discard: editing === null ? TasksMessage.DiscardedPrompt() : null,
						undo: TasksMessage.UndidDiscard(),
						after:
							editing !== null
								? Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({ type: "button", disabled: busy ? "" : undefined })
										.on("click", TasksMessage.CanceledEdit())
										.children(unsaved._tag === "Dirty" ? "Discard" : "Cancel")
								: // a new task's form, with nothing typed, closes
									model.prompt.trim() === "" &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({ type: "button", disabled: busy ? "" : undefined })
										.on("click", TasksMessage.ClosedForm())
										.children("Cancel"),
					}),
				),
			)
		return h.div.children(
			unread !== null
				? unread
				: tasks.length === 0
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
										editing?.id === task.id
											? form
											: [
													h.div
														.attrs(sx(styles.words))
														.children(
															h.span.attrs(sx(styles.prompt)).children(task.prompt),
															h.span
																.attrs(sx(part.hint))
																.children(
																	`${scheduleWords(task.cron, task.once)} (${task.timezone})`,
																	task.paused
																		? " · paused"
																		: h.props.botPaused === true
																			? ` · waits while ${h.props.name} is paused`
																			: task.nextAt === null
																				? ""
																				: ` · next ${whenWords(task.nextAt, nowOf(h) ?? task.nextAt)}${readersZone(task.timezone) ? "" : " your time"}`,
																	task.runs > 0
																		? ` · ran ${task.runs} ${task.runs === 1 ? "time" : "times"}`
																		: "",
																	runCost(h.props.spends.find((each) => each.task === task.id)),
																	task.runsIn === "chat"
																		? " · in chats of its own"
																		: " · in your conversation",
																),
														),
													h.div.attrs(sx(styles.buttons)).children(
														task.runs > 0 &&
															Button(h, { size: "sm", emphasis: "ghost" })
																.attrs({
																	"aria-expanded": model.open === task.id ? "true" : "false",
																})
																.on("click", TasksMessage.ClickedHistory({ id: task.id }))
																.children(model.open === task.id ? "Hide history" : "History"),
														Button(h, { size: "sm", emphasis: "ghost" })
															.attrs({
																"aria-label": `Try it: ${task.prompt}`,
																// a paused bot answers nothing: said, not offered
																disabled:
																	h.props.botPaused === true || model.starting !== null
																		? ""
																		: undefined,
																"aria-busy": model.starting === task.id ? "true" : undefined,
																title:
																	h.props.botPaused === true
																		? `${h.props.name} is paused.`
																		: undefined,
															})
															.on("click", TasksMessage.ClickedRun({ id: task.id }))
															.children(model.starting === task.id ? "Starting…" : "Try it"),
														Button(h, { size: "sm", emphasis: "ghost" })
															.attrs({
																"aria-label": `Change the task: ${task.prompt}`,
																disabled: busy ? "" : undefined,
															})
															.on(
																"click",
																TasksMessage.ClickedEdit({
																	id: task.id,
																	prompt: task.prompt,
																	cron: task.cron,
																	runsIn: task.runsIn,
																	timezone: task.timezone,
																	once: task.once,
																	catchUp: task.catchUp,
																}),
															)
															.children("Change"),
														Button(h, { size: "sm", emphasis: "ghost" })
															.on(
																"click",
																TasksMessage.ClickedPause({ id: task.id, paused: !task.paused }),
															)
															.children(task.paused ? "Resume" : "Pause"),
														Button(h, { size: "sm", emphasis: "ghost" })
															.attrs({ "aria-label": `Remove the task: ${task.prompt}` })
															.on("click", TasksMessage.ClickedRemove({ id: task.id }))
															.children("Remove"),
													),
													model.open === task.id &&
														TaskRuns(h, { key: `runs:${task.id}`, props: { task: task.id } }),
												],
									),
							),
						),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			ConfirmDialog(h, {
				key: "remove-task",
				open: model.removing !== null,
				title: "Remove this task?",
				description: `It stops for good: "${cut(tasks.find((task) => task.id === model.removing)?.prompt ?? "", 80)}" won't run again. The chats it started stay.`,
				confirmLabel: "Remove task",
				onCancel: TasksMessage.CanceledRemove(),
				onConfirm: TasksMessage.ConfirmedRemove(),
			}),
			// the task being changed has a row to hold the form, unless it went while it was open
			(editing === null || changing === undefined) &&
				// a new task's form opens in place at Add; words typed before a reload keep it open
				(editing !== null ||
				model.adding ||
				model.prompt.trim() !== "" ||
				// words let go of keep the form, so that Undo is there to bring them back
				model.letGo._tag === "Discarded"
					? form
					: h.div.attrs(sx(styles.buttons, styles.addRow)).children(
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": "Add a task", disabled: busy ? "" : undefined })
								.on("click", TasksMessage.OpenedForm())
								.children("Add a task"),
						)),
		)
	},
})
