import { Status, SubIssue } from "@kira/board/Issues"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { issueFields } from "../fields.ts"
import { issueKey } from "../Issue.ts"
import { EditIssue, FileIssue, ReorderIssue, settledAs } from "../kira.ts"
import { QuietAction, quiet } from "../QuietRow.ts"
import { issueHref } from "../routes.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { Avatar, GlyphView } from "../ui/uicontext/components/Glyph.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { RecordKey } from "../ui/uicontext/components/RecordMarks.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"

// An issue's sub-issues, and the field that adds one. The part keeps what is being typed and
// files the new issue itself; the page gives it the sub-issues it has read.

const SubIssuesMessage = UiSchema.TaggedEnum({
	ClickedAdd: {},
	Typed: { title: Schema.String },
	Submitted: {},
	Closed: {},
	/** the filing of `title` has its answer: kept, or why not */
	Settled: { title: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** a status picked in a row's menu */
	PickedStatus: { id: Schema.String, number: Schema.Int, was: Status, to: Schema.String },
	/** a row dropped on another: before it, or after it when dropped on its lower half */
	Dropped: { id: Schema.String, on: Schema.String, after: Schema.Boolean },
	/** Alt and an arrow on a row: it goes a place up or down among its siblings */
	Moved: { id: Schema.String, by: Schema.Literals([1, -1]) },
	/** a change made from a row has its answer: done, or why not */
	Changed: { reason: Schema.NullOr(Schema.String) },
})

const Field = Html.ref("SubIssues.field", "input")

/** What a row being dragged carries: its issue's id. */
export const SUB_DRAG = "application/x-kira-sub-issue"

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 6, fontSize: font.base },
	head: { display: "flex", gap: 8, alignItems: "center", fontSize: font.base },
	name: { margin: 0, fontSize: font.base, fontWeight: 500 },
	progress: { color: color.muted, fontWeight: 400 },
	row: { display: "flex", alignItems: "center", gap: 8 },
	facts: { display: "flex", alignItems: "center", gap: 6, marginLeft: "auto" },
	grow: { flexGrow: 1 },
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	title: { fontSize: font.sm, fontWeight: 500 },
})

const glyphOf = (key: string, value: string) =>
	issueFields.find((f) => f.key === key)?.options?.find((o) => o.value === value)?.glyph

/**
 * An issue's sub-issues and how many are done. With none it is one small control; the field
 * that adds one opens when asked, and stays open to add the next.
 */
/** Why a sub-issue was not filed, naming it: said when its title could not go back in the field. */
export const notFiled = (reason: string, title: string): string => `${reason} Not added: ${title}`

export const SubIssues = Html.component({
	name: "SubIssues",
	props: Schema.Struct({
		/** the workspace's prefix, for the sub-issues' keys */
		prefix: Schema.String,
		/** the issue they are under */
		parent: Schema.String,
		/** an archived issue takes no new ones */
		archived: Schema.Boolean,
		subIssues: Schema.Array(SubIssue),
	}),
	model: Schema.Struct({
		/** the title being typed into the field for a new sub-issue; null while that field is shut */
		typing: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: SubIssuesMessage,
}).make({
	init: () => ({ typing: null, error: null }),
	update: ($, message) =>
		SubIssuesMessage.match(message, {
			// the field takes the caret each time it opens: the next keys are the title
			ClickedAdd: () =>
				$.evolve({ typing: (typing) => typing ?? "" }).run(
					HtmlCommand.focus(Field, () => Component.noop),
				),
			Typed: ({ title }) => ($.model.typing === null ? $.model : $.evolve({ typing: title })),
			Submitted: () => {
				const title = ($.model.typing ?? "").trim()
				return title === ""
					? $.model
					: // it stays open, empty, for the next one
						$.evolve({ typing: "", error: null }).run(
							FileIssue.make({ issue: { title, parent: $.props.parent } }).pipe(
								settledAs((reason) => SubIssuesMessage.Settled({ title, reason })),
							),
						)
			},
			Closed: () => $.evolve({ typing: null }),
			PickedStatus: ({ id, number, was, to }) => {
				const status = Schema.decodeUnknownOption(Status)(to)
				return status._tag === "None" || status.value === was
					? $.model
					: $.evolve({ error: null }).run(
							EditIssue.make({ id, number, field: "status", was, to: status.value }).pipe(
								settledAs((reason) => SubIssuesMessage.Changed({ reason })),
							),
						)
			},
			// up: before the one above it; down: before the one two places down, or last when there is none.
			// At an end already, nothing moves.
			Moved: ({ id, by }) => {
				const list = $.props.subIssues
				const at = list.findIndex((sub) => sub.id === id)
				const target = at + by
				if (at < 0 || target < 0 || target >= list.length) {
					return $.model
				}
				const before = by === -1 ? (list[target]?.id ?? null) : (list[target + 1]?.id ?? null)
				return $.evolve({ error: null }).run(
					ReorderIssue.make({ id, before, under: $.props.parent }).pipe(
						settledAs((reason) => SubIssuesMessage.Changed({ reason })),
					),
				)
			},
			Dropped: ({ id, on, after }) => {
				const list = $.props.subIssues
				const at = list.findIndex((sub) => sub.id === on)
				if (at < 0 || id === on) {
					return $.model
				}
				const before = after ? (list[at + 1]?.id ?? null) : on
				return before === id
					? $.model
					: $.evolve({ error: null }).run(
							ReorderIssue.make({ id, before, under: $.props.parent }).pipe(
								settledAs((reason) => SubIssuesMessage.Changed({ reason })),
							),
						)
			},
			Changed: ({ reason }) => $.evolve({ error: reason }),
			// not filed: the title is back in the field, to send again. A next title already being
			// typed is left alone, and the line names the one that was not filed
			Settled: ({ title, reason }) => {
				if (reason === null) {
					return $.evolve({ error: null })
				}
				const next = ($.model.typing ?? "").trim()
				return next === ""
					? $.evolve({ typing: title, error: reason })
					: $.evolve({ error: notFiled(reason, title) })
			},
		}),
	view: (h, model) => {
		const { prefix, archived, subIssues } = h.props
		const adding = model.typing !== null
		const done = subIssues.filter((sub) => sub.status === "done").length
		if (subIssues.length === 0 && !adding) {
			return h.section
				.attrs({ "aria-label": "Sub-issues", ...sx(quiet.small) })
				.children(
					!archived &&
						Button(h, { size: "sm", emphasis: "ghost", style: quiet.control })
							.on("click", SubIssuesMessage.ClickedAdd())
							.children(FrameIcon(h, "plus"), "Add sub-issues"),
				)
		}
		return h.section.attrs({ "aria-label": "Sub-issues", ...sx(styles.root, quiet.full) }).children(
			// the heading names the part alone: the count and the control sit beside it
			h.div
				.attrs(sx(styles.head))
				.children(
					h.h2.attrs(sx(styles.name)).children("Sub-issues"),
					subIssues.length > 0 &&
						h.span.attrs(sx(styles.progress)).children(`${done} of ${subIssues.length} done`),
					!archived &&
						!adding &&
						QuietAction(h, { label: "Add sub-issue", icon: "plus" }).on(
							"click",
							SubIssuesMessage.ClickedAdd(),
						),
				),
			...subIssues.map((sub) => {
				const glyph = glyphOf("status", sub.status)
				const statuses = issueFields.find((f) => f.key === "status")?.options ?? []
				const urgency = sub.priority === "none" ? undefined : glyphOf("priority", sub.priority)
				const row = h.div.key(sub.id).attrs(sx(styles.row))
				return (
					archived
						? row
						: row
								.draggable({ [SUB_DRAG]: sub.id })
								.dropTarget({ accepts: [SUB_DRAG], dropEffect: "move" })
								.on("drop", ({ data, y, height }) =>
									data[SUB_DRAG] === undefined
										? undefined
										: SubIssuesMessage.Dropped({
												id: data[SUB_DRAG],
												on: sub.id,
												after: y > height / 2,
											}),
								)
				).children(
					glyph === undefined
						? null
						: archived
							? GlyphView(h, glyph, 14)
							: Menu(h, {
									key: `status:${sub.id}`,
									props: {
										label: statuses.find((o) => o.value === sub.status)?.label ?? sub.status,
										names: "Status",
										iconOnly: true,
										glyph,
										emphasis: "ghost",
										size: "xs",
										closeOnPick: true,
										entries: [
											{
												_tag: "Radio",
												group: "status",
												value: sub.status,
												options: statuses.map((option) => ({
													value: option.value,
													label: option.label,
													...(option.glyph === undefined ? {} : { glyph: option.glyph }),
												})),
											},
										],
									},
									onEmit: only({
										RequestedPickRadio: ({ value }) =>
											SubIssuesMessage.PickedStatus({
												id: sub.id,
												number: sub.number,
												was: sub.status,
												to: value,
											}),
									}),
								}),
					h.a
						.attrs({ href: issueHref(prefix, sub), ...sx(styles.link) })
						// Alt and an arrow move the row among its siblings; the focus stays on it
						.on("keydown", ({ key, alt }) =>
							alt && (key === "ArrowUp" || key === "ArrowDown")
								? SubIssuesMessage.Moved({ id: sub.id, by: key === "ArrowUp" ? -1 : 1 })
								: undefined,
						)
						.children(
							RecordKey(h, issueKey(prefix, sub)),
							" ",
							h.span.attrs(sx(styles.title)).children(sub.title),
						),
					h.span
						.attrs(sx(styles.facts))
						.children(
							urgency === undefined ? null : GlyphView(h, urgency, 14),
							sub.assigneeName === null
								? null
								: Avatar(h, { id: sub.assigneeName, name: sub.assigneeName }, 16),
						),
				)
			}),
			!archived &&
				adding &&
				h.form
					.attrs(sx(styles.row))
					.on("submit", SubIssuesMessage.Submitted(), { preventDefault: true })
					.children(
						Input(h, { style: styles.grow })
							.ref(Field)
							.attrs({
								name: "subIssue",
								"aria-label": "New sub-issue",
								placeholder: "Sub-issue title, then Enter",
							})
							.value(model.typing ?? "")
							.on("input", ({ value }) => SubIssuesMessage.Typed({ title: value }))
							.on("keydown", ({ key }) =>
								key === "Escape" ? SubIssuesMessage.Closed() : undefined,
							),
					),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
		)
	},
})
