import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { ViewLayout } from "@kira/board/IssueLayouts"
import { Schema } from "effect"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { Popover, PopoverTrigger } from "./ui/uicontext/components/Popover.ts"
import { PillRow } from "./ui/uicontext/components/PillRow.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { tint } from "./ui/uicontext/components/tints.stylex.ts"
import { color, corner, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { roundButton } from "./ListToolbar.ts"

// A list's Display: one round button that opens a panel. The panel's top is the layout (List or
// Board), then how the rows are grouped and ordered, then the properties each row shows, each a pill
// pressed on or off. A dot on the button says the list is not shown the way it starts.

/** A property a row can show, by the column that draws it. */
interface DisplayProperty {
	readonly key: string
	readonly label: string
}

/** What an issue row can show, each named for the column that draws it. */
export const ISSUE_PROPERTIES: ReadonlyArray<DisplayProperty> = [
	{ key: "priority", label: "Priority" },
	{ key: "status", label: "Status" },
	{ key: "labels", label: "Labels" },
	{ key: "subIssues", label: "Sub-issues" },
	{ key: "estimate", label: "Estimate" },
	{ key: "due", label: "Due date" },
	{ key: "delegate", label: "Bot" },
	{ key: "project", label: "Project" },
	{ key: "assignee", label: "Assignee" },
	{ key: "created", label: "Created" },
]

/** One choice of a menu: the value a pick sends, and its words. */
const Choice = Schema.Struct({ value: Schema.String, label: Schema.String })

const DisplayPanelMessage = UiSchema.TaggedEnum({
	Toggled: { open: Schema.Boolean },
	Chose: {
		choice: Schema.Literals(["layout", "grouping", "subGrouping", "ordering"]),
		value: Schema.String,
	},
	Pressed: { key: Schema.String },
	AskedCsv: {},
	/** one of the two things Display can show or leave out: sub-issues, groups with no rows */
	Showed: { key: Schema.Literals(["subIssues", "emptyGroups"]) },
})

/** What the panel asks the list to change. */
const DisplayPanelEvents = UiSchema.TaggedEnum({
	ChoseDisplay: {
		choice: Schema.Literals(["layout", "grouping", "subGrouping", "ordering"]),
		value: Schema.String,
	},
	ToggledProperty: { key: Schema.String },
	AskedCsv: {},
	ToggledShown: { key: Schema.Literals(["subIssues", "emptyGroups"]) },
})

const styles = stylex.create({
	panel: { width: 300, padding: space.lg, display: "flex", flexDirection: "column", gap: space.lg },
	row: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: space.lg },
	rowLabel: { color: color.fg, fontSize: font.sm },
	heading: { margin: 0, color: color.muted, fontSize: font.xs, fontWeight: weight.medium },
	pills: { display: "flex", flexWrap: "wrap", gap: space.sm },
	pill: {
		boxSizing: "border-box",
		height: 26,
		paddingInline: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":hover": color.lineStrong },
		borderRadius: corner.pill,
		backgroundColor: "transparent",
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: weight.medium,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	pillOn: { backgroundColor: tint.fgSoft, borderColor: color.lineStrong, color: color.fg },
})

export const DisplayPanel = Html.component({
	name: "DisplayPanel",
	props: Schema.Struct({
		/** the list's layouts; none for a list that has only rows */
		layouts: Schema.optional(Schema.Array(Choice)),
		layout: Schema.Union([ViewLayout, Schema.Literal("timeline")]),
		/** the choices of grouping and ordering a list offers, and the one each starts with */
		groupings: Schema.Array(Choice),
		orderings: Schema.Array(Choice),
		groupingStarts: Schema.String,
		orderingStarts: Schema.String,
		grouping: Schema.NullOr(Schema.String),
		ordering: Schema.NullOr(Schema.String),
		/** a second grouping within each group; null for none; absent: a list offers none */
		subGrouping: Schema.optional(Schema.NullOr(Schema.String)),
		/** what a list may show or leave out, each with whether it is on and whether it starts on */
		shows: Schema.Array(
			Schema.Struct({
				key: Schema.Literals(["subIssues", "emptyGroups"]),
				label: Schema.String,
				on: Schema.Boolean,
				starts: Schema.Boolean,
			}),
		),
		/** a board's columns are its groups: it offers no grouping */
		groups: Schema.Boolean,
		properties: Schema.Array(Schema.Struct({ key: Schema.String, label: Schema.String })),
		/** the properties pressed off */
		hidden: Schema.Array(Schema.String),
		/** whether what is shown can be downloaded as a sheet */
		csv: Schema.Boolean,
	}),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: DisplayPanelMessage,
	events: DisplayPanelEvents,
}).make({
	init: () => ({ open: false }),
	update: ($, message) =>
		DisplayPanelMessage.match(message, {
			Toggled: ({ open }) => $.evolve({ open }),
			Chose: ({ choice, value }) => $.emit(DisplayPanelEvents.ChoseDisplay({ choice, value })),
			Pressed: ({ key }) => $.emit(DisplayPanelEvents.ToggledProperty({ key })),
			AskedCsv: () => $.emit(DisplayPanelEvents.AskedCsv()),
			Showed: ({ key }) => $.emit(DisplayPanelEvents.ToggledShown({ key })),
		}),
	view: (h, model) => {
		const { layout, grouping, ordering, groups, properties, hidden, shows } = h.props
		const subGrouping = h.props.subGrouping ?? null
		const id = h.id("display")
		// not the way a list starts: a board, a grouping or an order picked, a property pressed off
		const changed =
			layout === "board" ||
			layout === "timeline" ||
			grouping !== null ||
			ordering !== null ||
			hidden.length > 0 ||
			(subGrouping !== null && subGrouping !== "none") ||
			shows.some((show) => show.on !== show.starts)
		const picker = (
			label: string,
			choice: "grouping" | "subGrouping" | "ordering",
			options: ReadonlyArray<{ readonly value: string; readonly label: string }>,
			value: string,
		) =>
			h.div.attrs({ role: "group", "aria-label": label, ...sx(styles.row) }).children(
				h.span.attrs(sx(styles.rowLabel)).children(label),
				Menu(h, {
					key: choice,
					props: {
						label: options.find((option) => option.value === value)?.label ?? label,
						icon: "chevron",
						iconOnly: false,
						size: "sm",
						emphasis: "outline",
						closeOnPick: true,
						entries: [{ _tag: "Radio" as const, group: choice, label, value, options }],
					},
					onEmit: only({
						RequestedPickRadio: ({ value: picked }) =>
							DisplayPanelMessage.Chose({ choice, value: picked }),
					}),
				}),
			)
		return h.span.children(
			PopoverTrigger(h, {
				target: id,
				style: [roundButton.base, model.open && roundButton.lit],
			})
				.attrs({ "aria-label": "Display", title: "Display" })
				.children(
					FrameIcon(h, "sliders", 16),
					changed &&
						h.span.attrs({ "aria-hidden": "true", "data-changed": "", ...sx(roundButton.dot) }),
				),
			Popover(h, {
				id,
				open: model.open,
				onToggle: (open) => DisplayPanelMessage.Toggled({ open }),
				placement: "bottom-end",
				label: "Display",
				children: [
					h.div.attrs(sx(styles.panel)).children(
						h.props.layouts !== undefined &&
							PillRow(h, {
								label: "Layout",
								fill: true,
								value: layout,
								options: h.props.layouts.map((each) => ({
									...each,
									icon:
										each.value === "board"
											? "board"
											: each.value === "calendar"
												? "calendar"
												: each.value === "timeline"
													? "timeline"
													: "menu",
								})),
								onChange: (value) => DisplayPanelMessage.Chose({ choice: "layout", value }),
							}),
						groups &&
							picker("Grouping", "grouping", h.props.groupings, grouping ?? h.props.groupingStarts),
						// within each group; not while there are no groups
						h.props.subGrouping !== undefined &&
							groups &&
							grouping !== "none" &&
							picker(
								"Sub-grouping",
								"subGrouping",
								h.props.groupings.filter(
									(each) => each.value !== (grouping ?? h.props.groupingStarts),
								),
								subGrouping ?? "none",
							),
						picker("Ordering", "ordering", h.props.orderings, ordering ?? h.props.orderingStarts),
						shows.length > 0 && h.p.attrs(sx(styles.heading)).children("Show"),
						shows.length > 0 &&
							h.div.attrs({ role: "group", "aria-label": "Show", ...sx(styles.pills) }).children(
								...shows.map(({ key, label, on }) =>
									h.button
										.key(key)
										.attrs({
											type: "button",
											"aria-pressed": on ? "true" : "false",
											...sx(styles.pill, on && styles.pillOn),
										})
										.on("click", DisplayPanelMessage.Showed({ key }))
										.children(label),
								),
							),
						properties.length > 0 && h.p.attrs(sx(styles.heading)).children("Display properties"),
						properties.length > 0 &&
							h.div
								.attrs({ role: "group", "aria-label": "Display properties", ...sx(styles.pills) })
								.children(
									...properties.map((property) => {
										const on = !hidden.includes(property.key)
										return h.button
											.key(property.key)
											.attrs({
												type: "button",
												"aria-pressed": on ? "true" : "false",
												...sx(styles.pill, on && styles.pillOn),
											})
											.on("click", DisplayPanelMessage.Pressed({ key: property.key }))
											.children(property.label)
									}),
								),
						h.props.csv &&
							Button(h, { size: "sm", emphasis: "outline" })
								.on("click", DisplayPanelMessage.AskedCsv())
								.children("Download as CSV"),
					),
				],
			}),
		)
	},
})
