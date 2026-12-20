import { withoutNote } from "@kira/board/Body"
import type { Hunk, Suggestion } from "@kira/board/Suggestions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
	AcceptHunk,
	actorName,
	actorsOf,
	BotNames,
	Bots,
	DocSuggestions,
	People,
	RejectHunk,
} from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { failureText } from "../kira/Selectors.ts"
import { ReadMarkdown } from "../ReadMarkdown.ts"
import { record } from "../RecordPage.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"

// What was suggested for a doc and is not all decided: each suggestion with who made it and
// why, and each of its changes with the block as it read and as it would read. A person takes
// a change or leaves it. Taking one is that person's own edit of the doc, so it is undone like
// any edit; the change stays marked as taken.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 12, marginBlockStart: 16 },
	// on the line of the side's labels
	one: { display: "flex", flexDirection: "column", gap: 8, paddingInline: 8 },
	who: { margin: 0, fontSize: font.base, color: color.muted },
	summary: { margin: 0, fontSize: font.base },
	hunks: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	hunk: {
		display: "flex",
		flexDirection: "column",
		gap: 6,
		padding: 8,
		borderRadius: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	label: { margin: 0, fontSize: font.base, color: color.muted },
	words: { margin: 0, fontSize: font.base, overflowWrap: "anywhere" },
	was: { color: color.muted, textDecorationLine: "line-through" },
	actions: { display: "flex", gap: 6, flexWrap: "wrap" },
})

/** Why taking a change did not go through: its block reads otherwise now, or is gone. */
const Trouble = Schema.Struct({
	suggestion: Schema.String,
	i: Schema.Int,
	kind: Schema.Literals(["changed", "gone", "other"]),
	words: Schema.String,
})

const SuggestionsMessage = UiSchema.TaggedEnum({
	ClickedAccept: { suggestion: Schema.String, i: Schema.Int, force: Schema.Boolean },
	ClickedReject: { suggestion: Schema.String, i: Schema.Int },
	Settled: { trouble: Schema.NullOr(Trouble) },
})

/** A change's words without the notes of its block, unless those are all it changes. */
const saidOf = (hunk: Hunk, words: string): string =>
	hunk.was !== null &&
	hunk.markdown !== null &&
	withoutNote(hunk.was) === withoutNote(hunk.markdown)
		? words
		: withoutNote(words)

/** A suggestion brings no picture of its own: a picture in its words is a link until it is taken. */
const NO_PICTURES: ReadonlySet<string> = new Set()

const ACTIONS = { replace: "Rewrite", insert: "Add", delete: "Remove" } as const

export const Suggestions = Html.component({
	name: "DocSuggestions",
	props: Schema.Struct({ doc: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({ trouble: Schema.NullOr(Trouble) }),
	message: SuggestionsMessage,
	queries: {
		suggestions: { query: DocSuggestions, args: ({ props }) => ({ doc: props.doc }) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
	},
}).make({
	init: () => ({ trouble: null }),
	update: ($, message) =>
		SuggestionsMessage.match(message, {
			ClickedAccept: ({ suggestion, i, force }) =>
				$.evolve({ trouble: null }).run(
					AcceptHunk.make({ doc: $.props.doc, suggestion, i, force }).pipe(
						Command.match({
							onSuccess: () => SuggestionsMessage.Settled({ trouble: null }),
							onFailure: (failure: typeof Failure.Type) =>
								SuggestionsMessage.Settled({
									trouble: {
										suggestion,
										i,
										kind:
											failure._tag !== "Refused"
												? "other"
												: failure.tag === "Changed"
													? "changed"
													: failure.tag === "NotFound"
														? "gone"
														: "other",
										words: failureText(failure),
									},
								}),
						}),
					),
				),
			ClickedReject: ({ suggestion, i }) =>
				$.evolve({ trouble: null }).run(
					RejectHunk.make({ doc: $.props.doc, suggestion, i }).pipe(
						Command.match({
							onSuccess: () => SuggestionsMessage.Settled({ trouble: null }),
							onFailure: (failure: typeof Failure.Type) =>
								SuggestionsMessage.Settled({
									trouble: { suggestion, i, kind: "other", words: failureText(failure) },
								}),
						}),
					),
				),
			Settled: ({ trouble }) => $.evolve({ trouble }),
		}),
	view: (h, model) => {
		const all: ReadonlyArray<Suggestion> = Option.getOrElse(
			AsyncResult.value(h.queries.suggestions),
			() => [],
		)
		const open = all.filter((each) => each.state === "open")
		if (open.length === 0) {
			// nothing waiting: the side shows no part for it
			return h.div.attrs({ hidden: "" })
		}
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const hunkView = (suggestion: Suggestion, hunk: Hunk) => {
			const trouble =
				model.trouble?.suggestion === suggestion.id && model.trouble.i === hunk.i
					? model.trouble
					: null
			const press = (force: boolean) =>
				SuggestionsMessage.ClickedAccept({ suggestion: suggestion.id, i: hunk.i, force })
			return h.li
				.key(`${suggestion.id}:${hunk.i}`)
				.attrs({
					"aria-label": `Change ${hunk.i + 1} of ${suggestion.hunks.length}`,
					...sx(styles.hunk),
				})
				.children(
					h.p
						.attrs(sx(styles.label))
						.children(
							`${ACTIONS[hunk.action]} · ${hunk.i + 1} of ${suggestion.hunks.length}`,
							hunk.state === "accepted" && " · Accepted",
							hunk.state === "rejected" && " · Rejected",
						),
					hunk.was !== null &&
						h.div.attrs(sx(styles.words, styles.was)).children(
							ReadMarkdown(h, {
								id: `${suggestion.id}-${hunk.i}-was`,
								label: "As it reads now",
								text: saidOf(hunk, hunk.was),
								pictures: NO_PICTURES,
							}),
						),
					hunk.markdown !== null &&
						h.div.attrs(sx(styles.words)).children(
							ReadMarkdown(h, {
								id: `${suggestion.id}-${hunk.i}-now`,
								label: "As it would read",
								text: saidOf(hunk, hunk.markdown),
								pictures: NO_PICTURES,
							}),
						),
					trouble !== null &&
						InlineNotice(h, {
							tone: "danger",
							text:
								trouble.kind === "changed"
									? "This block changed since it was suggested."
									: trouble.kind === "gone"
										? "Its block is gone, so it can only be rejected."
										: trouble.words,
						}),
					hunk.state === "open" &&
						!h.props.archived &&
						h.div.attrs(sx(styles.actions)).children(
							trouble?.kind === "changed"
								? Button(h, { size: "sm" }).on("click", press(true)).children("Accept anyway")
								: trouble?.kind !== "gone" &&
										Button(h, { size: "sm" }).on("click", press(false)).children("Accept"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.on(
									"click",
									SuggestionsMessage.ClickedReject({ suggestion: suggestion.id, i: hunk.i }),
								)
								.children("Reject"),
						),
				)
		}
		return h.section.attrs({ "aria-label": "Suggestions", ...sx(styles.root) }).children(
			h.h2.attrs(sx(record.sideLabel)).children("Suggestions"),
			open.map((suggestion) =>
				h.div
					.key(suggestion.id)
					.attrs(sx(styles.one))
					.children(
						h.p
							.attrs(sx(styles.who))
							.children(
								`${actorName(actors, { by: suggestion.by, for: suggestion.author, kind: suggestion.author === null ? "person" : "agent" })} suggests`,
							),
						h.p.attrs(sx(styles.summary)).children(suggestion.summary),
						h.ul
							.attrs(sx(styles.hunks))
							.children(suggestion.hunks.map((hunk) => hunkView(suggestion, hunk))),
					),
			),
		)
	},
})
