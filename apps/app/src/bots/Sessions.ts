import type { Session } from "@kira/board/Sessions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { dayWords } from "../Dates.ts"
import { LIST_ROW } from "../Density.ts"
import { nowOf, nowSource } from "../Now.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import {
	actorsOf,
	Bots,
	HostedBots,
	HostedBotsShared,
	NOT_LOADED,
	People,
	readFailed,
	SessionsOf,
} from "../Kira.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { botSessionHref } from "../routes.ts"
import { Page } from "../ui/uicontext/components/AppFrame.ts"
import type { Item, Property } from "../ui/uicontext/components/domain/Record.ts"
import { RecordList } from "../ui/uicontext/components/RecordList.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, signal } from "../ui/uicontext/components/tokens.stylex.ts"
import { faceOf } from "./Face.ts"
import type { Faced } from "./Face.ts"
import { facedBot, sessionName } from "./parts.ts"

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

const REVIEWED = "Reviewed"
const NOT_REVIEWED = "Not reviewed"

/** The list's fields: each bot shown by its face, and whether its day was looked at, by a mark. */
const fieldsOf = (
	bots: ReadonlyArray<{ readonly bot: Faced; readonly name: string }>,
): ReadonlyArray<Property> => [
	{
		key: "bot",
		label: "Bot",
		kind: "select",
		readOnly: "The bot that made the changes",
		options: bots.map(({ bot, name }) => ({
			value: bot.id,
			label: name,
			glyph: { _tag: "Face" as const, persona: faceOf(bot) },
		})),
	},
	{ key: "day", label: "Day", kind: "text", readOnly: "When it last changed something that day" },
	{ key: "changes", label: "Changes", kind: "text", readOnly: "How many changes it made" },
	{ key: "standing", label: "Standing", kind: "text", readOnly: "How many still stand" },
	{
		key: "reviewed",
		label: "Reviewed",
		kind: "select",
		readOnly: "Whether its changes were looked at since its last one",
		options: [
			{
				value: REVIEWED,
				label: REVIEWED,
				glyph: { _tag: "Ring", color: signal.success, progress: 1, mark: "check", label: REVIEWED },
			},
			// not yet looked at since its last change: a dot, as the inbox marks what's new
			{ value: NOT_REVIEWED, label: NOT_REVIEWED, glyph: { _tag: "Swatch", color: color.accent } },
		],
	},
	{
		key: "outside",
		label: "Read outside",
		kind: "text",
		readOnly:
			"What it read from outside the team: after it, what it wrote is marked as from outside",
	},
]

/** "1 change", "2 changes". */
export const changesWords = (session: Pick<Session, "changes">) =>
	session.changes === 1 ? "1 change" : `${session.changes} changes`

/** What still stands of them: "all kept", "1 undone", "all undone". */
export const standingWords = (session: Pick<Session, "changes" | "standing">) => {
	const undone = session.changes - session.standing
	return undone === 0
		? session.changes === 1
			? "kept"
			: "all kept"
		: session.standing === 0 && session.changes > 1
			? "all undone"
			: `${undone} undone`
}

/**
 * A bot's day as a row: who it was for, then when it last changed something there (where the
 * reader is: its day on the board is UTC's, and the address keeps that one).
 */
export const sessionRow = (session: Session, title: string, now: number | null): Item => ({
	id: `${session.bot}:${session.day}`,
	title,
	href: botSessionHref(session.bot, session.day),
	values: {
		bot: session.bot,
		day: dayWords(session.last, now),
		changes: changesWords(session),
		standing: standingWords(session),
		reviewed: session.reviewed ? REVIEWED : NOT_REVIEWED,
		outside: session.readOutside ?? "",
	},
})

/** What each bot changed, a day at a time: each opens to its changes. */
export const Sessions = Html.component({
	name: "BotSessions",
	model: Schema.Struct({}),
	message: Schema.Never,
	reads: { locale: localeSource, now: nowSource },
	queries: {
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		sessions: { query: SessionsOf, args: () => ({ take: 100 }) },
		hosted: { query: HostedBots, args: () => ({}) },
		shared: { query: HostedBotsShared, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	head: () => [Head.title("Sessions")],
	update: ($) => $.model,
	view: (h) => {
		const actors = actorsOf(h.queries.people, h.queries.bots)
		const now = nowOf(h)
		const sessions = Option.getOrElse(AsyncResult.value(h.queries.sessions), () => [])
		// the bots whose faces their people chose: the reader's own and those shared with them
		const known = [
			...Option.getOrElse(AsyncResult.value(h.queries.hosted), () => []),
			...Option.getOrElse(AsyncResult.value(h.queries.shared), () => []),
		]
		// each bot once, by the name its sessions carry
		const bots = [...new Set(sessions.map((session) => session.bot))].map((id) => ({
			bot: facedBot(id, known),
			name: sessions.find((session) => session.bot === id)?.client ?? "A bot",
		}))
		const failed = readFailed(h.queries.sessions)
		return Page(
			h,
			{ trail: [{ label: "Sessions" }] },
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Bots' sessions",
						heads: "Session",
						records: sessions.map((session) =>
							sessionRow(session, sessionName(session, actors), now),
						),
						loading: AsyncResult.isInitial(h.queries.sessions),
						fields: fieldsOf(bots),
						columns: [
							// its face before who it worked for
							{ key: "bot", at: "start", iconOnly: true },
							{ key: "day", trail: true },
							{ key: "changes" },
							{ key: "standing" },
							// the column's name is over its mark: wide enough for "Reviewed", not cut to "Re…"
							{ key: "reviewed", iconOnly: true, headed: true, width: 84 },
							{ key: "outside", wide: true },
						],
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "session", other: "sessions" },
						empty: failed
							? { title: "Couldn't load the sessions", hint: NOT_LOADED, art: "statuses" }
							: {
									title: "No bot has changed anything yet",
									hint: "What each bot changes shows here, a day at a time. Open one to see every change and put back any of them.",
									art: "statuses",
								},
					},
					slots: {
						empty: failed
							? NotLoaded(h, { key: "not-loaded", props: { what: "the sessions" } })
							: null,
					},
				}),
			),
		)
	},
})
