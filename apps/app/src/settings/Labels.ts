import { lookingOf, lookingSource } from "../Looking.ts"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import * as stylex from "@stylexjs/stylex"
import { LabelColor, LabelName } from "@kira/board/Labels"
import type { Label } from "@kira/board/Labels"
import {
	ALL_LABELS,
	COLOR_NAMES,
	CreateLabel,
	EditLabel,
	LabelsOf,
	nextLabelColor,
	settledAs,
} from "../Kira.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { AUTOMATE, automateHref, withLabel } from "../AutomateLink.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { Pill } from "../ui/uicontext/components/Property.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { failed, header, part } from "./parts.ts"

// The workspace's labels: a new one made here, each renamed, recoloured, archived or restored. An
// archived label stays on the issues that carry it, and no picker offers it.

const isName = Schema.is(LabelName)
const isColor = Schema.is(LabelColor)

/**
 * A label as its row and its buttons are named: its name, and where another shares it, its colour,
 * then which of those it is, so each row's Restore or Archive says which one it acts on.
 */
const namedApart = (label: Label, all: ReadonlyArray<Label>): string => {
	const named = all.filter((other) => other.name.toLowerCase() === label.name.toLowerCase())
	if (named.length < 2) {
		return label.name
	}
	const colored = named.filter((other) => other.color === label.color)
	const colour = COLOR_NAMES[label.color]
	return colored.length < 2
		? `${label.name} (${colour})`
		: `${label.name} (${colour}, ${colored.findIndex((other) => other.id === label.id) + 1} of ${colored.length})`
}

/**
 * A name in a field: being typed, or sent and not yet kept. Sent, the field still shows it, and
 * takes no keys until the board answers: kept, the field lets it go; not kept, it is typed again,
 * there to send again or copy, with why beside it.
 */
const Typed = Schema.Union([
	Schema.TaggedStruct("Typing", { name: Schema.String }),
	Schema.TaggedStruct("Sending", { name: Schema.String }),
])
type Typed = typeof Typed.Type

const EMPTY: Typed = { _tag: "Typing", name: "" }

const LabelsMessage = UiSchema.TaggedEnum({
	TypedNew: { name: Schema.String },
	SubmittedNew: {},
	/** the board's answer to the new label sent: kept, or why not */
	SettledNew: { reason: Schema.NullOr(Schema.String) },
	/** a name typed over a label's: kept as typed until it's sent */
	TypedName: { id: Schema.String, name: Schema.String },
	/** the name field let go, or Enter: the typed name is sent if it changed */
	LeftName: { id: Schema.String },
	/** the board's answer to a label's new name sent: kept, or why not */
	SettledName: { id: Schema.String, reason: Schema.NullOr(Schema.String) },
	PickedColor: { id: Schema.String, color: Schema.String },
	ClickedArchive: { id: Schema.String, archived: Schema.Boolean },
	Saved: { reason: Schema.NullOr(Schema.String) },
})

/** A phone's width: the settings dialog sits in the top layer, so this asks the viewport. */
const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	row: { display: "flex", alignItems: "center", gap: 8, paddingBlock: 8, paddingInline: 12 },
	// on a phone a live label's name field has the first line to itself; the rest wrap below it
	rowWraps: { flexWrap: { default: "nowrap", [NARROW]: "wrap" } },
	// how it looks on an issue: an archived label's name, so it stays on a phone
	preview: { display: "flex", flexShrink: 0, width: 120, minWidth: 0, overflow: "hidden" },
	// a live label's name field names it, so a phone leaves the preview out
	wideOnly: { display: { default: "flex", [NARROW]: "none" } },
	name: { display: "flex", flexGrow: 1, minWidth: 0 },
	nameAlone: { flexBasis: { default: "auto", [NARROW]: "100%" } },
	// the colour's menu keeps one width, so the fields line up whatever colour each label has
	color: { display: "flex", flexShrink: 0, width: 92 },
})

export const Labels = Html.component({
	name: "SettingsLabels",
	reads: { looking: lookingSource },
	model: Schema.Struct({
		/** the new label's name */
		draft: Typed,
		/** a name typed over a label's, by the label's id, until the board keeps it */
		names: Schema.Record(Schema.String, Typed),
		error: Schema.NullOr(Schema.String),
	}),
	message: LabelsMessage,
	queries: { labels: { query: LabelsOf, args: () => ALL_LABELS } },
}).make({
	init: () => ({ draft: EMPTY, names: {}, error: null }),
	update: ($, message) => {
		const labels = Option.getOrElse(
			AsyncResult.value($.queries.labels),
			(): ReadonlyArray<Label> => [],
		)
		const saved = settledAs((reason) => LabelsMessage.Saved({ reason }))
		return LabelsMessage.match(message, {
			TypedNew: ({ name }) =>
				$.model.draft._tag === "Sending" ? $.model : $.evolve({ draft: { _tag: "Typing", name } }),
			SubmittedNew: () => {
				if ($.model.draft._tag === "Sending") {
					return $.model
				}
				const name = $.model.draft.name.trim()
				if (!isName(name)) {
					return $.evolve({ error: "A label's name is 1 to 40 characters." })
				}
				return $.evolve({ draft: { _tag: "Sending", name }, error: null }).run(
					CreateLabel.make({ name, color: nextLabelColor(labels) }).pipe(
						settledAs((reason) => LabelsMessage.SettledNew({ reason })),
					),
				)
			},
			SettledNew: ({ reason }) => {
				const draft = $.model.draft
				if (draft._tag !== "Sending") {
					return $.evolve({ error: reason })
				}
				return reason === null
					? $.evolve({ draft: EMPTY, error: null })
					: $.evolve({ draft: { _tag: "Typing", name: draft.name }, error: reason })
			},
			TypedName: ({ id, name }) =>
				$.model.names[id]?._tag === "Sending"
					? $.model
					: $.evolve({ names: (names) => ({ ...names, [id]: { _tag: "Typing", name } }) }),
			LeftName: ({ id }) => {
				const label = labels.find((each) => each.id === id)
				const typed = $.model.names[id]
				if (typed?._tag === "Sending") {
					return $.model
				}
				const { [id]: _, ...rest } = $.model.names
				const name = typed?.name.trim()
				if (label === undefined || name === undefined || name === label.name) {
					return $.evolve({ names: rest })
				}
				if (!isName(name)) {
					return $.evolve({ names: rest, error: "A label's name is 1 to 40 characters." })
				}
				return $.evolve({
					names: { ...rest, [id]: { _tag: "Sending", name } },
					error: null,
				}).run(
					EditLabel.make({ id, field: "name", was: label.name, to: name }).pipe(
						settledAs((reason) => LabelsMessage.SettledName({ id, reason })),
					),
				)
			},
			SettledName: ({ id, reason }) => {
				const typed = $.model.names[id]
				if (typed?._tag !== "Sending") {
					return $.evolve({ error: reason })
				}
				const { [id]: _, ...rest } = $.model.names
				return reason === null
					? $.evolve({ names: rest, error: null })
					: $.evolve({
							names: { ...rest, [id]: { _tag: "Typing", name: typed.name } },
							error: reason,
						})
			},
			PickedColor: ({ id, color }) => {
				const label = labels.find((each) => each.id === id)
				return label === undefined || !isColor(color) || color === label.color
					? $.model
					: $.evolve({ error: null }).run(
							EditLabel.make({ id, field: "color", was: label.color, to: color }).pipe(saved),
						)
			},
			ClickedArchive: ({ id, archived }) =>
				$.evolve({ error: null }).run(
					EditLabel.make({ id, field: "archived", was: !archived, to: archived }).pipe(saved),
				),
			Saved: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const looking = lookingOf(h)
		const labels = Option.getOrElse(
			AsyncResult.value(h.queries.labels),
			(): ReadonlyArray<Label> => [],
		)
		const rowOf = (label: Label) => {
			const name = model.names[label.id]?.name ?? label.name
			const apart = namedApart(label, labels)
			return h.div
				.key(label.id)
				.attrs({
					role: "group",
					"aria-label": apart,
					...sx(styles.row, !label.archived && styles.rowWraps),
				})
				.children(
					h.span
						.attrs(sx(styles.preview, !label.archived && !looking && styles.wideOnly))
						.children(Pill(h, { value: label.id, label: name || label.name, tone: label.color })),
					!looking &&
						(label.archived
							? h.span.attrs(sx(styles.name, part.hint)).children("Archived")
							: h.span.attrs(sx(styles.name, styles.nameAlone)).children(
									Input(h, { size: "sm" })
										.attrs({ "aria-label": `Rename ${label.name}`, maxlength: "40" })
										.value(name)
										.on("input", ({ value }) =>
											LabelsMessage.TypedName({ id: label.id, name: value }),
										)
										.on("change", () => LabelsMessage.LeftName({ id: label.id })),
								)),
					!looking &&
						!label.archived &&
						h.span.attrs(sx(styles.color)).children(
							Menu(h, {
								key: `color:${label.id}`,
								props: {
									label: COLOR_NAMES[label.color],
									title: `Color of ${label.name}`,
									names: `Color of ${label.name}`,
									emphasis: "ghost",
									size: "sm",
									closeOnPick: true,
									entries: [
										{
											_tag: "Radio",
											group: "color",
											label: "Color",
											value: label.color,
											options: LabelColor.literals.map((color) => ({
												value: color,
												label: COLOR_NAMES[color],
											})),
										},
									],
								},
								onEmit: only({
									RequestedPickRadio: ({ value }) =>
										LabelsMessage.PickedColor({ id: label.id, color: value }),
								}),
							}),
						),
					!looking &&
						!label.archived &&
						ButtonLink(h, automateHref(withLabel(label.id)), { size: "sm", emphasis: "ghost" })
							.attr("aria-label", `Automate issues with ${label.name}`)
							.children(AUTOMATE.label),
					!looking &&
						Button(h, { size: "sm", emphasis: "outline" })
							.attr("aria-label", `${label.archived ? "Restore" : "Archive"} ${apart}`)
							.on(
								"click",
								LabelsMessage.ClickedArchive({ id: label.id, archived: !label.archived }),
							)
							.children(label.archived ? "Restore" : "Archive"),
				)
		}
		const live = labels.filter((label) => !label.archived)
		const archived = labels.filter((label) => label.archived)
		return h.div.attrs(sx(part.section)).children(
			...header(
				h,
				"Labels",
				"The labels issues can carry. A rename or a new color shows on every issue that has the label. An archived label stays on its issues, and no picker offers it.",
			),
			!looking &&
				h.form
					.attrs(sx(part.inviteForm))
					.on("submit", LabelsMessage.SubmittedNew(), { preventDefault: true })
					.children(
						Input(h, { size: "sm" })
							.attrs({
								"aria-label": "New label's name",
								placeholder: "New label",
								maxlength: "40",
							})
							.value(model.draft.name)
							.on("input", ({ value }) => LabelsMessage.TypedNew({ name: value })),
						Button(h, { size: "sm", tone: "accent", type: "submit" })
							.disabled(model.draft._tag === "Sending" || model.draft.name.trim() === "")
							.children("Create"),
					),
			failed(h, model.error),
			AsyncResult.isFailure(h.queries.labels)
				? NotLoaded(h, { key: "not-loaded", props: { what: "the labels" } })
				: h.div
						.attrs(sx(part.card))
						.children(
							live.length === 0
								? h.p
										.attrs(sx(part.empty))
										.children(
											AsyncResult.isSuccess(h.queries.labels) ? "No labels yet." : "Loading…",
										)
								: live.map(rowOf),
						),
			archived.length > 0 && h.h3.attrs(sx(part.heading)).children("Archived"),
			archived.length > 0 &&
				h.div.attrs(sx(part.card, part.afterHeading)).children(archived.map(rowOf)),
		)
	},
})
