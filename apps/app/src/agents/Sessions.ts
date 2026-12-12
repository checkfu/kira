import { Option, Schema } from "effect"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { actorsOf, Agents, People, SessionsOf } from "../Kira.ts"
import { agentSessionHref } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { countsOf, loading, part, sessionName } from "./parts.ts"

/** What each connected agent changed, a day at a time: each opens to its changes. */
export const Sessions = Html.component({
	name: "AgentSessions",
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		people: { query: People, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
		sessions: { query: SessionsOf, args: () => ({ take: 100 }) },
	},
}).make({
	init: () => ({}),
	head: () => [Head.title("Sessions")],
	update: ($) => $.model,
	view: (h) => {
		const actors = actorsOf(h.queries.people, h.queries.agents)
		const sessions = Option.getOrUndefined(AsyncResult.value(h.queries.sessions))
		return Page(
			h,
			{ trail: [{ label: "Sessions" }] },
			PageColumn(
				h,
				{ style: part.body },
				h.p
					.attrs(sx(part.lede))
					.children(
						"What each connected agent changed, a day at a time. Open one to see every change and put back any of them.",
					),
				sessions === undefined
					? loading(h, h.queries.sessions)
					: sessions.length === 0
						? h.p.attrs(sx(part.empty)).children("No agent has changed anything yet.")
						: h.ul.attrs(sx(part.list)).children(
								sessions.map((session) =>
									h.li.key(`${session.agent}:${session.day}`).children(
										h.a
											.attrs({
												href: agentSessionHref(session.agent, session.day),
												...sx(part.row),
											})
											.children(
												Avatar(
													h,
													{
														id: session.agent,
														name: session.client ?? "Agent",
														agent: true,
													},
													24,
												),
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
														.children(`${sessionName(session, actors)} · ${session.day}`),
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
