import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import * as stylex from "@stylexjs/stylex"
import { MilestoneName, placeBefore } from "@kira/board/Milestones"
import { CreateMilestone, EditMilestone, MilestonesOf, settledAs } from "./Kira.ts"
import type { MilestoneListed } from "./Kira.ts"
import { dayFromIso, dayToIso } from "./Dates.ts"
import { lostWordsToast } from "./LostWords.ts"
import { projectIssuesHref } from "./routes.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { DateField } from "./ui/uicontext/components/DateField.ts"
import { dragSort, dragSortAttrs } from "./ui/uicontext/components/DragSort.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { Grip } from "./ui/uicontext/components/Grip.ts"
import { sx, visuallyHidden } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, stroke } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { onToastAction, showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { stillOpen } from "./StillOpen.ts"

// A project's milestones, a short list on its page: each with how far along it is (its issues
// done, of all in it), a name to rename, the day it is meant to be done by, and Delete. A new one
// goes last; its handle, dragged or with the up and down arrow keys, moves it among them. Deleting only takes it off the project and its issues; Undo brings it back whole.

const MilestonesMessage = UiSchema.TaggedEnum({
	TypedNew: { name: Schema.String },
	SubmittedNew: {},
	SettledNew: { reason: Schema.NullOr(Schema.String) },
	/** a name typed over a milestone's: kept as typed until it is sent */
	TypedName: { id: Schema.String, name: Schema.String, was: Schema.String },
	LeftName: { id: Schema.String },
	Renamed: { id: Schema.String, name: Schema.String, reason: Schema.NullOr(Schema.String) },
	ChangedTarget: { id: Schema.String, value: Schema.NullOr(Schema.String) },
	/** put before another of them, or last (null): a drop, or an arrow key on its handle */
	Moved: { id: Schema.String, before: Schema.NullOr(Schema.String) },
	ClickedDelete: { id: Schema.String },
	Deleted: { id: Schema.String, name: Schema.String, reason: Schema.NullOr(Schema.String) },
	UndoneDelete: { id: Schema.String },
	Saved: { reason: Schema.NullOr(Schema.String) },
})

const isName = Schema.is(MilestoneName)

const UNDO_DELETE = "milestone:undo-delete"

/** The notice of a milestone just deleted, with Undo to bring it back with its issues. */
const deletedToast = (id: string, name: string) =>
	showToast({
		id: `milestone-deleted:${id}`,
		title: `Deleted the milestone ${name}`,
		variant: "success",
		action: { label: "Undo", event: UNDO_DELETE, detail: [id] },
	})

/** Each milestone's handle, by its id: a move puts the focus back on it. */
const Handle = Html.ref("ProjectMilestones.handle", "button")

const MilestoneDrag = dragSort("ProjectMilestones.Drag", (event) =>
	event.phase === "drop"
		? MilestonesMessage.Moved({ id: event.item, before: event.before })
		: undefined,
)

const fillWidth = stylex.create({
	at: (percent: number) => ({ width: `${percent}%` }),
})

// a list too narrow for a milestone on one line: its name and Delete are the first, how far along
// it is and its day the second
const NARROW = "@container milestones (max-width: 519px)"

const styles = stylex.create({
	box: {
		containerName: "milestones",
		containerType: "inline-size",
		display: "flex",
		flexDirection: "column",
		gap: 10,
		padding: 16,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	head: {
		display: "flex",
		alignItems: "baseline",
		justifyContent: "space-between",
		fontSize: font.base,
	},
	title: { margin: 0, fontSize: font.base, fontWeight: 500, color: color.fg },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 6,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: {
		display: "flex",
		flexWrap: { default: "nowrap", [NARROW]: "wrap" },
		alignItems: "center",
		gap: 8,
		minHeight: 32,
		paddingBlockEnd: { default: 0, [NARROW]: 8 },
	},
	handle: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: { default: 20, "@media (pointer: coarse)": 32 },
		height: { default: 28, "@media (pointer: coarse)": 44 },
		marginInlineStart: -4,
		marginInlineEnd: -4,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.faint,
		cursor: "grab",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	grip: { width: 14, height: 14 },
	mark: {
		display: "flex",
		flexShrink: 0,
		flexGrow: { default: 0, [NARROW]: 1 },
		order: { default: 0, [NARROW]: 1 },
		width: 56,
		height: 6,
		borderRadius: 3,
		overflow: "hidden",
		backgroundColor: color.hover,
	},
	filled: { height: "100%", borderRadius: 3, backgroundColor: color.accent },
	name: {
		display: "flex",
		flexGrow: 1,
		// wide enough on a narrow line that only Delete fits beside it
		flexBasis: { default: "auto", [NARROW]: "calc(100% - 140px)" },
		flexShrink: 1,
		minWidth: 0,
	},
	countLink: {
		textDecoration: { default: "none", ":hover": "underline" },
	},
	count: {
		flexShrink: 0,
		order: { default: 0, [NARROW]: 1 },
		width: { default: 64, [NARROW]: "auto" },
		color: color.muted,
		fontSize: font.base,
		textAlign: "end",
	},
	day: { display: "flex", flexShrink: 0, order: { default: 0, [NARROW]: 1 } },
	form: { display: "flex", gap: 8, alignItems: "center" },
	empty: { margin: 0, color: color.muted, fontSize: font.base },
})

/** How far along a milestone is, as a share of its issues, whole percent. */
const percentOf = (milestone: Pick<MilestoneListed, "issues" | "done">) =>
	milestone.issues === 0 ? 0 : Math.round((milestone.done / milestone.issues) * 100)

/** A name that was not taken is back in its field, unless another is typed there by now. */
const backInField = (model: { readonly draft: string; readonly sending: string | null }) => ({
	draft: model.draft === "" ? (model.sending ?? "") : model.draft,
	sending: null,
})

export const ProjectMilestones = Html.component({
	name: "ProjectMilestones",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({
		/** the new milestone's name, until it is kept */
		draft: Schema.String,
		/** the name of the new one on its way */
		sending: Schema.NullOr(Schema.String),
		/** names typed over milestones', by id, until they are sent */
		names: Schema.Record(Schema.String, Schema.Struct({ was: Schema.String, name: Schema.String })),
		error: Schema.NullOr(Schema.String),
		/** where the last one moved now stands, said to a screen reader; "" before any is */
		said: Schema.String,
	}),
	message: MilestonesMessage,
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, ...backInField(model) }),
	queries: {
		milestones: { query: MilestonesOf, args: ({ props }) => ({ project: props.project }) },
	},
}).make({
	init: () => ({ draft: "", sending: null, names: {}, error: null, said: "" }),
	subscriptions: () => [
		onToastAction(UNDO_DELETE, ([id]) =>
			id === undefined || id === "" ? undefined : MilestonesMessage.UndoneDelete({ id }),
		),
	],
	update: ($, message) => {
		const milestones = Option.getOrElse(
			stillOpen($.queries.milestones),
			(): ReadonlyArray<MilestoneListed> => [],
		)
		const saved = settledAs((reason) => MilestonesMessage.Saved({ reason }))
		return MilestonesMessage.match(message, {
			TypedNew: ({ name }) => $.evolve({ draft: name }),
			SubmittedNew: () => {
				const name = $.model.draft.trim()
				if ($.model.sending !== null) {
					return $.model
				}
				if (!isName(name)) {
					return $.evolve({ error: "A milestone's name is 1 to 80 characters." })
				}
				return $.evolve({ draft: "", sending: name, error: null }).run(
					CreateMilestone.make({ project: $.props.project, name }).pipe(
						settledAs((reason) => MilestonesMessage.SettledNew({ reason })),
					),
				)
			},
			SettledNew: ({ reason }) =>
				reason === null
					? $.evolve({ sending: null, error: null })
					: $.evolve({ ...backInField($.model), error: reason }),
			TypedName: ({ id, name, was }) =>
				$.evolve({
					names: (names) => ({ ...names, [id]: { name, was: names[id]?.was ?? was } }),
				}),
			LeftName: ({ id }) => {
				const milestone = milestones.find((each) => each.id === id)
				const typed = $.model.names[id]
				const { [id]: _, ...rest } = $.model.names
				if (milestone === undefined || typed === undefined) {
					return $.evolve({ names: rest })
				}
				const name = typed.name.trim()
				if (name === typed.was || name === milestone.name) {
					return $.evolve({ names: rest })
				}
				if (!isName(name)) {
					return $.evolve({ names: rest, error: "A milestone's name is 1 to 80 characters." })
				}
				return $.evolve({ names: rest, error: null }).run(
					EditMilestone.make({ id, field: "name", was: typed.was, to: name }).pipe(
						settledAs((reason) => MilestonesMessage.Renamed({ id, name, reason })),
					),
				)
			},
			Renamed: ({ id, name, reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							lostWordsToast({
								id: `milestone:${id}:name`,
								what: "the milestone name",
								words: name,
								reason,
							}),
						),
			ChangedTarget: ({ id, value }) => {
				const milestone = milestones.find((each) => each.id === id)
				const to = value === null ? null : dayFromIso(value)
				return milestone === undefined || to === milestone.target
					? $.model
					: $.evolve({ error: null }).run(
							EditMilestone.make({ id, field: "target", was: milestone.target, to }).pipe(saved),
						)
			},
			Moved: ({ id, before }) => {
				const milestone = milestones.find((each) => each.id === id)
				const to = placeBefore(milestones, id, before)
				if (milestone === undefined || to === undefined) {
					return $.model
				}
				const others = milestones.filter((each) => each.id !== id)
				const at = before === null ? others.length : others.findIndex((each) => each.id === before)
				return $.evolve({
					error: null,
					said: `${milestone.name} is now ${at + 1} of ${milestones.length}`,
				}).run(
					EditMilestone.make({ id, field: "position", was: milestone.position, to }).pipe(saved),
					HtmlCommand.Focus.make({ ref: Handle.at(id) }).pipe(Command.asNoop),
				)
			},
			ClickedDelete: ({ id }) => {
				const milestone = milestones.find((each) => each.id === id)
				return milestone === undefined
					? $.model
					: $.evolve({ error: null }).run(
							EditMilestone.make({ id, field: "archived", was: false, to: true }).pipe(
								settledAs((reason) =>
									MilestonesMessage.Deleted({ id, name: milestone.name, reason }),
								),
							),
						)
			},
			Deleted: ({ id, name, reason }) =>
				reason === null
					? $.evolve({ error: null }).send(ToastProvider, deletedToast(id, name))
					: $.evolve({ error: reason, said: "" }),
			UndoneDelete: ({ id }) =>
				$.evolve({ error: null }).run(
					EditMilestone.make({ id, field: "archived", was: true, to: false }).pipe(saved),
				),
			// one that could not be kept is back where it was: nothing to say of its place
			Saved: ({ reason }) =>
				reason === null ? $.evolve({ error: null }) : $.evolve({ error: reason, said: "" }),
		})
	},
	view: (h, model) => {
		const milestones = Option.getOrElse(
			stillOpen(h.queries.milestones),
			(): ReadonlyArray<MilestoneListed> => [],
		)
		return h.section
			.attrs({ "aria-labelledby": "milestones-heading", ...sx(styles.box) })
			.onMount(MilestoneDrag({}))
			.children(
				h.div
					.attrs(sx(styles.head))
					.children(
						h.h2.attrs({ id: "milestones-heading", ...sx(styles.title) }).children("Milestones"),
					),
				AsyncResult.isFailure(h.queries.milestones)
					? NotLoaded(h, { key: "not-loaded", props: { what: "the milestones" } })
					: milestones.length === 0
						? h.p.attrs(sx(styles.empty)).children("No milestones yet.")
						: h.ul.attrs({ ...dragSortAttrs.zone("milestones"), ...sx(styles.list) }).children(
								...milestones.map((milestone, at) =>
									h.li
										.key(milestone.id)
										.attrs({
											role: "group",
											"aria-label": milestone.name,
											...dragSortAttrs.item(milestone.id),
											...sx(styles.row),
										})
										.children(
											h.button
												.ref(Handle.at(milestone.id))
												.attrs({
													type: "button",
													"aria-label": `Move ${milestone.name}`,
													title: "Drag to move, or press the up and down arrow keys",
													"data-drag-grip": "",
													...sx(styles.handle),
												})
												.on(
													"keydown",
													({ key, shift, ctrl, meta }) => {
														const by = key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0
														return by === 0 ||
															shift ||
															ctrl ||
															meta ||
															milestones[at + by] === undefined
															? undefined
															: MilestonesMessage.Moved({
																	id: milestone.id,
																	// before the one above, or before the one after the one below
																	before: milestones[by < 0 ? at - 1 : at + 2]?.id ?? null,
																})
													},
													{ preventDefault: true },
												)
												.children(Grip(h, styles.grip)),
											h.span
												.attrs({
													role: "progressbar",
													"aria-label": `${milestone.name}: ${milestone.done} of ${milestone.issues} done`,
													"aria-valuemin": "0",
													"aria-valuemax": "100",
													"aria-valuenow": String(percentOf(milestone)),
													...sx(styles.mark),
												})
												.children(
													h.span.attrs(sx(styles.filled, fillWidth.at(percentOf(milestone)))),
												),
											h.span.attrs(sx(styles.name)).children(
												Input(h, { size: "sm" })
													.attrs({ "aria-label": `Rename ${milestone.name}`, maxlength: "80" })
													.value(model.names[milestone.id]?.name ?? milestone.name)
													.on("input", ({ value }) =>
														MilestonesMessage.TypedName({
															id: milestone.id,
															name: value,
															was: milestone.name,
														}),
													)
													.on("blur", MilestonesMessage.LeftName({ id: milestone.id })),
											),
											// the count opens the project's issues that are in it
											h.a
												.attrs({
													href: `${projectIssuesHref(h.props.project)}?milestone=${encodeURIComponent(milestone.id)}`,
													"aria-label": `${milestone.name}: ${milestone.done} of ${milestone.issues} done, show its issues`,
													...sx(styles.count, styles.countLink),
												})
												.children(`${milestone.done} of ${milestone.issues}`),
											h.span.attrs(sx(styles.day)).children(
												DateField(h, {
													key: `day:${milestone.id}`,
													props: {
														label: `Day ${milestone.name} is due`,
														hideLabel: true,
														value: dayToIso(milestone.target),
													},
													onEmit: {
														Committed: ({ value }) =>
															MilestonesMessage.ChangedTarget({ id: milestone.id, value }),
														RequestedOpen: () => undefined,
													},
												}),
											),
											Button(h, { size: "sm", emphasis: "ghost" })
												.attr("aria-label", `Delete ${milestone.name}`)
												.on("click", MilestonesMessage.ClickedDelete({ id: milestone.id }))
												.children("Delete"),
										),
								),
							),
				h.props.archived
					? null
					: h.form
							.attrs(sx(styles.form))
							.on("submit", MilestonesMessage.SubmittedNew(), { preventDefault: true })
							.children(
								Input(h, { size: "sm" })
									.attrs({
										"aria-label": "New milestone's name",
										placeholder: "New milestone",
										maxlength: "80",
									})
									.value(model.draft)
									.on("input", ({ value }) => MilestonesMessage.TypedNew({ name: value })),
								Button(h, { size: "sm", tone: "accent", type: "submit" })
									.disabled(model.sending !== null || model.draft.trim() === "")
									.children("Add"),
							),
				h.p.attrs({ role: "status", ...sx(visuallyHidden) }).children(model.said),
				model.error === null ? null : InlineNotice(h, { tone: "danger", text: model.error }),
			)
	},
})
