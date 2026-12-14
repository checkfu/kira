import type { RefusalNoted } from "@kira/board/Refusals"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { REFUSALS } from "@kira/board/Refused"
import { Option, Schema } from "effect"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { ago } from "../Dates.ts"
import { actorName, actorsOf, Bots, People, RefusalsOf } from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { commandSaid } from "./CallWords.ts"
import { loading, part } from "./parts.ts"

/** The commands that did nothing, newest first: who sent each and why it was refused. */
export const Refused = Html.component({
	name: "BotRefusals",
	// the shell's clock: this screen says how long ago things were
	reads: { locale: localeSource, now: nowSource },
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		refusals: { query: RefusalsOf, args: () => ({ take: 100 }) },
	},
}).make({
	init: () => ({}),
	head: () => [Head.title("Refused")],
	update: ($) => $.model,
	view: (h) => {
		const now = nowOf(h)
		const actors = actorsOf(h.queries.people, h.queries.bots)
		const lines = Option.getOrUndefined(AsyncResult.value(h.queries.refusals))
		// "Ada", or "Ada via Claude" when a bot sent it for her
		const whoOf = (line: RefusalNoted) => actorName(actors, line)
		return Page(
			h,
			{ trail: [{ label: "Refused" }] },
			PageColumn(
				h,
				{ style: part.body },
				h.p
					.attrs(sx(part.lede))
					.children(
						"Commands that did nothing, newest first: what each one tried, why it was refused and who sent it. What a command was sent with is never kept.",
					),
				lines === undefined
					? loading(h, h.queries.refusals)
					: lines.length === 0
						? h.p.attrs(sx(part.empty)).children("Nothing has been refused.")
						: h.ul.attrs(sx(part.list)).children(
								lines.map((line) =>
									h.li
										.key(String(line.seq))
										.attrs(sx(part.row))
										.children(
											h.div.attrs(sx(part.rowText)).children(
												// what was tried first: the reason alone is the same for many commands
												h.span.attrs(sx(part.label)).children(commandSaid(line.command)),
												h.span
													.attrs(sx(part.hint))
													.children(
														`${REFUSALS[line.refused]} · ${whoOf(line)} · ${ago(line.at, now)}`,
													),
											),
										),
								),
							),
			),
		)
	},
})
