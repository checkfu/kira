import { Compare } from "./Compare.ts"
import type { Undone } from "@kira/board/Api"
import type { AgentEdit } from "@kira/board/Designs"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Bots, CanvasAgentEdits, failureText, People, SeeAgentEdits, UndoChange } from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { peopleOf } from "../kira/Selectors.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { shortWhen, side } from "./SideRows.ts"

// What bots changed on a canvas, for a person to look over: each edit says which bot, for whom,
// what it did to the layers and when, and can be undone as any line of history is. Once looked
// over, the person marks them seen and they leave the list; an edit made after stays.

const AgentEditsMessage = UiSchema.TaggedEnum({
	Compare: { seq: Schema.optional(Schema.Int) },
	ClickedUndo: { seq: Schema.Int },
	ClickedSeen: { at: Schema.Int },
	Settled: { error: Schema.NullOr(Schema.String), left: Schema.NullOr(Schema.Int) },
})

/**
 * What was last asked of the board from here, an undo or a mark seen: nothing out, one out, or
 * the last one refused and why. A new ask clears the refusal.
 */
export const Ask = UiSchema.TaggedEnum({
	Idle: {},
	Busy: {},
	Failed: { error: Schema.String },
})

type Ask = typeof Ask.Type

const busy = (ask: Ask) => ask._tag === "Busy"

/** The state a new ask moves to, or null when one is already out: it is dropped. */
export const begun = (ask: Ask): Ask | null => (busy(ask) ? null : Ask.Busy())

/** The state an ask's answer moves to: nothing out, or refused and why. */
export const ended = (error: string | null): Ask =>
	error === null ? Ask.Idle() : Ask.Failed({ error })

const styles = stylex.create({
	section: { display: "flex", flexDirection: "column", gap: 4 },
	headed: { display: "flex", alignItems: "center", justifyContent: "space-between" },
	/** what can be done stands under the words, in line with them */
	edit: { flexWrap: "wrap", gap: 0, paddingBlock: 4 },
	/** what an Undo takes back is read whole before it is pressed, on as many lines as it needs */
	words: { flexBasis: "100%", overflowWrap: "anywhere" },
	/** out by a ghost button's own padding, so its word starts where the lines above do */
	acts: { display: "flex", alignItems: "center", marginInlineStart: -8 },
})

const failed = (failure: typeof Failure.Type) =>
	AgentEditsMessage.Settled({ error: failureText(failure), left: null })
const seen = Command.match({
	onSuccess: () => AgentEditsMessage.Settled({ error: null, left: null }),
	onFailure: failed,
})
const undone = Command.match({
	onSuccess: ({ left }: typeof Undone.Type) =>
		AgentEditsMessage.Settled({ error: null, left: left ?? null }),
	onFailure: failed,
})

/** What an undo left as it was, because someone changed it since: said, never taken quietly. */
const leftAloneWords = (left: number | null) =>
	left === null || left === 0
		? null
		: left === 1
			? "1 part was changed since, and was left as it is."
			: `${left} parts were changed since, and were left as they are.`

export const AgentEdits = Html.component({
	name: "AgentEdits",
	props: Schema.Struct({
		/** the design file */
		id: Schema.String,
		/** the canvas can't be changed here: nothing is offered to undo */
		locked: Schema.Boolean,
	}),
	model: Schema.Struct({
		comparing: Schema.optional(Schema.Int),
		ask: Ask,
		left: Schema.NullOr(Schema.Int),
	}),
	message: AgentEditsMessage,
	queries: {
		edits: { query: CanvasAgentEdits, args: ({ props }) => ({ id: props.id }) },
		bots: { query: Bots, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ ask: Ask.Idle(), left: null }),
	update: ($, message) =>
		AgentEditsMessage.match(message, {
			// one ask at a time: a press while one is out is dropped
			Compare: ({ seq }) => $.evolve({ comparing: seq }),
			ClickedUndo: ({ seq }) => {
				const ask = begun($.model.ask)
				return ask === null
					? $.model
					: $.evolve({ ask, left: null }).run(UndoChange.make({ seq }).pipe(undone))
			},
			ClickedSeen: ({ at }) => {
				const ask = begun($.model.ask)
				return ask === null
					? $.model
					: $.evolve({ ask, left: null }).run(SeeAgentEdits.make({ id: $.props.id, at }).pipe(seen))
			},
			Settled: ({ error, left }) => $.evolve({ ask: ended(error), left }),
		}),
	view: (h, model) => {
		const edits = Option.getOrElse(
			AsyncResult.value(h.queries.edits),
			(): ReadonlyArray<AgentEdit> => [],
		)
		if (edits.length === 0) {
			return h.div.attrs({ hidden: "" })
		}
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const people = peopleOf(h.queries.people)
		const botName = (id: string) => bots.find((bot) => bot.id === id)?.client ?? "A bot"
		const personName = (email: string) =>
			people.find((person) => person.email === email)?.name ?? email
		const who = (edit: AgentEdit) =>
			edit.for === null ? botName(edit.bot) : `${botName(edit.bot)} for ${personName(edit.for)}`
		const newest = edits[0]?.at ?? 0
		return h.section.attrs({ "aria-label": "Changed by bots", ...sx(styles.section) }).children(
			h.div.attrs(sx(styles.headed)).children(
				h.h2.attrs(sx(side.heading)).children("Changed by bots"),
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ disabled: busy(model.ask) ? "" : undefined })
					.on("click", AgentEditsMessage.ClickedSeen({ at: newest }))
					.children("Mark seen"),
			),
			Ask.match(model.ask, {
				Idle: () => h.div.attrs({ hidden: "" }),
				Busy: () => h.div.attrs({ hidden: "" }),
				Failed: ({ error }) => InlineNotice(h, { tone: "danger", text: error }),
			}),
			((words) =>
				words === null
					? h.div.attrs({ hidden: "" })
					: InlineNotice(h, { tone: "warning", text: words }))(leftAloneWords(model.left)),
			model.comparing !== undefined &&
				Compare(h, {
					key: "compare",
					props: { id: h.props.id, target: { _tag: "Agent", seq: model.comparing } },
					onEmit: () => AgentEditsMessage.Compare({}),
				}),
			h.ul.attrs(sx(side.list)).children(
				edits.map((edit) =>
					h.li
						.key(String(edit.seq))
						.attrs({
							title: `${edit.what} · ${who(edit)} · ${new Date(edit.at).toLocaleString()}`,
							...sx(side.row, styles.edit),
						})
						.children(
							h.span.attrs(sx(styles.words)).children(edit.what),
							h.span
								.attrs(sx(side.rowBy, styles.words))
								.children(`${who(edit)} · ${shortWhen(edit.at)}`),
							h.div.attrs(sx(styles.acts)).children(
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", AgentEditsMessage.Compare({ seq: edit.seq }))
									.children("Compare"),
								edit.undone
									? h.span.attrs(sx(side.rowEnd)).children("Undone")
									: h.props.locked
										? h.span.attrs({ hidden: "" })
										: Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({
													"aria-label": `Undo ${edit.what}, ${shortWhen(edit.at)}`,
													disabled: busy(model.ask) ? "" : undefined,
												})
												.on("click", AgentEditsMessage.ClickedUndo({ seq: edit.seq }))
												.children("Undo"),
							),
						),
				),
			),
		)
	},
})
