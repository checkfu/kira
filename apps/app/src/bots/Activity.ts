import { lookingOf, lookingSource } from "../Looking.ts"
import type { ApprovalState } from "@kira/board/Approvals"
import { csvOf } from "@kira/board/Csv"
import type { Timeline } from "@kira/board/BotTimeline"
import { BotDid, DidKind, TIMELINE_MOST } from "@kira/board/BotTimeline"
import { REFUSALS } from "@kira/board/Refused"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { keptDrawn } from "../Drawn.ts"
import type { Described } from "../ActivityFeed.ts"
import { AppCommand } from "../AppCommand.ts"
import { saveFile } from "../Download.ts"
import { dayHeading, sameDay } from "../Dates.ts"
import { listFields } from "../fields.ts"
import {
	actorsOf,
	Bots,
	botsOf,
	BotTimelineOf,
	failureText,
	GetMe,
	HostedBots,
	HostedBotsShared,
	People,
	peopleOf,
	prefixShown,
	Projects,
	projectsOf,
	PutBackOnMachine,
	readFailed,
	ReadTimeline,
	UndoChange,
} from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { projectFields } from "../ProjectPickers.ts"
import {
	automationRunHref,
	botChatHref,
	botsYoursHref,
	codeSessionHref,
	hostedBotHref,
	placeHref,
} from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { DateField, IsoDate } from "../ui/uicontext/components/DateField.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { PillRow } from "../ui/uicontext/components/PillRow.ts"
import { Select } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import type { Failure } from "../kira/Client.ts"
import { commandSaid } from "./CallWords.ts"
import { changeSaid, homeName } from "./Changes.ts"
import { loading, part } from "./parts.ts"
import { RetiredHome } from "./Retired.ts"
import { BotTabs } from "./Tabs.ts"
import { stillOpen } from "../StillOpen.ts"

// Everything one bot did, or all of a person's bots, a day at a time, the newest first: what started it and how that went, each
// change it made with its Undo, what kira refused it, and what it asked a yes for. For its person
// alone; what every bot changed is under Sessions, and every refusal under Refused.

/** What the lines are saved as: a sheet, or data for another program. */
const FileKind = Schema.Literals(["csv", "json"])

const ActivityMessage = UiSchema.TaggedEnum({
	ChoseKind: { kind: Schema.NullOr(DidKind) },
	ChoseDay: { day: Schema.NullOr(IsoDate) },
	/** all of them, or one */
	ChoseBot: { bot: Schema.NullOr(Schema.String) },
	ClickedMore: {},
	ClickedDownload: { as: FileKind },
	/** every line the file holds was read */
	ReadForFile: { as: FileKind, did: Schema.Array(BotDid) },
	FailedFile: { why: Schema.String },
	ClickedUndo: { seq: Schema.Int },
	/** a file a bot wrote on the reader's computer */
	ClickedPutBack: { act: Schema.String },
	Undid: { failed: Schema.NullOr(Schema.String) },
	AskedToPutBack: { failed: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	filters: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 8,
		marginBlockEnd: 16,
	},
	// at the end of the row, or under the pills where they leave it no room
	day: {
		display: "flex",
		alignItems: "center",
		gap: 4,
		marginInlineStart: "auto",
		maxWidth: "100%",
	},
	which: { width: 160, flexShrink: 1, minWidth: 0 },
	heading: { margin: 0, marginBlockEnd: 6, fontSize: font.sm, fontWeight: 600, color: color.fg },
	words: { overflowWrap: "anywhere", paddingBlock: 4 },
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	/** whose line it is, in a list of every bot's */
	whose: { flexShrink: 0, color: color.muted },
	file: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 8,
		marginBlockStart: 16,
	},
	time: { flexShrink: 0, whiteSpace: "nowrap", color: color.faint },
})

/** How many lines the page opens with; Show more asks for the most one read gives. */
const FIRST = 100

const FILES = [
	{ as: "csv", label: "Download as CSV" },
	{ as: "json", label: "Download as JSON" },
] as const

/** How many days a file holds where no day is picked. */
const FILE_DAYS = 30

/** The filter's pills, in the order they stand. */
const KINDS: ReadonlyArray<{ readonly kind: DidKind | null; readonly label: string }> = [
	{ kind: null, label: "All" },
	{ kind: "runs", label: "Runs" },
	{ kind: "changes", label: "Changes" },
	{ kind: "refused", label: "Refused" },
	{ kind: "asked", label: "Asked" },
]
const EVERYTHING = "all"

/** The reader's own day, from its midnight to the next: 23 or 25 hours long where the clocks change. */
export const spanOf = (day: IsoDate) => {
	const [year = 0, month = 1, date = 1] = day.split("-").map(Number)
	return {
		from: new Date(year, month - 1, date).getTime(),
		until: new Date(year, month - 1, date + 1).getTime(),
	}
}

const CAUSES = {
	task: "Task",
	watch: "Watch",
	automation: "Automation",
	mention: "Mention",
	issue: "Issue given to it",
	handoff: "Work another bot handed it",
} satisfies Readonly<Record<Extract<BotDid, { _tag: "Ran" }>["cause"], string>>

const RAN = {
	waiting: "not finished yet",
	answered: "answered",
	stopped: "stopped short: it was stopped, needed a yes or reached a limit",
	skipped: "skipped",
	failed: "didn't work",
	started: "started",
} satisfies Readonly<Record<Extract<BotDid, { _tag: "Ran" }>["state"], string>>

const ASKED = {
	asked: "waiting for an answer",
	used: "approved, and done",
	failed: "approved, but it could no longer be done",
	denied: "denied",
	expired: "nobody answered in time",
	withdrawn: "taken back",
} satisfies Readonly<Record<ApprovalState, string>>

const REVIEWED = {
	asking: "being checked by a second model",
	allowed: "a second model let it run",
	referred: "left to you",
} satisfies Readonly<Record<Extract<BotDid, { _tag: "Reviewed" }>["state"], string>>

const ON_MACHINE = {
	read: "Read",
	write: "Wrote",
	run: "Ran",
	put_back: "Put back",
} satisfies Readonly<Record<Extract<BotDid, { _tag: "OnMachine" }>["kind"], string>>

const WENT_THERE = {
	asked: "not begun yet",
	sent: "not answered yet",
	done: "done",
	refused: "not done",
	unsure: "no answer came, so it may have been done",
} satisfies Readonly<Record<Extract<BotDid, { _tag: "OnMachine" }>["state"], string>>

const capital = (words: string) => words.slice(0, 1).toUpperCase() + words.slice(1)

/** The lines by the reader's day, in the order they came. */
const daysOf = (did: ReadonlyArray<BotDid>) => {
	const days: Array<{ readonly at: number; readonly did: Array<BotDid> }> = []
	for (const each of did) {
		const last = days.at(-1)
		if (last !== undefined && sameDay(last.at, each.at)) {
			last.did.push(each)
		} else {
			days.push({ at: each.at, did: [each] })
		}
	}
	return days
}

/** What the list says when it holds nothing, by what it was narrowed to; a null name is every bot. */
const noneWords = (name: string | null, kind: DidKind | null, day: IsoDate | null) => {
	const when = day === null ? "yet" : "that day"
	const hasNot = name === null ? "None of your bots has" : `${name} hasn't`
	switch (kind) {
		case null:
			return `${hasNot} done anything ${when}.`
		case "runs":
			return `No task, watch, automation, mention, issue or handoff has started ${name ?? "any of your bots"} ${when}.`
		case "changes":
			return `${hasNot} changed anything ${when}.`
		case "refused":
			return `Nothing ${name ?? "your bots"} tried was refused ${when}.`
		case "asked":
			return `${hasNot} asked for a yes ${when}.`
	}
}

/** What a line's words are made with, from the page's reads. */
const contextOf = (reads: {
	readonly me: Parameters<typeof prefixShown>[0]
	readonly people: Parameters<typeof peopleOf>[0]
	readonly bots: Parameters<typeof botsOf>[0]
	readonly projects: Parameters<typeof projectsOf>[0]
}) => {
	const people = peopleOf(reads.people)
	const issue: Described = {
		what: "issue",
		fields: listFields(people, projectsOf(reads.projects), botsOf(reads.bots)),
	}
	const project: Described = { what: "project", fields: projectFields(people) }
	return {
		issue,
		project,
		actors: actorsOf(reads.people, reads.bots),
		prefix: prefixShown(reads.me),
	}
}

/** A line in words: what kind of thing it is, what, on what, and how it went. */
interface LineSaid {
	readonly kind: string
	readonly what: string
	readonly on: string
	readonly went: string
}

const lineSaid = (
	did: BotDid,
	{ issue, project, actors, prefix }: ReturnType<typeof contextOf>,
): LineSaid => {
	switch (did._tag) {
		case "Ran":
			return {
				kind: CAUSES[did.cause],
				what: did.title,
				on: did.origin === undefined ? "" : `Run #${did.origin.number}`,
				went: `${RAN[did.state]}${did.why === null ? "" : `: ${did.why}`}`,
			}
		case "Changed": {
			const { line } = did
			// a line of its own here, with nobody named before it: it begins as a sentence does
			const said = capital(changeSaid(line, issue, project, actors))
			return {
				kind: "Change",
				what: line.undoes === null ? said : `${said}, undoing an earlier change`,
				on: line.home === null ? (line.gone ? "erased since" : "") : homeName(line.home, prefix),
				went: line.undoes === null && !line.standing && !line.fixed ? "put back" : "",
			}
		}
		case "Refused":
			return {
				kind: "Refused",
				what: commandSaid(did.command),
				on: "",
				went: REFUSALS[did.refused],
			}
		case "Asked":
			return {
				kind: "Asked for a yes",
				what: commandSaid(did.command),
				on: "",
				went: ASKED[did.state],
			}
		case "Reviewed":
			return {
				kind: "Checked",
				what: did.tool,
				on: did.app,
				went: `${REVIEWED[did.state]}${did.why === "" ? "" : `: ${did.why}`}`,
			}
		case "OnMachine":
			return {
				kind: "On your computer",
				what: `${ON_MACHINE[did.kind]} ${did.what === "" ? "the list of files" : did.what}`,
				on: `${did.folder} on ${did.machine}`,
				went: `${WENT_THERE[did.state]}${did.why === null ? "" : `: ${did.why}`}`,
			}
	}
}

/** The reader's bots by name: as the lines' answer has them, retired ones too, once it is in. */
const botsIn = (reads: {
	readonly timeline: AsyncResult.AsyncResult<Timeline, unknown>
	readonly hosted: AsyncResult.AsyncResult<
		ReadonlyArray<{ readonly id: string; readonly name: string }>,
		unknown
	>
}) => {
	const answered = Option.getOrUndefined(stillOpen(reads.timeline))?.bots ?? []
	return answered.length > 0 ? answered : Option.getOrElse(stillOpen(reads.hosted), () => [])
}

/** What a read is narrowed to: a bot and a kind, each left out where it is all of them. */
const narrowedTo = (bot: string | null, kind: DidKind | null) => ({
	...(bot === null ? {} : { bot }),
	...(kind === null ? {} : { kind }),
})

const SaveActivity = AppCommand.make(
	"kira/SaveActivity",
	{ args: { name: Schema.String, as: FileKind, text: Schema.String } },
	({ name, as, text }) =>
		saveFile(`${name}.${as}`, as === "csv" ? "text/csv" : "application/json", text),
)

export const BotActivity = Html.component({
	name: "BotActivity",
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({
		/** the bot whose page this is of; null for every bot the reader has */
		id: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({
		/** one kind only, or all of them */
		kind: Schema.NullOr(DidKind),
		/** one of the reader's days only, or all of them */
		day: Schema.NullOr(IsoDate),
		take: Schema.Int,
		/** one bot only, or all of them, where the page is of all */
		bot: Schema.NullOr(Schema.String),
	}),
	message: ActivityMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
		// a teammate's bot: what it did is not for whoever it is shared with
		shared: { query: HostedBotsShared, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		timeline: {
			query: BotTimelineOf,
			args: ({ props, model }) => ({
				asked: {
					...narrowedTo(props.id ?? model.bot, model.kind),
					take: model.take,
					...(model.day === null ? {} : { span: spanOf(model.day) }),
				},
			}),
		},
	},
}).make({
	init: () => ({ kind: null, day: null, take: FIRST, bot: null }),
	head: ({ props, queries }) => {
		const bot = botsIn(queries).find((each) => each.id === props.id)
		return [
			Head.title(
				props.id === null
					? "What your bots did"
					: bot === undefined
						? "Activity"
						: `${bot.name} · Activity`,
			),
		]
	},
	update: ($, message) =>
		ActivityMessage.match(message, {
			ChoseKind: ({ kind }) => $.evolve({ kind, take: FIRST }),
			ChoseDay: ({ day }) => $.evolve({ day, take: FIRST }),
			ChoseBot: ({ bot }) => $.evolve({ bot, take: FIRST }),
			ClickedDownload: ({ as }) =>
				$.run(
					ReadTimeline.make({
						...narrowedTo($.props.id ?? $.model.bot, $.model.kind),
						over: $.model.day === null ? { days: FILE_DAYS } : spanOf($.model.day),
					}).pipe(
						Command.match({
							onSuccess: (did: ReadonlyArray<BotDid>) => ActivityMessage.ReadForFile({ as, did }),
							onFailure: (failure: typeof Failure.Type) =>
								ActivityMessage.FailedFile({ why: failureText(failure) }),
						}),
					),
				),
			ReadForFile: ({ as, did }) => {
				const context = contextOf($.queries)
				const names = new Map(botsIn($.queries).map((bot) => [bot.id, bot.name]))
				const lines = did.map((each) => ({
					at: new Date(each.at).toISOString(),
					bot: names.get(each.bot) ?? each.bot,
					...lineSaid(each, context),
				}))
				return $.run(
					SaveActivity.make({
						name: `Bot activity ${$.model.day ?? `last ${FILE_DAYS} days`}`,
						as,
						text:
							as === "json"
								? JSON.stringify(lines, null, "\t")
								: csvOf([
										["When", "Bot", "Kind", "What", "On", "How it went"],
										...lines.map(({ at, bot, kind, what, on, went }) => [
											at,
											bot,
											kind,
											what,
											on,
											went,
										]),
									]),
					}).pipe(Command.asNoop),
				)
			},
			FailedFile: ({ why }) =>
				$.send(
					ToastProvider,
					showToast({ id: "bot-activity:file", title: why, variant: "danger" }),
				),
			ClickedMore: () => $.evolve({ take: TIMELINE_MOST }),
			ClickedUndo: ({ seq }) =>
				$.run(
					UndoChange.make({ seq }).pipe(
						Command.match({
							onSuccess: () => ActivityMessage.Undid({ failed: null }),
							onFailure: (failure) => ActivityMessage.Undid({ failed: failureText(failure) }),
						}),
					),
				),
			ClickedPutBack: ({ act }) =>
				$.run(
					PutBackOnMachine.make({ act }).pipe(
						Command.match({
							onSuccess: () => ActivityMessage.AskedToPutBack({ failed: null }),
							onFailure: (failure) =>
								ActivityMessage.AskedToPutBack({ failed: failureText(failure) }),
						}),
					),
				),
			AskedToPutBack: ({ failed }) =>
				$.send(
					ToastProvider,
					showToast({
						id: "bot-activity:put-back",
						title: failed ?? "Your computer was asked to put it back. This list says how it went.",
						variant: failed === null ? "success" : "danger",
					}),
				),
			Undid: ({ failed }) =>
				$.send(
					ToastProvider,
					showToast({
						id: "bot-activity:undo",
						title: failed ?? "Put back.",
						variant: failed === null ? "success" : "danger",
					}),
				),
		}),
	view: keptDrawn((h, model) => {
		const now = nowOf(h)
		const { id } = h.props
		const bots = botsIn(h.queries)
		const one = id ?? model.bot
		const nameOf = (bot: string) => bots.find((each) => each.id === bot)?.name ?? "This bot"
		const name = one === null ? null : nameOf(one)
		const context = contextOf(h.queries)
		const link = (href: string, words: string) =>
			h.a.attrs({ href, ...sx(styles.link) }).children(words)

		const words = (did: BotDid) => {
			const { kind, what, on, went } = lineSaid(did, context)
			switch (did._tag) {
				case "Ran": {
					const href =
						did.place === null
							? null
							: did.place._tag === "Chat"
								? botChatHref(did.place.id, did.replySeq)
								: codeSessionHref(did.place.id)
					return [
						`${kind}: `,
						href === null ? what : link(href, what),
						did.origin !== undefined && [
							" · ",
							link(automationRunHref(did.origin.automation, did.origin.number), on),
						],
						` · ${went}`,
					]
				}
				case "Changed": {
					const href = did.line.home === null ? undefined : placeHref(context.prefix, did.line.home)
					return [what, on === "" ? "" : " · ", href === undefined ? on : link(href, on)]
				}
				case "Refused":
				case "Asked":
					return [`${kind}: ${what} · ${went}`]
				case "Reviewed":
					return [`${kind}: ${what} on ${on} · ${went}`]
				case "OnMachine":
					return [`${kind}: ${what} · ${on} · ${went}`]
			}
		}
		const lineView = (did: BotDid) => {
			const undone =
				did._tag === "Changed" && did.line.undoes === null && !did.line.standing && !did.line.fixed
			return h.li
				.key(did.id)
				.attrs(sx(part.line))
				.children(
					one === null &&
						h.span.attrs(sx(styles.whose)).children(link(hostedBotHref(did.bot), nameOf(did.bot))),
					h.span
						.attrs(sx(part.lineText, styles.words, undone && part.undone))
						.children(...words(did)),
					did._tag === "Changed" &&
						did.line.standing &&
						did.line.undo &&
						!lookingOf(h) &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({
								"aria-label": `Undo: ${changeSaid(did.line, context.issue, context.project, context.actors)}`,
								title: "Undo this change",
							})
							.on("click", ActivityMessage.ClickedUndo({ seq: did.line.seq }))
							.children("Undo"),
					did._tag === "OnMachine" &&
						did.undoable &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({
								"aria-label": `Undo: wrote ${did.what}`,
								title: "Have your computer put the file back as it was before",
							})
							.on("click", ActivityMessage.ClickedPutBack({ act: did.id }))
							.children("Undo"),
					h.span
						.attrs(sx(styles.time))
						.children(new Date(did.at).toLocaleTimeString(undefined, { timeStyle: "short" })),
				)
		}
		const timeline = Option.getOrUndefined(stillOpen(h.queries.timeline))
		// not read, and no bot of theirs: trying again would not change that
		if (
			id !== null &&
			timeline === undefined &&
			readFailed(h.queries.timeline) &&
			AsyncResult.isSuccess(h.queries.hosted) &&
			!AsyncResult.isInitial(h.queries.shared) &&
			!h.queries.hosted.value.some((bot) => bot.id === id)
		) {
			const theirs = Option.getOrElse(stillOpen(h.queries.shared), () => []).find(
				(bot) => bot.id === id,
			)
			return theirs === undefined
				? RetiredHome(h, { key: `retired:${id}`, props: { id, unstopped: 0 } })
				: Page(
						h,
						{
							trail: [
								{ label: "Your bots", href: botsYoursHref() },
								{ label: theirs.name, href: hostedBotHref(id) },
								{ label: "Activity" },
							],
						},
						BotTabs(h, id, "activity", false),
						PageColumn(
							h,
							{ style: part.body },
							h.p
								.attrs(sx(part.hint))
								.children(`Only the person ${theirs.name} belongs to can see what it did.`),
						),
					)
		}
		return Page(
			h,
			{
				trail: [
					{ label: "Your bots", href: botsYoursHref() },
					...(id === null ? [] : [{ label: nameOf(id), href: hostedBotHref(id) }]),
					{ label: "Activity" },
				],
			},
			id !== null && BotTabs(h, id, "activity", true),
			PageColumn(
				h,
				{ style: part.body },
				h.div.attrs(sx(styles.filters)).children(
					PillRow(h, {
						key: "kinds",
						label: "Kind",
						value: model.kind ?? EVERYTHING,
						options: KINDS.map(({ kind, label }) => ({ value: kind ?? EVERYTHING, label })),
						onChange: (value) =>
							ActivityMessage.ChoseKind({
								kind: KINDS.find((each) => each.kind === value)?.kind ?? null,
							}),
					}),
					h.div.attrs(sx(styles.day)).children(
						id === null &&
							bots.length > 1 &&
							h.div.attrs(sx(styles.which)).children(
								Select(h, { size: "sm" })
									.attrs({ "aria-label": "Bot" })
									.value(model.bot ?? "")
									.on("change", ({ value }) =>
										ActivityMessage.ChoseBot({ bot: value === "" ? null : value }),
									)
									.children(
										h.option.key("all").attrs({ value: "" }).children("Every bot"),
										bots.map((bot) =>
											h.option.key(bot.id).attrs({ value: bot.id }).children(bot.name),
										),
									),
							),
						DateField(h, {
							key: "day",
							props: { label: "Day", hideLabel: true, value: model.day },
							onEmit: {
								Committed: ({ value }) => ActivityMessage.ChoseDay({ day: value }),
								RequestedOpen: () => undefined,
							},
						}),
					),
				),
				timeline === undefined
					? loading(h, h.queries.timeline)
					: timeline.did.length === 0
						? h.p.attrs(sx(part.empty)).children(noneWords(name, model.kind, model.day))
						: daysOf(timeline.did).map((day) =>
								h.section
									.key(String(day.at))
									.attrs({ "aria-label": dayHeading(day.at, now), ...sx(part.group) })
									.children(
										h.h2.attrs(sx(styles.heading)).children(dayHeading(day.at, now)),
										h.ul.attrs(sx(part.list)).children(day.did.map(lineView)),
									),
							),
				timeline?.more === true &&
					(model.take < TIMELINE_MOST
						? Button(h, { size: "sm", emphasis: "outline" })
								.on("click", ActivityMessage.ClickedMore())
								.children("Show more")
						: h.p.attrs(sx(part.hint)).children("There is more. Pick a day to see it.")),
				(timeline?.did.length ?? 0) > 0 &&
					h.div.attrs(sx(styles.file)).children(
						h.p
							.attrs(sx(part.hint))
							.children(
								`Take these lines with you, for ${model.day === null ? `the last ${FILE_DAYS} days` : "that day"}. What was said, and what a bot did outside kira, is not in the file.`,
							),
						FILES.map(({ as, label }) =>
							Button(h, { size: "sm", emphasis: "outline" })
								.key(as)
								.on("click", ActivityMessage.ClickedDownload({ as }))
								.children(label),
						),
					),
			),
		)
	}),
})
