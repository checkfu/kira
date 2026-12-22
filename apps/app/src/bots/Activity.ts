import type { ApprovalState } from "@kira/board/Approvals"
import { DidKind, TIMELINE_MOST } from "@kira/board/BotTimeline"
import type { BotDid } from "@kira/board/BotTimeline"
import { REFUSALS } from "@kira/board/Refused"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { keptDrawn } from "../Drawn.ts"
import type { Described } from "../ActivityFeed.ts"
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
	People,
	peopleOf,
	prefixShown,
	Projects,
	projectsOf,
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
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { commandSaid } from "./CallWords.ts"
import { changeSaid, homeName } from "./Changes.ts"
import { loading, part } from "./parts.ts"
import { BotTabs } from "./Tabs.ts"

// Everything one bot did, a day at a time, the newest first: what started it and how that went, each
// change it made with its Undo, what kira refused it, and what it asked a yes for. For its person
// alone; what every bot changed is under Sessions, and every refusal under Refused.

const ActivityMessage = UiSchema.TaggedEnum({
	ChoseKind: { kind: Schema.NullOr(DidKind) },
	ChoseDay: { day: Schema.NullOr(IsoDate) },
	ClickedMore: {},
	ClickedUndo: { seq: Schema.Int },
	Undid: { failed: Schema.NullOr(Schema.String) },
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
	day: { display: "flex", alignItems: "center", gap: 4, marginInlineStart: "auto" },
	heading: { margin: 0, marginBlockEnd: 6, fontSize: font.sm, fontWeight: 600, color: color.fg },
	words: { overflowWrap: "anywhere", paddingBlock: 4 },
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	time: { flexShrink: 0, whiteSpace: "nowrap", color: color.faint },
})

/** How many lines the page opens with; Show more asks for the most one read gives. */
const FIRST = 100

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
	stopped: "stopped short: it needed a yes or reached a limit",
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

/** What the list says when it holds nothing, by what it was narrowed to. */
const noneWords = (name: string, kind: DidKind | null, day: IsoDate | null) => {
	const when = day === null ? "yet" : "that day"
	switch (kind) {
		case null:
			return `${name} hasn't done anything ${when}.`
		case "runs":
			return `No task, watch, automation, mention, issue or handoff has started ${name} ${when}.`
		case "changes":
			return `${name} hasn't changed anything ${when}.`
		case "refused":
			return `Nothing ${name} tried was refused ${when}.`
		case "asked":
			return `${name} hasn't asked for a yes ${when}.`
	}
}

export const BotActivity = Html.component({
	name: "BotActivity",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** one kind only, or all of them */
		kind: Schema.NullOr(DidKind),
		/** one of the reader's days only, or all of them */
		day: Schema.NullOr(IsoDate),
		take: Schema.Int,
	}),
	message: ActivityMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		timeline: {
			query: BotTimelineOf,
			args: ({ props, model }) => ({
				asked: {
					bot: props.id,
					take: model.take,
					...(model.kind === null ? {} : { kind: model.kind }),
					...(model.day === null ? {} : { span: spanOf(model.day) }),
				},
			}),
		},
	},
}).make({
	init: () => ({ kind: null, day: null, take: FIRST }),
	head: ({ props, queries }) => {
		const bot = Option.getOrElse(AsyncResult.value(queries.hosted), () => []).find(
			(each) => each.id === props.id,
		)
		return [Head.title(bot === undefined ? "Activity" : `${bot.name} · Activity`)]
	},
	update: ($, message) =>
		ActivityMessage.match(message, {
			ChoseKind: ({ kind }) => $.evolve({ kind, take: FIRST }),
			ChoseDay: ({ day }) => $.evolve({ day, take: FIRST }),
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
		const people = peopleOf(h.queries.people)
		const actors = actorsOf(h.queries.people, h.queries.bots)
		const prefix = prefixShown(h.queries.me)
		const name =
			Option.getOrElse(AsyncResult.value(h.queries.hosted), () => []).find(
				(each) => each.id === h.props.id,
			)?.name ?? "This bot"
		const issue: Described = {
			what: "issue",
			fields: listFields(people, projectsOf(h.queries.projects), botsOf(h.queries.bots)),
		}
		const project: Described = { what: "project", fields: projectFields(people) }
		const link = (href: string, words: string) =>
			h.a.attrs({ href, ...sx(styles.link) }).children(words)

		const words = (did: BotDid) => {
			switch (did._tag) {
				case "Ran": {
					const href =
						did.place === null
							? null
							: did.place._tag === "Chat"
								? botChatHref(did.place.id, did.replySeq)
								: codeSessionHref(did.place.id)
					return [
						`${CAUSES[did.cause]}: `,
						href === null ? did.title : link(href, did.title),
						did.origin !== undefined && [
							" · ",
							link(
								automationRunHref(did.origin.automation, did.origin.number),
								`Run #${did.origin.number}`,
							),
						],
						` · ${RAN[did.state]}${did.why === null ? "" : `: ${did.why}`}`,
					]
				}
				case "Changed": {
					const { line } = did
					// a line of its own here, with nobody named before it: it begins as a sentence does
					const said = capital(changeSaid(line, issue, project, actors))
					const href = line.home === null ? undefined : placeHref(prefix, line.home)
					return [
						line.undoes === null ? said : `${said}, undoing an earlier change`,
						line.home === null ? (line.gone ? " · erased since" : "") : " · ",
						line.home === null
							? null
							: href === undefined
								? homeName(line.home, prefix)
								: link(href, homeName(line.home, prefix)),
					]
				}
				case "Refused":
					return [`Refused: ${commandSaid(did.command)} · ${REFUSALS[did.refused]}`]
				case "Asked":
					return [`Asked for a yes: ${commandSaid(did.command)} · ${ASKED[did.state]}`]
			}
		}
		const lineView = (did: BotDid) => {
			const undone =
				did._tag === "Changed" && did.line.undoes === null && !did.line.standing && !did.line.fixed
			return h.li
				.key(did.id)
				.attrs(sx(part.line))
				.children(
					h.span
						.attrs(sx(part.lineText, styles.words, undone && part.undone))
						.children(...words(did)),
					did._tag === "Changed" &&
						did.line.standing &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({
								"aria-label": `Undo: ${changeSaid(did.line, issue, project, actors)}`,
								title: "Undo this change",
							})
							.on("click", ActivityMessage.ClickedUndo({ seq: did.line.seq }))
							.children("Undo"),
					h.span
						.attrs(sx(styles.time))
						.children(new Date(did.at).toLocaleTimeString(undefined, { timeStyle: "short" })),
				)
		}
		const timeline = Option.getOrUndefined(AsyncResult.value(h.queries.timeline))
		return Page(
			h,
			{
				trail: [
					{ label: "Your bots", href: botsYoursHref() },
					{ label: name, href: hostedBotHref(h.props.id) },
					{ label: "Activity" },
				],
			},
			BotTabs(h, h.props.id, "activity"),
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
			),
		)
	}),
})
