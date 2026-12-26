import { lookingOf, lookingSource } from "./Looking.ts"
import { ProjectListed } from "@kira/board/Projects"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { dayLabel, todayIso, dayFromIso, dayToIso } from "./Dates.ts"
import { editProject, MilestonesOf } from "./Kira.ts"
import type { MilestoneListed } from "./Kira.ts"
import { projectRing } from "./Project.ts"
import { projectHref } from "./routes.ts"
import {
	daysIn,
	End,
	limitsOf,
	markOf,
	moved,
	placeOf,
	shapeOf,
	spanOf,
	stepOf,
	Track,
	Zoom,
} from "./Timeline.ts"
import type { Span } from "./Timeline.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { dragMount } from "./ui/uicontext/components/canvas/Drag.ts"
import { DateField } from "./ui/uicontext/components/DateField.ts"
import { epochDay } from "./ui/uicontext/components/dates/DateMath.ts"
import type { IsoDate } from "./ui/uicontext/components/dates/DateMath.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { PillRow } from "./ui/uicontext/components/PillRow.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { tint } from "./ui/uicontext/components/tints.stylex.ts"
import {
	color,
	corner,
	font,
	space,
	stroke,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"

// The projects over time: a row for each, a bar from its start to its target, a diamond for each of
// its milestones' days. An end of a bar is dragged, or moved with the arrow keys, to change that date;
// the change is the project page's own edit, so it is in the history and Undo takes it back. A project
// with one date is a dot, and those missing a date are listed below, to be given it.

const PHONE = "@container shell (max-width: 639px)"

const styles = stylex.create({
	page: { display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0, minWidth: 0 },
	bar: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.sm,
		paddingBlock: space.sm,
		paddingInline: space.lg,
	},
	// kept on one line together: on a phone Later fell to a line of its own
	moves: { display: "flex", gap: space.sm, marginInlineStart: "auto" },
	scroller: { overflow: "auto", flexGrow: 1, minHeight: 0 },
	sheet: { position: "relative", width: "max-content", minWidth: "100%" },
	row: {
		display: "flex",
		alignItems: "stretch",
		height: { default: 36, "@media (pointer: coarse)": 44 },
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	head: {
		position: "sticky",
		insetBlockStart: 0,
		zIndex: 3,
		height: 28,
		backgroundColor: color.panel,
	},
	// the names stay as the days scroll under them
	name: {
		position: "sticky",
		insetInlineStart: 0,
		zIndex: 2,
		boxSizing: "border-box",
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		flexShrink: 0,
		width: { default: 240, [PHONE]: 128 },
		paddingInline: space.lg,
		backgroundColor: color.panel,
		borderInlineEndWidth: 1,
		borderInlineEndStyle: "solid",
		borderInlineEndColor: color.line,
	},
	title: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.sm,
		fontWeight: weight.medium,
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	track: { position: "relative", flexShrink: 0 },
	tick: {
		position: "absolute",
		insetBlock: 0,
		boxSizing: "border-box",
		display: "flex",
		alignItems: "center",
		paddingInline: space.xs,
		overflow: "hidden",
		whiteSpace: "nowrap",
		fontSize: font.xs,
		color: color.muted,
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	// the lines down the rows, under the bars: the units', and today's
	lines: {
		position: "absolute",
		insetBlock: 0,
		insetInlineStart: { default: 240, [PHONE]: 128 },
		pointerEvents: "none",
	},
	line: { position: "absolute", insetBlock: 0, width: 1, backgroundColor: color.line },
	today: { backgroundColor: color.accent, zIndex: 1 },
	span: {
		position: "absolute",
		insetBlock: { default: 8, "@media (pointer: coarse)": 10 },
		boxSizing: "border-box",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: tint.accentEdge,
		borderRadius: corner.control,
		backgroundColor: tint.accentStrong,
	},
	cutStart: { borderStartStartRadius: 0, borderEndStartRadius: 0, borderInlineStartWidth: 0 },
	cutEnd: { borderStartEndRadius: 0, borderEndEndRadius: 0, borderInlineEndWidth: 0 },
	closed: { borderColor: tint.fgEdge, backgroundColor: tint.fgWash },
	// an end to take hold of: wider than it looks, and wider still under a finger
	end: {
		position: "absolute",
		insetBlock: 0,
		zIndex: 1,
		width: { default: 12, "@media (pointer: coarse)": 32 },
		transform: "translateX(-50%)",
		display: "grid",
		placeItems: "center",
		padding: 0,
		borderRadius: corner.control,
		cursor: "ew-resize",
		touchAction: "none",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	grip: { width: 3, height: 14, borderRadius: 2, backgroundColor: color.accent },
	dot: { width: 10, height: 10, borderRadius: "50%", backgroundColor: color.accent },
	still: { cursor: "default" },
	says: {
		position: "absolute",
		insetBlock: 0,
		zIndex: 2,
		display: "flex",
		alignItems: "center",
		paddingInline: space.sm,
		whiteSpace: "nowrap",
		fontSize: font.xs,
		color: color.fg,
		backgroundColor: color.overlay,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		borderRadius: corner.control,
		pointerEvents: "none",
	},
	off: {
		position: "absolute",
		insetBlock: 0,
		insetInlineStart: space.sm,
		display: "flex",
		alignItems: "center",
		fontSize: font.xs,
		color: color.muted,
		whiteSpace: "nowrap",
	},
	// a milestone's day: a small diamond standing on it
	mark: {
		position: "absolute",
		insetBlockStart: "calc(50% - 5px)",
		width: 10,
		height: 10,
		zIndex: 1,
		transform: "translateX(-50%) rotate(45deg)",
		boxSizing: "border-box",
		borderWidth: 2,
		borderStyle: "solid",
		borderColor: color.fg,
		backgroundColor: color.panel,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	reached: { backgroundColor: color.fg },
	missing: { display: "flex", flexDirection: "column", gap: space.xs, padding: space.lg },
	heading: { margin: 0, fontSize: font.sm, fontWeight: weight.medium, color: color.fg },
	list: { margin: 0, padding: 0, listStyle: "none" },
	lacking: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.md,
		minHeight: 36,
	},
})

/** The words for an end, as a screen reader and a notice say it. */
const END_WORDS = { start: "Start", target: "Target" } as const

/** Changes one date of a project, and says on the page why when the board refuses. */
const changeDate = <M>(
	project: ProjectListed,
	end: End,
	day: number | null,
	to: (reason: string | null) => M,
) =>
	editProject("timeline", project, end === "start" ? { start: day } : { target: day }).pipe(
		Command.map(({ reason }) => to(reason)),
	)

const refusedToast = (end: End, title: string, reason: string) =>
	showToast({
		id: "timeline-refused",
		title: `Couldn't change the ${end} date of ${title}`,
		description: reason,
		variant: "danger",
	})

const RowMessage = UiSchema.TaggedEnum({
	Dragged: {
		end: End,
		phase: Schema.Literals(["start", "move", "end"]),
		dx: Schema.Finite,
	},
	/** an arrow key: so many days on from where it now stands, kept once Enter is pressed or it is left */
	Nudged: { end: End, by: Schema.Int },
	Kept: {},
	GaveUp: {},
	Settled: { end: End, reason: Schema.NullOr(Schema.String) },
})

const pullOf = (end: End) =>
	dragMount<typeof RowMessage.Type>(
		`ProjectTimeline.${end}`,
		({ phase, dx }) => RowMessage.Dragged({ end, phase, dx }),
		{ givenUp: () => RowMessage.GaveUp() },
	)
export const PULLS = { start: pullOf("start"), target: pullOf("target") }

const Mark = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	target: Schema.Int,
	reached: Schema.Boolean,
})

const TimelineRow = Html.component({
	name: "TimelineRow",
	reads: { looking: lookingSource },
	props: Schema.Struct({
		project: ProjectListed,
		milestones: Schema.Array(Mark),
		span: Track,
	}),
	model: Schema.Struct({
		/** the end on its way to another day: how many days so far */
		moving: Schema.NullOr(Schema.Struct({ end: End, days: Schema.Int })),
	}),
	message: RowMessage,
}).make({
	init: () => ({ moving: null }),
	update: ($, message) => {
		const { project, span } = $.props
		const move = (end: End, days: number) => {
			const iso = dayToIso(project[end])
			if (iso === null) {
				return null
			}
			const at = epochDay(iso)
			const { min, max } = limitsOf(span, project, end)
			return { end, days: Math.max(min - at, Math.min(max - at, days)) }
		}
		const keep = (moving: { readonly end: End; readonly days: number } | null) => {
			if (moving === null) {
				return $.model
			}
			const { end, days } = moving
			const day = moved(project, end, days)[end]
			return day === project[end]
				? $.evolve({ moving: null })
				: $.evolve({ moving: null }).run(
						changeDate(project, end, day, (reason) => RowMessage.Settled({ end, reason })),
					)
		}
		return RowMessage.match(message, {
			Dragged: ({ end, phase, dx }) => {
				const moving = move(end, daysIn(span.zoom, dx))
				return phase === "end" ? keep(moving) : $.evolve({ moving })
			},
			Nudged: ({ end, by }) => {
				const now = $.model.moving
				return $.evolve({ moving: move(end, (now?.end === end ? now.days : 0) + by) })
			},
			Kept: () => keep($.model.moving),
			GaveUp: () => $.evolve({ moving: null }),
			Settled: ({ end, reason }) =>
				reason === null ? $.model : $.send(ToastProvider, refusedToast(end, project.title, reason)),
		})
	},
	view: (h, model) => {
		const { project, milestones, span } = h.props
		const { moving } = model
		const dates = moving === null ? project : moved(project, moving.end, moving.days)
		const shape = shapeOf(span, dates)
		const closed = project.status === "completed" || project.status === "canceled"
		const words = [
			dates.start === null ? null : `starts ${dayLabel(dates.start)}`,
			dates.target === null ? null : `target ${dayLabel(dates.target)}`,
		]
			.filter((each) => each !== null)
			.join(", ")

		/** An end of the bar, or the dot of a project with one date. */
		const handle = (end: End, at: number, dot: boolean) => {
			const iso = dayToIso(dates[end])
			if (iso === null) {
				return null
			}
			const mark = h.span.attrs(sx(dot ? styles.dot : styles.grip))
			if (project.archived || lookingOf(h)) {
				return dot
					? h.span
							.key(end)
							.attrs(sx(styles.end, styles.still))
							.style({ insetInlineStart: `${at}px` })
							.children(mark)
					: null
			}
			const { min, max } = limitsOf(span, project, end)
			return h.div
				.key(end)
				.attrs({
					role: "slider",
					tabindex: "0",
					title: `${END_WORDS[end]}: ${dayLabel(dates[end])}. Drag it, or move it with the arrow keys and press Enter.`,
					"aria-label": `${END_WORDS[end]} of ${project.title}`,
					"aria-valuenow": String(epochDay(iso)),
					"aria-valuemin": String(min),
					"aria-valuemax": String(max),
					"aria-valuetext": dayLabel(dates[end]) ?? "",
					...sx(styles.end),
				})
				.style({ insetInlineStart: `${at}px` })
				.onMount(PULLS[end]({}))
				.on(
					"keydown",
					({ key, shift, meta, ctrl, alt }) => {
						if (meta || ctrl || alt) {
							return undefined
						}
						const by = shift ? 7 : 1
						switch (key) {
							case "ArrowRight":
							case "ArrowUp":
								return RowMessage.Nudged({ end, by })
							case "ArrowLeft":
							case "ArrowDown":
								return RowMessage.Nudged({ end, by: -by })
							case "Enter":
								return moving === null ? undefined : RowMessage.Kept()
							case "Escape":
								return moving === null ? undefined : RowMessage.GaveUp()
							default:
								return undefined
						}
					},
					{ preventDefault: true },
				)
				.on("blur", () => (moving === null ? undefined : RowMessage.Kept()))
				.children(mark)
		}

		const drawn = () => {
			switch (shape._tag) {
				case "Undated":
					return []
				case "Off":
					return [
						h.span
							.key("off")
							.attrs(sx(styles.off))
							.children(
								shape.side === "before"
									? `← ${dayLabel(dates.target ?? dates.start)}`
									: `${dayLabel(dates.start ?? dates.target)} →`,
							),
					]
				case "Point":
					return [handle(shape.end, shape.at, true)]
				case "Bar":
					return [
						h.div
							.key("bar")
							.attrs({
								title: `${project.title}: ${words}`,
								"data-bar": "",
								...sx(
									styles.span,
									closed && styles.closed,
									shape.cutStart && styles.cutStart,
									shape.cutEnd && styles.cutEnd,
								),
							})
							.style({ insetInlineStart: `${shape.at}px`, width: `${shape.width}px` }),
						shape.cutStart ? null : handle("start", shape.at, false),
						shape.cutEnd ? null : handle("target", shape.at + shape.width, false),
					]
			}
		}
		const movingTo = moving === null ? null : markOf(span, dates[moving.end])
		return h.div.attrs({ role: "listitem", ...sx(styles.row) }).children(
			h.div
				.attrs(sx(styles.name))
				.children(
					GlyphView(h, projectRing(project.status), 14),
					h.a
						.attrs({ href: projectHref(project.id), title: project.title, ...sx(styles.title) })
						.children(project.title),
				),
			h.div
				.attrs(sx(styles.track))
				.style({ width: `${span.width}px` })
				.children(
					...drawn(),
					...milestones.map((milestone) => {
						const at = markOf(span, milestone.target)
						const said = `${milestone.name}, ${dayLabel(milestone.target)}${milestone.reached ? ", done" : ""}`
						return at === null
							? null
							: h.a
									.key(milestone.id)
									.attrs({
										href: projectHref(project.id),
										title: said,
										"aria-label": `Milestone ${said}`,
										...sx(styles.mark, milestone.reached && styles.reached),
									})
									.style({ insetInlineStart: `${at}px` })
					}),
					moving !== null &&
						movingTo !== null &&
						h.span
							.key("says")
							.attrs({ "data-moving": "", ...sx(styles.says) })
							.style({ insetInlineStart: `${movingTo + 24}px` })
							.children(dayLabel(dates[moving.end]) ?? ""),
				),
		)
	},
})

const LackingMessage = UiSchema.TaggedEnum({
	Opened: {},
	Picked: { end: End, value: Schema.NullOr(Schema.String) },
	Settled: { end: End, reason: Schema.NullOr(Schema.String) },
})

/** A project missing a date, with a button that opens the fields to give it. */
const LackingRow = Html.component({
	name: "TimelineLacking",
	props: Schema.Struct({ project: ProjectListed }),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: LackingMessage,
	reads: { looking: lookingSource },
}).make({
	init: () => ({ open: false }),
	update: ($, message) => {
		const { project } = $.props
		return LackingMessage.match(message, {
			Opened: () => $.evolve({ open: true }),
			Picked: ({ end, value }) => {
				const day = dayFromIso(value)
				return day === project[end]
					? $.model
					: $.run(
							changeDate(project, end, day, (reason) => LackingMessage.Settled({ end, reason })),
						)
			},
			Settled: ({ end, reason }) =>
				reason === null ? $.model : $.send(ToastProvider, refusedToast(end, project.title, reason)),
		})
	},
	view: (h, model) => {
		const { project } = h.props
		const field = (end: End) =>
			DateField(h, {
				key: end,
				props: {
					label: `${END_WORDS[end]} date of ${project.title}`,
					hideLabel: true,
					value: dayToIso(project[end]),
				},
				onEmit: {
					Committed: ({ value }) => LackingMessage.Picked({ end, value }),
					RequestedOpen: () => undefined,
				},
			})
		const add =
			project.start === null && project.target === null
				? "Add dates"
				: project.start === null
					? "Add a start"
					: "Add a target"
		return h.li.attrs(sx(styles.lacking)).children(
			h.a.attrs({ href: projectHref(project.id), ...sx(styles.title) }).children(project.title),
			...(lookingOf(h)
				? []
				: model.open
					? [field("start"), h.span.children("to"), field("target")]
					: [
							Button(h, { size: "sm", emphasis: "outline" })
								.attrs({ "aria-label": `${add}: ${project.title}` })
								.on("click", LackingMessage.Opened())
								.children(add),
						]),
		)
	},
})

const TimelineMessage = UiSchema.TaggedEnum({
	/** so many weeks, months or quarters later, or earlier */
	Moved: { by: Schema.Int },
	Today: {},
	Chose: { zoom: Schema.String },
})

/** What the page is asked: the zoom is in its address. */
const TimelineEvents = UiSchema.TaggedEnum({ ChoseZoom: { zoom: Zoom } })

const ZOOM_CHOICES: ReadonlyArray<{ readonly value: Zoom; readonly label: string }> = [
	{ value: "week", label: "Weeks" },
	{ value: "month", label: "Months" },
	{ value: "quarter", label: "Quarters" },
]

const EARLIER = { week: "Earlier weeks", month: "Earlier months", quarter: "Earlier quarters" }
const LATER = { week: "Later weeks", month: "Later months", quarter: "Later quarters" }

/** Each project's milestones that have a day. */
const byProject = (milestones: ReadonlyArray<MilestoneListed>) => {
	const found = new Map<string, Array<typeof Mark.Type>>()
	for (const { id, name, project, target, issues, done } of milestones) {
		if (target !== null) {
			const mark = { id, name, target, reached: issues > 0 && done === issues }
			found.set(project, [...(found.get(project) ?? []), mark])
		}
	}
	return found
}
const NO_MARKS: ReadonlyArray<typeof Mark.Type> = []

const linesOf = <M>(h: Html.H<M>, span: Span, today: IsoDate) =>
	h.div
		.key("lines")
		.attrs({ "aria-hidden": "true", ...sx(styles.lines) })
		.children(
			...span.ticks.map((tick) =>
				h.span
					.key(tick.day)
					.attrs(sx(styles.line))
					.style({ insetInlineStart: `${tick.at}px` }),
			),
			today >= span.from &&
				today < span.end &&
				h.span
					.key("today")
					.attrs({ "data-today": "", ...sx(styles.line, styles.today) })
					.style({ insetInlineStart: `${placeOf(span, today)}px` }),
		)

export const ProjectTimeline = Html.component({
	name: "ProjectTimeline",
	props: Schema.Struct({
		/** the projects on show, in their order */
		projects: Schema.Array(ProjectListed),
		zoom: Zoom,
	}),
	model: Schema.Struct({ moved: Schema.Int }),
	message: TimelineMessage,
	events: TimelineEvents,
	queries: { milestones: { query: MilestonesOf, args: () => ({}) } },
}).make({
	init: () => ({ moved: 0 }),
	update: ($, message) =>
		TimelineMessage.match(message, {
			Moved: ({ by }) => $.evolve({ moved: $.model.moved + by }),
			Today: () => $.evolve({ moved: 0 }),
			// a unit of another zoom is another length: it opens around today again
			Chose: ({ zoom }) =>
				Schema.is(Zoom)(zoom)
					? $.evolve({ moved: 0 }).emit(TimelineEvents.ChoseZoom({ zoom }))
					: $.model,
		}),
	view: (h, model) => {
		const { projects, zoom } = h.props
		const today = todayIso()
		const span = spanOf(zoom, today, model.moved)
		const track = { zoom, from: span.from, end: span.end, width: span.width }
		const marks = byProject(
			AsyncResult.isSuccess(h.queries.milestones) ? h.queries.milestones.value : [],
		)
		const shown = projects.filter(
			(project) => project.start !== null || project.target !== null || marks.has(project.id),
		)
		const lacking = projects.filter(
			(project) => !project.archived && (project.start === null || project.target === null),
		)
		return h.div.attrs(sx(styles.page)).children(
			h.div.attrs(sx(styles.bar)).children(
				PillRow(h, {
					key: "zoom",
					label: "Zoom",
					value: zoom,
					options: ZOOM_CHOICES,
					onChange: (value) => TimelineMessage.Chose({ zoom: value }),
				}),
				h.div.attrs(sx(styles.moves)).children(
					Button(h, { size: "sm", emphasis: "outline", iconOnly: true })
						.attrs({ "aria-label": EARLIER[zoom], title: EARLIER[zoom] })
						.on("click", TimelineMessage.Moved({ by: -stepOf(zoom) }))
						.children(FrameIcon(h, "back", 14)),
					Button(h, { size: "sm", emphasis: "outline" })
						.on("click", TimelineMessage.Today())
						.children("Today"),
					Button(h, { size: "sm", emphasis: "outline", iconOnly: true })
						.attrs({ "aria-label": LATER[zoom], title: LATER[zoom] })
						.on("click", TimelineMessage.Moved({ by: stepOf(zoom) }))
						.children(FrameIcon(h, "forward", 14)),
				),
			),
			h.div.attrs(sx(styles.scroller)).children(
				h.div.attrs(sx(styles.sheet)).children(
					h.div
						.key("head")
						.attrs({ "aria-hidden": "true", ...sx(styles.row, styles.head) })
						.children(
							h.div.attrs(sx(styles.name)),
							h.div
								.attrs(sx(styles.track))
								.style({ width: `${span.width}px` })
								.children(
									...span.ticks.map((tick) =>
										h.span
											.key(tick.day)
											.attrs(sx(styles.tick))
											.style({ insetInlineStart: `${tick.at}px`, width: `${tick.width}px` })
											.children(tick.label),
									),
								),
						),
					linesOf(h, span, today),
					h.div
						.key("rows")
						.attrs({ role: "list", "aria-label": "Projects by date" })
						.children(
							...shown.map((project) =>
								TimelineRow(h, {
									key: project.id,
									props: {
										project,
										milestones: marks.get(project.id) ?? NO_MARKS,
										span: track,
									},
								}),
							),
						),
				),
				lacking.length > 0 &&
					h.section
						.key("lacking")
						.attrs({ "aria-label": "Missing a date", ...sx(styles.missing) })
						.children(
							h.h2.attrs(sx(styles.heading)).children("Missing a date"),
							h.ul
								.attrs(sx(styles.list))
								.children(
									...lacking.map((project) =>
										LackingRow(h, { key: project.id, props: { project } }),
									),
								),
						),
			),
		)
	},
})
