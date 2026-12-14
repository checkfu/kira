import type { RefusalNoted } from "@kira/board/Refusals"
import * as stylex from "@stylexjs/stylex"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { REFUSALS } from "@kira/board/Refused"
import { Schema } from "effect"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { ageOf } from "../Code.ts"
import { LIST_ROW } from "../Density.ts"
import { actorName, actorsOf, Bots, NOT_LOADED, People, readFailed, RefusalsOf } from "../Kira.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { nowOf, nowSource } from "../Now.ts"
import { Page } from "../ui/uicontext/components/AppFrame.ts"
import type { Item, Property } from "../ui/uicontext/components/domain/Record.ts"
import { RecordList } from "../ui/uicontext/components/RecordList.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { commandSaid } from "./CallWords.ts"

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

const FIELDS: ReadonlyArray<Property> = [
	{ key: "by", label: "Sent by", kind: "text", readOnly: "Who sent the command" },
	{ key: "at", label: "When", kind: "text", readOnly: "When it was refused" },
]

/**
 * A refusal as a row: what was tried, then why it was refused, as an issue's row has its title
 * and then its note. What a command was sent with is never kept.
 */
const itemOf = (line: RefusalNoted, by: string, now: number | null): Item => ({
	id: String(line.seq),
	title: commandSaid(line.command),
	note: REFUSALS[line.refused],
	values: { by, at: ageOf(line.at, now) },
})

/** The commands that did nothing, newest first: what each tried, why it was refused, who sent it. */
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
		const failed = readFailed(h.queries.refusals)
		return Page(
			h,
			{ trail: [{ label: "Refused" }] },
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Refused commands",
						heads: "Command",
						// "Ada", or "Ada via Claude" when a bot sent it for her
						records: AsyncResult.getOrElse(h.queries.refusals, () => []).map((line) =>
							itemOf(line, actorName(actors, line), now),
						),
						loading: AsyncResult.isInitial(h.queries.refusals),
						fields: FIELDS,
						// on a phone when ends the second line, after the reason and who sent it
						columns: [{ key: "by" }, { key: "at", trail: true }],
						barFields: false,
						noPeekButton: true,
						// why it was refused is the point of the page: on a phone too
						noteOnPhone: true,
						selectable: false,
						noun: { one: "refused command", other: "refused commands" },
						empty: failed
							? { title: "Couldn't load what was refused", hint: NOT_LOADED, art: "statuses" }
							: {
									title: "Nothing has been refused",
									hint: "A command that did nothing shows here: what it tried, why it was refused and who sent it. What it was sent with is never kept.",
									art: "statuses",
								},
					},
					slots: {
						empty: failed
							? NotLoaded(h, { key: "not-loaded", props: { what: "what was refused" } })
							: null,
					},
				}),
			),
		)
	},
})
