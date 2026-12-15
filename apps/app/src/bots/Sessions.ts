import { Option, Schema } from "effect"
import { dayWords } from "../Dates.ts"
import { nowOf, nowSource } from "../Now.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { actorsOf, Bots, HostedBots, HostedBotsShared, People, SessionsOf } from "../Kira.ts"
import { botSessionHref } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { BotFace } from "./Face.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { countsOf, facedBot, loading, part, sessionName } from "./parts.ts"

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
		const sessions = Option.getOrUndefined(AsyncResult.value(h.queries.sessions))
		// the bots whose faces their people chose: the reader's own and those shared with them
		const known = [
			...Option.getOrElse(AsyncResult.value(h.queries.hosted), () => []),
			...Option.getOrElse(AsyncResult.value(h.queries.shared), () => []),
		]
		return Page(
			h,
			{ trail: [{ label: "Sessions" }] },
			PageColumn(
				h,
				{ style: part.body },
				h.p
					.attrs(sx(part.lede))
					.children(
						"What each bot changed, a day at a time. Open one to see every change and put back any of them.",
					),
				sessions === undefined
					? loading(h, h.queries.sessions)
					: sessions.length === 0
						? h.p.attrs(sx(part.empty)).children("No bot has changed anything yet.")
						: h.ul.attrs(sx(part.list)).children(
								sessions.map((session) =>
									h.li.key(`${session.bot}:${session.day}`).children(
										h.a
											.attrs({
												href: botSessionHref(session.bot, session.day),
												...sx(part.row),
											})
											.children(
												BotFace(h, { bot: facedBot(session.bot, known), size: "sm" }),
												// not yet looked at since its last change: a dot, as the inbox marks what's new
												!session.reviewed &&
													h.span.attrs({
														"aria-label": "Not reviewed",
														title: "Not reviewed",
														...sx(part.unreviewed),
													}),
												h.div.attrs(sx(part.rowText)).children(
													h.span
														.attrs(sx(part.label))
														// the day of its last change where the reader is: its day on the board is
														// UTC's, and the address keeps that one
														.children(
															`${sessionName(session, actors)} · ${dayWords(session.last, now)}`,
														),
													h.span.attrs(sx(part.hint)).children(
														[
															countsOf(session),
															session.reviewed ? "reviewed" : null,
															// after this, what it wrote is marked as from outside
															session.readOutside === null
																? null
																: `read outside text (${session.readOutside})`,
														]
															.filter((part) => part !== null)
															.join(" · "),
													),
												),
											),
									),
								),
							),
			),
		)
	},
})
