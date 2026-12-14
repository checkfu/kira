import * as stylex from "@stylexjs/stylex"
import type { TextEdit } from "@kira/board/Docs"
import { Effect, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { projectField } from "../fields.ts"
import {
	actorName,
	actorsOf,
	BotNames,
	Bots,
	DocEditsOf,
	EditDoc,
	People,
	Projects,
	projectsOf,
	ReadDocVersion,
	settledAs,
	UndoChange,
} from "../Kira.ts"
import { NONE, PropertyPickers } from "../PropertyPickers.ts"
import { record } from "../RecordPage.ts"
import { text } from "../text.stylex.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog, Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { compared, countsOf } from "@kira/board/VersionDiff"

// The side of a doc's page: where it sits (its project, changed here for a doc at the top; what
// it is under otherwise) and the edits of its text: who made each, the blocks it added and took
// out, what undid it. An edit is compared with the text before it or with the text now, reverted
// (its blocks nobody changed since are put back), or its version brought back. Bringing a
// version back is the text's business: this reads the version and says its text up.

const styles = stylex.create({
	// the side's parts lay out in the page's own column
	root: { display: "contents" },
	// one line of the side: what it is, then what it holds
	detail: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: 32,
		margin: 0,
		paddingInline: 8,
		fontSize: text.base,
	},
	detailLabel: { flexShrink: 0, width: 64, color: color.muted },
	detailValue: {
		minWidth: 0,
		margin: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	details: { margin: 0 },
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	none: { color: color.muted },
	versions: { display: "flex", flexDirection: "column", marginBlockStart: 16 },
	version: { display: "flex", alignItems: "center", gap: 8, minHeight: 32, paddingInline: 8 },
	versionWho: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: text.base,
		color: color.muted,
	},
	// the version's line is a button: pressed, it is compared with the text now
	versionButton: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		fontFamily: "inherit",
		textAlign: "start",
		cursor: "pointer",
		color: { default: color.muted, ":hover": color.fg },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		borderRadius: 4,
	},
	runs: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	run: { display: "flex", flexDirection: "column", gap: 6 },
	runLabel: { margin: 0, fontSize: text.base, color: color.muted },
	words: { margin: 0, fontSize: text.base, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
	gone: { color: color.muted, textDecorationLine: "line-through" },
	edit: { display: "flex", flexDirection: "column", paddingBlock: 4 },
	editNote: { paddingInline: 8, fontSize: text.base, color: color.muted },
	counts: {
		flexShrink: 0,
		fontSize: text.base,
		color: color.muted,
		fontVariantNumeric: "tabular-nums",
	},
	undone: { textDecorationLine: "line-through" },
	compareBody: { display: "flex", flexDirection: "column", gap: 12 },
})

/** What an edit was, in a few words: an undo, a version brought back, or undone since. */
const noteOf = (edit: TextEdit, edits: ReadonlyArray<TextEdit>): string | null => {
	if (edit.undoes !== null) {
		const undid = edits.find((each) => each.seq === edit.undoes)
		return undid?.undoes !== null && undid !== undefined ? "Put an edit back" : "Reverted an edit"
	}
	if (edit.restores !== null) {
		return `Brought back the version of ${shortWhenOf(edit.restores)}`
	}
	return edit.undone ? "Reverted since" : null
}

/** A revert taking back more blocks than this asks first; a smaller one is one press. */
export const FEW_BLOCKS = 3
/** How long "Put back" is offered after a revert: as long as a toast stays. */
export const PUT_BACK_FOR = 5000
/** What the side says after a revert that put everything back */

/** The length of the text a digest names: a digest ends in it ("…-12"). */
const lengthOf = (digest: string): number => Number(digest.slice(digest.lastIndexOf("-") + 1))

/**
 * Whether reverting an edit asks first: it takes back more than a few blocks, or it began on an
 * empty doc, so taking it back leaves the doc with nothing in it.
 */
export const revertAsks = (edit: TextEdit): boolean =>
	(edit.added ?? 0) > FEW_BLOCKS ||
	((edit.added ?? 0) > 0 && (edit.was === null || lengthOf(edit.was) <= 1))

const blocksText = (count: number) => `${count} ${count === 1 ? "block" : "blocks"}`

/** The blocks an edit added and took out, as "+2 −1"; nothing where a text isn't kept. */
const countsText = (edit: TextEdit): string =>
	edit.added === null || edit.removed === null ? "" : `+${edit.added} −${edit.removed}`

/** A time in the narrow side: the day and the hour, the year left to the full words on hover. */
const shortWhenOf = (at: number) =>
	new Date(at).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	})

const whenOf = (at: number) =>
	new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

export const DetailsMessage = UiSchema.TaggedEnum({
	OpenedPicker: {},
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedProject: { value: Schema.String },
	ClickedVersion: { digest: Schema.String },
	/** an edit's line was pressed: the texts before and after it are read, to compare */
	ClickedCompare: {
		seq: Schema.Int,
		was: Schema.NullOr(Schema.String),
		now: Schema.NullOr(Schema.String),
	},
	ReadCompare: {
		seq: Schema.Int,
		side: Schema.Literals(["before", "after"]),
		text: Schema.NullOr(Schema.String),
	},
	ChoseCompare: { mode: Schema.Literals(["edit", "now"]) },
	ClosedCompare: {},
	ClickedRevert: { seq: Schema.Int },
	/** the revert asked about is wanted after all, or not */
	ConfirmedRevert: {},
	CanceledRevert: {},
	Reverted: { seq: Schema.Int, left: Schema.NullOr(Schema.Int) },
	/** "Put back" was pressed: the revert just made is undone */
	ClickedPutBack: {},
	PutBack: { done: Schema.Boolean },
	/** the time to put a revert back is over */
	PutBackDue: { seq: Schema.Int },
	ReadVersion: { text: Schema.NullOr(Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** "Put back" goes, as long after a revert as a toast stays. */
export const PutBackDue = Command.make(
	"DocDetails.PutBackDue",
	{ args: { seq: Schema.Int } },
	({ seq }) =>
		Effect.sleep(`${PUT_BACK_FOR} millis`).pipe(Effect.as(DetailsMessage.PutBackDue({ seq }))),
)

/** What the page hears: the text of an earlier version, to put into the editor. */
export const DetailsEvents = UiSchema.TaggedEnum({ PickedVersion: { text: Schema.String } })

/**
 * One side of a comparison: its text is being read, there is none (the doc's first line has
 * nothing before it, which compares as empty), or it is read.
 */
const Side = Schema.Union([
	Schema.TaggedStruct("Unread", {}),
	Schema.TaggedStruct("None", {}),
	Schema.TaggedStruct("Read", { text: Schema.String }),
])
type Side = typeof Side.Type

const UNREAD: Side = { _tag: "Unread" }

/** A side's text to compare; null until it is read. */
const textOf = (side: Side): string | null => {
	switch (side._tag) {
		case "Unread": {
			return null
		}
		case "None": {
			return ""
		}
		case "Read": {
			return side.text
		}
	}
}

/**
 * What the side says under its lists, one thing at a time: nothing, why the last thing asked
 * did not happen, or what a revert did. The next thing said takes its place.
 */
const Flash = Schema.Union([
	Schema.TaggedStruct("Quiet", {}),
	Schema.TaggedStruct("Failed", { text: Schema.String }),
	// a revert happened: how many blocks changed since were left as they are, and the revert's own
	// line while it can still be put back (for a few seconds)
	Schema.TaggedStruct("Reverted", { left: Schema.Int, putBack: Schema.NullOr(Schema.Int) }),
])
type Flash = typeof Flash.Type

const QUIET: Flash = { _tag: "Quiet" }
const failed = (text: string): Flash => ({ _tag: "Failed", text })
/** What a revert says it did. */
const revertedText = (left: number): string =>
	left === 0
		? "Reverted."
		: `Reverted. ${blocksText(left)} changed since ${left === 1 ? "was" : "were"} left as ${left === 1 ? "it is" : "they are"}.`
/** A new ask takes down the last failure; what a revert said stays until something else is said. */
const withoutFailure = (flash: Flash): Flash => (flash._tag === "Failed" ? QUIET : flash)

export const Details = Html.component({
	name: "DocDetails",
	reads: { locale: localeSource },
	props: Schema.Struct({
		id: Schema.String,
		/** the digest of the text the doc has now: every kept version but this one is earlier */
		body: Schema.String,
		/** the text the doc has now, as the board has it: what a version is compared with */
		text: Schema.String,
		archived: Schema.Boolean,
		/** its project's name: its own at the top, its top's under a doc */
		project: Schema.NullOr(Schema.String),
		/** where that project opens */
		projectHref: Schema.NullOr(Schema.String),
		/** the project it names itself; a doc under something names none of its own */
		projectId: Schema.NullOr(Schema.String),
		/** at the top: under no issue and no doc, so its project can be changed here */
		top: Schema.Boolean,
		/** what it sits under, by name, and where that opens */
		under: Schema.NullOr(Schema.Struct({ label: Schema.String, href: Schema.String })),
		/** the text is on its way to the board, or waits on someone else's: no version comes back now */
		held: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** the project picker, while it is open: what was typed into it */
		picker: Schema.NullOr(Schema.Struct({ key: Schema.Literal("project"), query: Schema.String })),
		flash: Flash,
		/** The edit being compared: with the text before it, or its version with the text now. */
		compare: Schema.NullOr(
			Schema.Struct({
				seq: Schema.Int,
				mode: Schema.Literals(["edit", "now"]),
				/** the version before it, by digest: null for none, as before a doc's first line */
				was: Schema.NullOr(Schema.String),
				before: Side,
				after: Side,
			}),
		),
		/** the edit whose revert waits on a yes: it would take back a lot, or leave the doc empty */
		asking: Schema.NullOr(Schema.Int),
		/** the edit just reverted, while its revert can be put back with one press */
	}),
	message: DetailsMessage,
	events: DetailsEvents,
	queries: {
		projects: { query: Projects, args: () => ({}) },
		edits: { query: DocEditsOf, args: ({ props }) => ({ id: props.id }) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
	},
}).make({
	init: () => ({ picker: null, flash: QUIET, compare: null, asking: null }),
	update: ($, message) => {
		const revert = (seq: number) =>
			$.evolve({ flash: QUIET, compare: null, asking: null }).run(
				UndoChange.make({ seq }).pipe(
					Command.match({
						onSuccess: (undone) => DetailsMessage.Reverted({ seq, left: undone.left ?? 0 }),
						onFailure: () => DetailsMessage.Reverted({ seq, left: null }),
					}),
				),
			)
		return DetailsMessage.match(message, {
			OpenedPicker: () => $.evolve({ picker: { key: "project" as const, query: "" } }),
			ClosedPicker: () => $.evolve({ picker: null }),
			TypedQuery: ({ query }) =>
				$.model.picker === null ? $.model : $.evolve({ picker: { ...$.model.picker, query } }),
			PickedProject: ({ value }) => {
				const to = value === NONE ? null : value
				return to === $.props.projectId
					? $.evolve({ picker: null })
					: $.evolve({ picker: null, flash: withoutFailure }).run(
							EditDoc.make({
								id: $.props.id,
								field: "project",
								was: $.props.projectId,
								to,
							}).pipe(settledAs((reason) => DetailsMessage.Settled({ reason }))),
						)
			},
			// an earlier version comes back as a save of its text: one line of history, undone like any
			ClickedVersion: ({ digest }) =>
				$.props.held
					? $.model
					: $.evolve({ flash: withoutFailure, compare: null }).run(
							ReadDocVersion.make({ id: $.props.id, digest }).pipe(
								Command.match({
									onSuccess: (found) => DetailsMessage.ReadVersion({ text: found }),
									onFailure: () => DetailsMessage.ReadVersion({ text: null }),
								}),
							),
						),
			ReadVersion: ({ text: found }) =>
				found === null
					? $.evolve({ flash: failed("That version couldn't be read. Try again in a moment.") })
					: $.emit(DetailsEvents.PickedVersion({ text: found })),
			ClickedCompare: ({ seq, was, now }) => {
				const read = (side: "before" | "after", digest: string) =>
					ReadDocVersion.make({ id: $.props.id, digest }).pipe(
						Command.match({
							onSuccess: (found) => DetailsMessage.ReadCompare({ seq, side, text: found }),
							onFailure: () => DetailsMessage.ReadCompare({ seq, side, text: null }),
						}),
					)
				const opened = $.evolve({
					flash: QUIET,
					// with no version before it, the edit's is the doc's first, or long gone
					compare: {
						seq,
						mode: "edit" as const,
						was,
						before: was === null ? { _tag: "None" as const } : UNREAD,
						after: UNREAD,
					},
				})
				return now === null
					? $.evolve({ compare: null, flash: failed("That version isn't kept any more.") })
					: opened.run(read("after", now))
			},
			ReadCompare: ({ seq, side, text: found }) => {
				const compare = $.model.compare
				// an answer for an edit no longer asked about is dropped
				if (compare?.seq !== seq) {
					return $.model
				}
				if (found === null) {
					return $.evolve({
						compare: null,
						flash: failed("That version couldn't be read. Try again in a moment."),
					})
				}
				const next = $.evolve({
					compare: { ...compare, [side]: { _tag: "Read" as const, text: found } },
				})
				return side === "after" && compare.before._tag === "Unread" && compare.was !== null
					? next.run(
							ReadDocVersion.make({ id: $.props.id, digest: compare.was }).pipe(
								Command.match({
									onSuccess: (text) => DetailsMessage.ReadCompare({ seq, side: "before", text }),
									onFailure: () => DetailsMessage.ReadCompare({ seq, side: "before", text: null }),
								}),
							),
						)
					: next
			},
			ChoseCompare: ({ mode }) =>
				$.model.compare === null ? $.model : $.evolve({ compare: { ...$.model.compare, mode } }),
			// a revert is the undo of the edit's line: its blocks nobody changed since are put back
			// a revert that takes back a lot, or leaves the doc empty, asks first
			ClickedRevert: ({ seq }) => {
				const edit = AsyncResult.getOrElse($.queries.edits, () => []).find(
					(each) => each.seq === seq,
				)
				return edit !== undefined && revertAsks(edit)
					? $.evolve({ asking: seq, compare: null })
					: revert(seq)
			},
			ConfirmedRevert: () => ($.model.asking === null ? $.model : revert($.model.asking)),
			CanceledRevert: () => $.evolve({ asking: null }),
			Reverted: ({ seq, left }) =>
				left === null
					? $.evolve({
							flash: failed(
								"That edit couldn't be reverted: nothing it did still stands, or its text isn't kept.",
							),
						})
					: $.evolve({ flash: { _tag: "Reverted" as const, left, putBack: seq } }).run(
							PutBackDue.make({ seq }),
						),
			// the revert is a line of its own: undoing it puts the edit back
			ClickedPutBack: () => {
				const flash = $.model.flash
				const reverted = flash._tag === "Reverted" ? flash.putBack : null
				const line =
					reverted === null
						? undefined
						: AsyncResult.getOrElse($.queries.edits, () => []).find(
								(each) => each.undoes === reverted && !each.undone,
							)
				return line === undefined
					? $.evolve({ flash: failed("That revert couldn't be put back.") })
					: $.evolve({ flash: QUIET }).run(
							UndoChange.make({ seq: line.seq }).pipe(
								Command.match({
									onSuccess: () => DetailsMessage.PutBack({ done: true }),
									onFailure: () => DetailsMessage.PutBack({ done: false }),
								}),
							),
						)
			},
			PutBack: ({ done }) =>
				done
					? $.model
					: $.evolve({
							flash: failed("That revert couldn't be put back: the text has changed since."),
						}),
			PutBackDue: ({ seq }) =>
				// a revert that left nothing behind goes with its button; what was left as it is stays said
				$.evolve({
					flash: (flash) =>
						flash._tag !== "Reverted" || flash.putBack !== seq
							? flash
							: flash.left === 0
								? QUIET
								: { ...flash, putBack: null },
				}),
			ClosedCompare: () => $.evolve({ compare: null }),
			Settled: ({ reason }) =>
				$.evolve({ flash: reason === null ? withoutFailure : failed(reason) }),
		})
	},
	view: (h, model) => {
		const props = h.props
		const projects = projectsOf(h.queries.projects)
		const edits = AsyncResult.getOrElse(h.queries.edits, () => [])
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const whoOf = (edit: TextEdit) => actorName(actors, edit)
		const asked = edits.find((edit) => edit.seq === model.asking)
		/** One line of the side: a link to what it names, or the words for none. */
		const detail = (
			label: string,
			to: { readonly label: string; readonly href: string } | null,
			none: string,
		) =>
			h.div
				.attrs(sx(styles.detail))
				.children(
					h.dt.attrs(sx(styles.detailLabel)).children(label),
					to === null
						? h.dd.attrs(sx(styles.detailValue, styles.none)).children(none)
						: h.dd
								.attrs(sx(styles.detailValue))
								.children(
									h.a
										.attrs({ href: to.href, title: to.label, ...sx(styles.link) })
										.children(to.label),
								),
				)
		const side = [
			// at the top a doc names its own project, changed here as an issue's is; under an issue or
			// a doc it shows the project of what it sits under, and that
			props.top
				? PropertyPickers(h, {
						rows: [
							{
								key: "project" as const,
								field: projectField(
									projects.filter((project) => !project.archived || project.id === props.projectId),
								),
								value: props.projectId ?? "",
								empty: "No project",
								unset: { _tag: "Icon" as const, name: "target" as const },
							},
						],
						state: props.archived ? null : model.picker,
						messages: {
							opened: () =>
								props.archived ? DetailsMessage.ClosedPicker() : DetailsMessage.OpenedPicker(),
							closed: DetailsMessage.ClosedPicker(),
							typed: (query) => DetailsMessage.TypedQuery({ query }),
							picked: (value) => DetailsMessage.PickedProject({ value }),
						},
						look: "rows",
					})
				: h.dl
						.attrs(sx(styles.details))
						.children(
							detail(
								"Project",
								props.project === null || props.projectHref === null
									? null
									: { label: props.project, href: props.projectHref },
								"No project",
							),
							detail("Parent", props.under, "None"),
						),
			edits.length > 0 &&
				h.section.attrs({ "aria-label": "Edits", ...sx(styles.versions) }).children(
					h.h2.attrs(sx(record.sideLabel)).children("Edits"),
					edits.map((edit) => {
						const note = noteOf(edit, edits)
						const counts = countsText(edit)
						return h.div
							.key(String(edit.seq))
							.attrs(sx(styles.edit))
							.children(
								h.div.attrs(sx(styles.version)).children(
									h.button
										.attrs({
											type: "button",
											title: `${whoOf(edit)} · ${whenOf(edit.at)}: compare`,
											...sx(styles.versionWho, styles.versionButton, edit.undone && styles.undone),
										})
										.on(
											"click",
											DetailsMessage.ClickedCompare({
												seq: edit.seq,
												was: edit.was,
												now: edit.now,
											}),
										)
										.children(`${shortWhenOf(edit.at)} · ${whoOf(edit)}`),
									counts !== "" && h.span.attrs(sx(styles.counts)).children(counts),
									!props.archived &&
										!edit.undone &&
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({
												"aria-label": `Revert the edit by ${whoOf(edit)} at ${shortWhenOf(edit.at)}`,
												title: "Put back what this edit changed, where nobody has changed it since",
											})
											.on("click", DetailsMessage.ClickedRevert({ seq: edit.seq }))
											.children("Revert"),
								),
								note !== null && h.div.attrs(sx(styles.editNote)).children(note),
							)
					}),
				),
		]
		// one edit, block by block: against the text before it, or its version against the text now
		const compare = model.compare
		const chosen = edits.find((edit) => edit.seq === compare?.seq)
		const before = compare === null ? null : textOf(compare.before)
		const after = compare === null ? null : textOf(compare.after)
		const pair =
			compare === null || after === null
				? null
				: compare.mode === "edit"
					? before === null
						? null
						: { then: before, now: after }
					: { then: after, now: props.text }
		const runs = pair === null ? [] : compared(pair.then, pair.now)
		const counts = countsOf(runs)
		// what the dialog brings back: the text before the edit, or the edit's own version
		const bringing =
			chosen === undefined ? null : compare?.mode === "edit" ? chosen.was : chosen.now
		const bringable = !props.archived && bringing !== null && bringing !== props.body
		const comparison = Dialog(h, {
			key: "compare",
			open: compare !== null,
			onOpenChange: (open) => (open ? undefined : DetailsMessage.ClosedCompare()),
			title: chosen === undefined ? "Edit" : `${whenOf(chosen.at)} · ${whoOf(chosen)}`,
			description:
				pair === null
					? "Reading the versions…"
					: counts.then + counts.now === 0
						? compare?.mode === "edit"
							? "It changed no block."
							: "Its version is the same as the text now."
						: compare?.mode === "edit"
							? `It added ${counts.now} and took out ${counts.then}.`
							: `Against the text now: ${counts.then} only in its version, ${counts.now} added since.`,
			size: "lg",
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.compareBody)).children(
					SegmentedControl(h, {
						key: "mode",
						label: "Compare",
						size: "sm",
						value: compare?.mode ?? "edit",
						options: [
							{ value: "edit", label: "This edit" },
							{ value: "now", label: "Against now" },
						],
						onChange: (value) =>
							DetailsMessage.ChoseCompare({ mode: value === "now" ? "now" : "edit" }),
					}),
					h.ol.attrs(sx(styles.runs)).children(
						runs.map((run, at) =>
							h.li
								.key(String(at))
								.attrs(sx(styles.run))
								.children(
									h.p
										.attrs(sx(styles.runLabel))
										.children(
											run.kind === "same"
												? `${run.blocks.length} ${run.blocks.length === 1 ? "block" : "blocks"} the same`
												: run.kind === "then"
													? compare?.mode === "edit"
														? "Taken out"
														: "Only in its version"
													: compare?.mode === "edit"
														? "Added"
														: "Added since",
										),
									run.kind !== "same" &&
										run.blocks.map((words, i) =>
											h.p
												.key(String(i))
												.attrs(
													sx(
														styles.words,
														(compare?.mode === "edit" ? run.kind === "then" : run.kind === "now") &&
															styles.gone,
													),
												)
												.children(words),
										),
								),
						),
					),
				),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", DetailsMessage.ClosedCompare())
					.children("Close"),
				bringable &&
					Button(h, { size: "sm" })
						.attrs(props.held ? { disabled: "" } : {})
						.on("click", DetailsMessage.ClickedVersion({ digest: bringing ?? "" }))
						.children(
							compare?.mode === "edit" ? "Bring back the text before it" : "Bring back its version",
						),
			],
		})
		return h.div.attrs(sx(styles.root)).children(
			...side,
			model.flash._tag === "Failed" && InlineNotice(h, { tone: "danger", text: model.flash.text }),
			model.flash._tag === "Reverted" &&
				InlineNotice(h, {
					tone: "info",
					text: revertedText(model.flash.left),
					...(model.flash.putBack === null
						? {}
						: {
								action: Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", DetailsMessage.ClickedPutBack())
									.children("Put back"),
							}),
				}),
			comparison,
			// in the page only while it asks: the compare dialog stays the side's one dialog otherwise
			asked !== undefined &&
				ConfirmDialog(h, {
					key: "revert",
					open: true,
					title: `Take back ${blocksText(asked.added ?? 0)} by ${whoOf(asked)} from ${shortWhenOf(asked.at)}?`,
					description:
						asked.was === null || lengthOf(asked.was) <= 1
							? "The doc is left empty. You can put it back afterwards."
							: "Blocks changed since stay as they are. You can put it back afterwards.",
					confirmLabel: "Revert",
					onCancel: DetailsMessage.CanceledRevert(),
					onConfirm: DetailsMessage.ConfirmedRevert(),
				}),
		)
	},
})
