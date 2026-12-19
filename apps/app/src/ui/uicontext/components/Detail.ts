import { Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { buttonStyle } from "./Button.ts"
import { Value } from "./domain/Record.ts"
import { isList } from "./domain/RecordQuery.ts"
import type { Property } from "./domain/Record.ts"
import { sx, liveRegion, visuallyHidden } from "./Sx.ts"
import { motionStyles } from "./Motion.ts"
import { showToast, ToastProvider } from "./Toast.ts"
import { tint } from "./tints.stylex.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	motion,
	space,
	stroke,
	weight,
	state,
} from "./tokens.stylex.ts"
import {
	BusyMark,
	CellMarks,
	choicesOf,
	Edit,
	editorOf,
	formatValue,
	inputText,
	inputType,
	invalidValue,
	parseInput,
	picksMany,
	prunePending,
	refusals,
	sameValue,
	shownEdit,
	TITLE,
	ValueView,
} from "./Property.ts"
import { CellHint, cellHintHost, cellHintId } from "./CellHint.ts"
import {
	NONE_IN_EDITOR,
	recordName,
	RefusalToasts,
	refusalToasts,
	untoasted,
} from "./RecordKeys.ts"
import { makeRequestNonce } from "./RequestNonce.ts"
import { pageKeys } from "./PageKeys.ts"
import { only } from "./Emit.ts"
import { labels, localeOf, localeSource } from "./Locale.ts"
import {
	ChoicePicker,
	choicePickerStyle,
	digitPick,
	NEW_CHOICE,
	newChoiceItem,
} from "./ChoicePicker.ts"
import type { ChoicePickerItem } from "./ChoicePicker.ts"
import {
	choiceItems,
	DetailEvents,
	DetailProps,
	lockedReason,
	menuKind,
	NONE,
	panelOf,
	pickedValue,
	propertyOf,
	shownValue,
} from "./Detail.core.ts"
import { detailLabels } from "./locale/en/detail.ts"

const { t } = labels(detailLabels)

export { choiceItems, DetailBanner, DetailEvents, DetailProps, pickedValue } from "./Detail.core.ts"

// Record Detail: one record's page. A title (editable in place), a banner when the record is in a
// special state (a duplicate, in the trash), the app's body (an editor) and footer (activity,
// comments) as slots, and a side panel of typed fields, each an editor bound to one request.
//
// Every field kind edits in place, by `editorOf`: a menu of choices for select, person,
// multi-select, relation and rating (multi-select and a many-record relation stay open between
// picks); a native input for text, number, date, URL, email, phone and files (URLs, one per
// space); a toggle for a checkbox; nothing for a rollup or a formula, which say why they're
// read-only and show their error state.
//
// With `position`, the header steps to the previous and next record of the list it was opened
// from: its arrow buttons, or j and k anywhere outside a text field, each emit `RequestedOpen`.
//
// Edits follow the kit's protocol: the new value shows at once, a refusal puts the old one back,
// says why under the field and posts a Toast through the nearest ToastProvider.

/** one edit the person made: its field, and the values before and after */
const Change = /* @__PURE__ */ Schema.Struct({ key: Schema.String, before: Value, after: Value })
type Change = typeof Change.Type

export const DetailModel = /* @__PURE__ */ Schema.Struct({
	nonce: Schema.String,
	seq: Schema.Finite,
	/** the property being edited, or the title */
	editing: Schema.NullOr(Schema.String),
	draft: Schema.String,
	query: Schema.String,
	pending: Schema.Array(Edit),
	dismissed: Schema.Array(Schema.String),
	/** refused requests already posted as toasts */
	toasted: Schema.Array(Schema.String),
	/** the person folded the side panel away */
	panelClosed: Schema.optional(Schema.Boolean),
	/** what Mod+Z takes back, newest last, and what Mod+Shift+Z puts back */
	undo: Schema.optional(Schema.Array(Change)),
	redo: Schema.optional(Schema.Array(Change)),
	/** what the last undo or redo did, read out */
	undone: Schema.optional(Schema.String),
})
export type DetailModel = typeof DetailModel.Type

export const DetailMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ClickedProperty: { key: Schema.String },
	ClickedTitle: {},
	CommittedEdit: { key: Schema.String, value: Value },
	UpdatedDraft: { text: Schema.String },
	SubmittedDraft: {},
	PressedEditorEscape: {},
	BlurredEditor: {},
	RequestedCloseEditor: {},
	PickedEditorOption: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
	RequestedEditorQuery: { query: Schema.String },
	ClickedDismissRefusal: { request: Schema.String },
	ClickedAction: { action: Schema.String },
	ClickedBannerAction: {},
	ClickedStep: { by: Schema.Literals([1, -1]) },
	PressedKey: { key: Schema.String },
	RefusedEdits: { requests: Schema.Array(Schema.String) },
	ToggledPanel: {},
	PressedUndo: { redo: Schema.Boolean },
})
export type DetailMessage = typeof DetailMessage.Type

const Field = /* @__PURE__ */ Html.ref("Detail.field", "button")
const Editor = /* @__PURE__ */ Html.ref("Detail.editor", "input")
const TitleEditor = /* @__PURE__ */ Html.ref("Detail.title", "textarea")

const silent = () => Component.noop

// --- the agent contract ----------------------------------------------------------------------------

const DetailAgent = Agent.contract({
	component: "Detail",
	message: DetailMessage,
	id: (props: DetailProps) => props.agentId ?? `detail:${props.record.id}`,
	label: (_model: DetailModel, props) => recordName(props.record),
	snapshot: {
		schema: Schema.Struct({
			id: Schema.String,
			/** the record as a sentence names it: "ENG-12 Export drops the last row" */
			name: Schema.String,
			title: Schema.String,
			values: Schema.Record(Schema.String, Schema.String),
			readOnly: Schema.Record(Schema.String, Schema.String),
			banner: Schema.NullOr(Schema.String),
			refused: Schema.Array(Schema.Struct({ key: Schema.String, message: Schema.String })),
		}),
		from: (model, props) => {
			const panel = panelOf(props)
			return {
				id: props.record.id,
				name: recordName({ ...props.record, title: String(shownValue(model, props, TITLE) ?? "") }),
				title: String(shownValue(model, props, TITLE) ?? ""),
				values: Object.fromEntries(
					panel.map((p) => [p.key, formatValue(p, shownValue(model, props, p.key), props.locale)]),
				),
				readOnly: Object.fromEntries(
					[TITLE, ...panel.map((p) => p.key)].flatMap((key) => {
						const reason = lockedReason(props, key)
						return reason === undefined ? [] : [[key, reason]]
					}),
				),
				banner: props.banner?.text ?? null,
				refused: refusals(model.pending, props.outcomes).map(({ key, message }) => ({
					key,
					message,
				})),
			}
		},
	},
	actions: {
		ClickedStep: {
			description:
				"Open the previous (by -1) or next (by 1) record of the list this one was opened from",
			enabled: (_model, props) => props.position !== undefined,
			check: (_model, props, message: { readonly by: 1 | -1 }) =>
				((message.by === 1 ? props.position?.next : props.position?.previous) ?? null) === null
					? message.by === 1
						? "This is the last record."
						: "This is the first record."
					: undefined,
		},
		CommittedEdit: {
			description:
				"Set one field (or title). value: an option value, a list of them (multi-select, relation), text, a number (number, rating), an ISO date, true/false, a list of file URLs, or null to clear. Rollups and formulas are computed and can't be set",
			check: (_model, props, message: { readonly key: string; readonly value: Value }) => {
				const locked = lockedReason(props, message.key)
				if (locked !== undefined) {
					return locked
				}
				const property = propertyOf(props, message.key)
				return property === undefined
					? `There's no field ${message.key}.`
					: invalidValue(property, message.value)
			},
			settled: (model, props, message: { readonly key: string }) =>
				shownEdit(model.pending, props.outcomes, props.record, message.key)._tag !== "Pending",
		},
		ClickedAction: {
			description: "Run one of the header's actions; destructive ones name this item as the target",
			enabled: (_model, props) => (props.actions ?? []).length > 0,
			check: (_model, props, message: { readonly action: string }) =>
				(props.actions ?? []).some((a) => a.id === message.action)
					? undefined
					: `${message.action} isn't one of this page's actions.`,
			consequential: (_model, props, message: { readonly action: string }) =>
				(props.actions ?? []).some((a) => a.id === message.action && a.consequential === true),
			targetOf: (_model, props) => ({ item: props.record.id }),
		},
		ClickedBannerAction: {
			description: "Press the banner's button (see the banner)",
			enabled: (_model, props) => props.banner?.action !== undefined,
			consequential: (_model, props) => props.banner?.action?.consequential === true,
			targetOf: (_model, props) => ({ item: props.record.id }),
		},
	},
})

// --- styles ----------------------------------------------------------------------------------------------

// too narrow for the body and the properties side by side
const stacked = "@container (max-width: 820px)"

const styles = stylex.create({
	root: { containerType: "inline-size", color: color.fg, fontSize: font.base },
	// the body beside the properties; on a phone one column: the title, the properties, then the body
	layout: {
		display: "flex",
		flexDirection: { default: "row", [stacked]: "column" },
		flexWrap: { default: "wrap", [stacked]: "nowrap" },
		alignItems: { default: "flex-start", [stacked]: "stretch" },
		gap: { default: space.xxl, [stacked]: space.lg },
	},
	main: {
		display: { default: "flex", [stacked]: "contents" },
		flexDirection: "column",
		gap: space.lg,
		flexGrow: 1,
		flexBasis: 480,
		minWidth: 0,
	},
	// what the page is shows before its properties
	lead: { order: { default: 0, [stacked]: -2 } },
	trail: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		color: color.faint,
		fontSize: font.sm,
	},
	trailSep: { color: color.faint },
	headerRow: { display: "flex", alignItems: "flex-start", gap: space.md },
	stepper: {
		display: "flex",
		alignItems: "center",
		gap: space.xxs,
		flexShrink: 0,
		marginTop: space.xs,
	},
	stepCount: {
		color: color.faint,
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		paddingInline: space.xs,
	},
	stepButton: {
		display: "grid",
		placeItems: "center",
		width: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		height: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		padding: 0,
		borderWidth: stroke.control,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover:not(:disabled)": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.hover,
			},
		},
		color: { default: color.muted, ":disabled": color.faint },
		fontSize: font.sm,
		cursor: { default: "pointer", ":disabled": "default" },
		opacity: { default: 1, ":disabled": state.disabled },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	activity: {
		display: { default: "flex", ":empty": "none" },
		flexDirection: "column",
		gap: space.md,
	},
	title: {
		flexGrow: 1,
		minWidth: 0,
		margin: 0,
		padding: 0,
		fontSize: font.xxl,
		fontWeight: weight.semibold,
		letterSpacing: "-0.02em",
		lineHeight: 1.3,
		overflowWrap: "anywhere",
	},
	titlePlaceholder: { color: color.muted },
	titleButton: {
		display: "block",
		width: "100%",
		marginInline: `calc(-1 * ${space.xs})`,
		paddingInline: space.xs,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: "inherit",
		font: "inherit",
		textAlign: "start",
		cursor: "text",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	titleInput: {
		boxSizing: "border-box",
		width: "100%",
		marginInline: `calc(-1 * ${space.xs})`,
		paddingInline: space.xs,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: color.panel,
		color: color.fg,
		font: "inherit",
		resize: "none",
		fieldSizing: "content",
		outline: { default: "none", ":focus": "2px solid transparent" },
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.fg}, 0 0 0 3px ${tint.fgWash}`,
	},
	actions: { display: "flex", gap: space.sm, flexShrink: 0 },
	banner: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		minHeight: 44,
		boxSizing: "border-box",
		paddingInline: space.lg,
		paddingBlock: space.sm,
		borderRadius: corner.card,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		boxShadow: elevation.card,
		fontSize: font.sm,
		"::before": {
			content: "''",
			flexShrink: 0,
			width: 8,
			height: 8,
			borderRadius: corner.pill,
			backgroundColor: color.neutral,
		},
	},
	bannerNeutral: {},
	bannerWarning: { "::before": { backgroundColor: color.warning } },
	bannerDanger: { "::before": { backgroundColor: color.danger } },
	bannerText: { flexGrow: 1 },
	aside: {
		// one column beside the body; spanning a tablet-wide row, two
		display: "grid",
		gridTemplateColumns: {
			default: "minmax(0, 1fr)",
			"@container (min-width: 600px) and (max-width: 820px)": "repeat(2, minmax(0, 1fr))",
		},
		columnGap: space.lg,
		rowGap: space.xxs,
		flexGrow: 0,
		flexShrink: 0,
		flexBasis: { default: 320, [stacked]: "auto" },
		maxWidth: "100%",
		boxSizing: "border-box",
		padding: space.sm,
		borderRadius: corner.card,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		boxShadow: elevation.card,
		// stacked (a phone), it comes after the title and before the body, where fields are set first
		order: { default: 0, [stacked]: -1 },
	},
	asideTitle: {
		gridColumnStart: "1",
		gridColumnEnd: "-1",
		margin: 0,
		fontSize: font.sm,
		fontWeight: weight.medium,
		color: color.muted,
	},
	asideToggle: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
		inlineSize: "100%",
		minBlockSize: { default: density.control, "@media (pointer: coarse)": 44 },
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: "inherit",
		font: "inherit",
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	asideChevron: {
		color: color.faint,
		transitionProperty: "rotate",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	asideChevronClosed: { rotate: { default: "-90deg", ":dir(rtl)": "90deg" } },
	row: {
		display: "grid",
		gridTemplateColumns: "104px minmax(0, 1fr)",
		alignItems: "center",
		gap: space.sm,
		minHeight: `calc(${density.row} - 4px)`,
	},
	label: {
		paddingInline: space.sm,
		color: color.muted,
		fontSize: font.sm,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	field: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		minHeight: {
			default: `calc(${density.control} - 2px)`,
			"@media (pointer: coarse)": density.control,
		},
		boxSizing: "border-box",
		paddingInline: space.sm,
		paddingBlock: space.xxs,
		overflow: "hidden",
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.fg,
		font: "inherit",
		textAlign: "start",
		cursor: "default",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transitionProperty: "background-color, opacity",
		transitionDuration: motion.fast,
	},
	fieldLocked: {
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "transparent" },
		},
		color: color.muted,
	},
	fieldPending: { opacity: 0.6 },
	fieldRefused: { boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.danger}` },
	fieldOpen: { backgroundColor: color.hover },
	lock: { marginInlineStart: "auto", color: color.faint, fontSize: font.xs },
	input: {
		boxSizing: "border-box",
		width: "100%",
		height: `calc(${density.control} - 2px)`,
		paddingInline: space.sm,
		borderRadius: corner.control,
		borderWidth: stroke.control,
		borderStyle: "solid",
		borderColor: color.fg,
		backgroundColor: color.panel,
		boxShadow: `0 0 0 3px ${tint.fgWash}`,
		color: color.fg,
		font: "inherit",
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	form: { display: "contents" },
	check: { margin: 0, accentColor: color.accent },
	refusal: {
		gridColumn: "2",
		display: "flex",
		alignItems: "flex-start",
		gap: space.xs,
		paddingInline: space.sm,
		color: color.danger,
		fontSize: font.xs,
		lineHeight: 1.4,
	},
	computedError: { color: color.muted },
	chips: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.xs, minWidth: 0 },
	chipCell: { display: "inline-flex", minWidth: 0, maxWidth: "100%" },
	dismiss: {
		marginInlineStart: "auto",
		borderWidth: 0,
		padding: 0,
		backgroundColor: "transparent",
		color: "inherit",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	skeletonTitle: {
		height: 28,
		width: "60%",
		borderRadius: corner.control,
		backgroundColor: color.hover,
	},
	skeletonLine: { height: 12, borderRadius: corner.tag, backgroundColor: color.hover },
	positioner: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
})

const bannerTone = {
	neutral: styles.bannerNeutral,
	warning: styles.bannerWarning,
	danger: styles.bannerDanger,
}

const focusField = (key: string) =>
	key === TITLE ? HtmlCommand.focus(TitleEditor, silent) : HtmlCommand.focus(Field.at(key), silent)

// --- the component ---------------------------------------------------------------------------------------

export const Detail = /* @__PURE__ */ Html.component({
	name: "Detail",
	props: DetailProps,
	model: DetailModel,
	message: DetailMessage,
	events: DetailEvents,
	slots: ["body", "activity", "footer"],
	reads: { locale: localeSource, toast: { provider: ToastProvider, optional: true } },
	restore: (model) => ({
		...model,
		nonce: makeRequestNonce(),
		editing: null,
		draft: "",
		query: "",
	}),
}).make({
	init: () => ({
		nonce: makeRequestNonce(),
		seq: 0,
		editing: null,
		draft: "",
		query: "",
		pending: [],
		dismissed: [],
		toasted: [],
	}),
	subscriptions: ($) => [
		DetailAgent($),
		($.props.shortcuts ?? []).length > 0 &&
			$.model.editing === null &&
			pageKeys(
				($.props.shortcuts ?? []).map((s) => ({
					key: s.key,
					message: DetailMessage.ClickedProperty({ key: s.field }),
				})),
			),
		RefusalToasts(untoasted($.model.pending, $.props.outcomes, $.model.toasted), (requests) =>
			DetailMessage.RefusedEdits({ requests }),
		),
	],
	update: ($, message) => {
		const props = $.props
		const model = $.model
		const pending = prunePending(model.pending, [props.record], props.outcomes, model.dismissed)
		const closed = { editing: null, draft: "", query: "" }

		const commit = (
			key: string,
			value: Value,
			keepOpen = false,
			history?: { readonly undo: ReadonlyArray<Change>; readonly redo: ReadonlyArray<Change> },
		) => {
			const property = propertyOf(props, key)
			if (property === undefined || lockedReason(props, key) !== undefined) {
				return $.evolve(closed)
			}
			const before = shownValue(model, props, key)
			if (invalidValue(property, value) !== undefined || sameValue(before, value)) {
				return $.evolve(keepOpen ? {} : closed)
			}
			const request = `${model.nonce}.${model.seq}`
			// a new edit starts a new future; an undo or redo passes the history it leaves
			const undo =
				history?.undo ??
				[...(model.undo ?? []), { key, before: before ?? null, after: value }].slice(-50)
			const redo = history?.redo ?? []
			const step = $.evolve({
				editing: keepOpen ? model.editing : null,
				draft: keepOpen ? model.draft : "",
				query: keepOpen ? model.query : "",
				seq: model.seq + 1,
				pending: [...pending, { request, item: props.record.id, key, value }],
				undo,
				redo,
				undone: history === undefined ? "" : (model.undone ?? ""),
			}).emit(DetailEvents.RequestedEdit({ request, item: props.record.id, key, value }))
			if (props.undoToast !== true || history !== undefined) {
				return step
			}
			const shown = (v: Value | undefined) =>
				formatValue(property, v, localeOf($, props.locale)) || "empty"
			return step.send(
				ToastProvider,
				showToast({
					id: `edited:${request}`,
					title: t($, "detail.labelChanged", { label: property.label }),
					description: `${shown(before)} → ${shown(value)}`,
				}),
			)
		}

		/** a choice picked in the open picker */
		const pickOption = (value: string, checked: boolean | undefined) => {
			if (model.editing === null) {
				return $.model
			}
			const key = model.editing
			const property = propertyOf(props, key)
			if (property === undefined) {
				return $.evolve(closed)
			}
			if (value === NEW_CHOICE) {
				// the typed name, as a new choice for this record: the app adds it and gives it to the record
				const label = model.query.trim()
				if (label === "") {
					return $.model
				}
				const ask = DetailEvents.RequestedNewChoice({ key, label, items: [props.record.id] })
				return picksMany(property)
					? $.evolve({ query: "" }).emit(ask)
					: $.evolve(closed).emit(ask).run(focusField(key))
			}
			if (picksMany(property)) {
				const current = shownValue(model, props, key)
				const list = isList(current) ? current : []
				const next =
					checked === false
						? list.filter((v) => v !== value)
						: [...list.filter((v) => v !== value), value]
				return commit(key, next, true)
			}
			return commit(key, pickedValue(property, value === NONE ? null : value)).run(focusField(key))
		}

		return DetailMessage.match(message, {
			ClickedProperty: ({ key }) => {
				const property = propertyOf(props, key)
				if (property === undefined || lockedReason(props, key) !== undefined) {
					return $.model
				}
				if (editorOf(property) === "none") {
					return $.model
				}
				if (editorOf(property) === "toggle") {
					return commit(key, shownValue(model, props, key) !== true)
				}
				if (menuKind(property)) {
					return $.evolve({ editing: key, query: "" })
				}
				return $.evolve({ editing: key, draft: inputText(shownValue(model, props, key)) }).run(
					HtmlCommand.focus(Editor, silent),
				)
			},
			ClickedTitle: () =>
				lockedReason(props, TITLE) !== undefined
					? $.model
					: $.evolve({ editing: TITLE, draft: String(shownValue(model, props, TITLE) ?? "") }).run(
							HtmlCommand.focus(TitleEditor, silent),
						),
			CommittedEdit: ({ key, value }) => commit(key, value),
			UpdatedDraft: ({ text }) => $.evolve({ draft: text }),
			SubmittedDraft: () => {
				if (model.editing === null) {
					return $.model
				}
				const property = propertyOf(props, model.editing)
				if (property === undefined) {
					return $.evolve(closed)
				}
				const value =
					model.editing === TITLE ? model.draft.trim() : parseInput(property, model.draft)
				return model.editing === TITLE && value === ""
					? $.evolve(closed)
					: commit(model.editing, value).run(
							model.editing === TITLE
								? HtmlCommand.focus(Field.at(TITLE), silent)
								: focusField(model.editing),
						)
			},
			PressedEditorEscape: () =>
				model.editing === null
					? $.model
					: $.evolve(closed).run(
							model.editing === TITLE
								? HtmlCommand.focus(Field.at(TITLE), silent)
								: focusField(model.editing),
						),
			BlurredEditor: () => {
				if (model.editing === null) {
					return $.model
				}
				const property = propertyOf(props, model.editing)
				if (property === undefined || menuKind(property)) {
					return $.model
				}
				const value =
					model.editing === TITLE ? model.draft.trim() : parseInput(property, model.draft)
				return model.editing === TITLE && value === ""
					? $.evolve(closed)
					: commit(model.editing, value)
			},
			RequestedCloseEditor: () =>
				model.editing === null ? $.model : $.evolve(closed).run(focusField(model.editing)),
			PickedEditorOption: ({ value, checked }) => pickOption(value, checked),
			RequestedEditorQuery: ({ query }) => {
				// a digit typed into the empty search picks that choice: 1 is the first, 0 the empty one
				const property = model.editing === null ? undefined : propertyOf(props, model.editing)
				if (model.editing === null || property === undefined || !menuKind(property)) {
					return $.evolve({ query })
				}
				const current = shownValue(model, props, model.editing)
				const value = digitPick(choiceItems(property, current, NONE), NONE, model.query, query)
				if (value === undefined) {
					return $.evolve({ query })
				}
				// a digit on a field that holds several ticks or unticks its choice
				return pickOption(
					value,
					picksMany(property) ? !(Array.isArray(current) && current.includes(value)) : undefined,
				)
			},
			ClickedDismissRefusal: ({ request }) =>
				$.evolve({
					dismissed: [...model.dismissed.slice(-49), request],
					pending: pending.filter((e) => e.request !== request),
				}),
			ClickedAction: ({ action }) =>
				(props.actions ?? []).some((a) => a.id === action)
					? $.emit(DetailEvents.RequestedAction({ action, items: [props.record.id] }))
					: $.model,
			ClickedStep: ({ by }) => {
				const to = by === 1 ? props.position?.next : props.position?.previous
				return to === null || to === undefined
					? $.model
					: $.emit(DetailEvents.RequestedOpen({ item: to }))
			},
			ToggledPanel: () => $.evolve({ panelClosed: model.panelClosed !== true }),
			PressedUndo: ({ redo }) => {
				if (model.editing !== null) {
					return $.model
				}
				const from = (redo ? model.redo : model.undo) ?? []
				const change = from.at(-1)
				if (change === undefined) {
					return $.model
				}
				const rest = from.slice(0, -1)
				const to = [...((redo ? model.undo : model.redo) ?? []), change].slice(-50)
				const history = redo ? { undo: to, redo: rest } : { undo: rest, redo: to }
				const target = redo ? change.after : change.before
				const undone = `${redo ? "Redid" : "Undid"} the change to ${propertyOf(props, change.key)?.label ?? change.key}`
				// already there (the app changed it meanwhile): the change still moves, nothing is asked
				return sameValue(shownValue(model, props, change.key), target)
					? $.evolve({ ...history, undone })
					: commit(change.key, target, false, history).evolve({ undone })
			},
			PressedKey: ({ key }) => {
				const to =
					key === "j" ? props.position?.next : key === "k" ? props.position?.previous : undefined
				return model.editing !== null || to === null || to === undefined
					? $.model
					: $.emit(DetailEvents.RequestedOpen({ item: to }))
			},
			ClickedBannerAction: () =>
				props.banner?.action === undefined
					? $.model
					: $.emit(
							DetailEvents.RequestedAction({
								action: props.banner.action.id,
								items: [props.record.id],
							}),
						),
			RefusedEdits: ({ requests }) => {
				const base = $.evolve({
					toasted: [...model.toasted, ...requests.filter((r) => !model.toasted.includes(r))].slice(
						-50,
					),
				})
				const [first, ...rest] = refusalToasts(
					requests,
					model.pending,
					[props.record],
					props.fields,
					props.outcomes,
					NONE_IN_EDITOR,
				)
				if (first === undefined) {
					return base
				}
				let step = base.send(ToastProvider, first)
				for (const toast of rest) {
					step = step.send(ToastProvider, toast)
				}
				return step
			},
		})
	},
	view: (h, model) => {
		const props = h.props
		const item = props.record
		const panel = panelOf(props)
		const editorTriggerId = h.id("editor")
		const refused = refusals(model.pending, props.outcomes).filter(
			(r) => !model.dismissed.includes(r.request),
		)
		const lastRefused = refused.at(-1)
		const editingProperty = model.editing === null ? undefined : propertyOf(props, model.editing)
		const menuOpen = editingProperty !== undefined && menuKind(editingProperty)
		const editingValue = model.editing === null ? null : shownValue(model, props, model.editing)
		const multi = editingProperty !== undefined && picksMany(editingProperty)
		const menuOptions = menuOpen ? choicesOf(editingProperty) : []
		const menuItems: ReadonlyArray<ChoicePickerItem> = menuOpen
			? [
					...choiceItems(editingProperty, editingValue, NONE),
					...newChoiceItem(editingProperty, model.query),
				]
			: []

		if (props.loading === true) {
			return h.div
				.attrs({ "aria-busy": "true", ...sx(styles.root) })
				.children(
					h.div
						.attrs(sx(styles.layout))
						.children(
							h.div
								.attrs(sx(styles.main))
								.children(
									h.div.attrs(sx(styles.skeletonTitle, styles.lead)),
									...[0, 1, 2].map((i) => h.div.key(String(i)).attrs(sx(styles.skeletonLine))),
								),
							h.div
								.attrs(sx(styles.aside))
								.children(
									...[0, 1, 2, 3].map((i) =>
										h.div.key(String(i)).attrs(sx(styles.row, styles.skeletonLine)),
									),
								),
						),
				)
		}

		const titleLocked = lockedReason(props, TITLE)
		const titleShown = shownEdit(model.pending, props.outcomes, item, TITLE)
		const titleText = String(shownValue(model, props, TITLE) ?? "")
		const title =
			model.editing === TITLE
				? h.textarea
						.ref(TitleEditor)
						.attrs({
							rows: "1",
							"aria-label": t(h, "detail.title"),
							placeholder: props.titlePlaceholder,
							...sx(styles.title, styles.titleInput),
						})
						.value(model.draft)
						.on("input", ({ value }) => DetailMessage.UpdatedDraft({ text: value }))
						.on(
							"keydown",
							({ key, shift }) =>
								key === "Escape"
									? DetailMessage.PressedEditorEscape()
									: key === "Enter" && !shift
										? DetailMessage.SubmittedDraft()
										: undefined,
							{ preventDefault: true },
						)
						.on("blur", DetailMessage.BlurredEditor())
				: h.h1.attrs(sx(styles.title)).children(
						titleLocked === undefined
							? h.button
									.ref(Field.at(TITLE))
									.attrs({
										type: "button",
										"aria-label": t(h, "detail.titleTitletextEdit", {
											titleText: titleText === "" ? (props.titlePlaceholder ?? "") : titleText,
										}),
										"aria-busy": titleShown._tag === "Pending" ? "true" : undefined,
										...sx(
											styles.titleButton,
											titleShown._tag === "Pending" && styles.fieldPending,
											titleShown._tag === "Refused" && styles.fieldRefused,
										),
									})
									.on("click", DetailMessage.ClickedTitle())
									.children(
										titleText === "" && props.titlePlaceholder !== undefined
											? h.span.attrs(sx(styles.titlePlaceholder)).children(props.titlePlaceholder)
											: titleText,
									)
							: titleText === ""
								? (props.titlePlaceholder ?? "")
								: titleText,
					)

		const hintPrefix = h.id("hint")
		const triggerButton = (key: string, name: string, style: Record<string, string | undefined>) =>
			h.button.ref(Field.at(key)).attrs({
				type: "button",
				id: model.editing === key ? editorTriggerId : undefined,
				"aria-label": name,
				...style,
			})

		const position = props.position
		const stepper =
			position !== undefined &&
			h.div
				.attrs({ role: "group", "aria-label": t(h, "detail.records"), ...sx(styles.stepper) })
				.children(
					h.span
						.attrs({ "aria-live": "polite", ...sx(styles.stepCount) })
						.children(t(h, "detail.nOfCount", { n: position.index + 1, count: position.count })),
					h.button
						.attrs({
							type: "button",
							"aria-label": t(h, "detail.previousRecord"),
							"aria-keyshortcuts": "K",
							title: t(h, "detail.previousK"),
							disabled: position.previous === null ? "" : undefined,
							...sx(styles.stepButton),
						})
						.on("click", DetailMessage.ClickedStep({ by: -1 }))
						.children(h.span.attrs({ "aria-hidden": "true" }).children("↑")),
					h.button
						.attrs({
							type: "button",
							"aria-label": t(h, "detail.nextRecord"),
							"aria-keyshortcuts": "J",
							title: t(h, "detail.nextJ"),
							disabled: position.next === null ? "" : undefined,
							...sx(styles.stepButton),
						})
						.on("click", DetailMessage.ClickedStep({ by: 1 }))
						.children(h.span.attrs({ "aria-hidden": "true" }).children("↓")),
				)

		return h.div
			.attrs(sx(styles.root))
			.on("keydown", ({ key, editable, ctrl, meta, alt, shift }) =>
				// Mod+Z takes back the last edit made here, Mod+Shift+Z puts it back; a text field keeps its own
				props.undoKeys !== false && !editable && (ctrl || meta) && !alt && key.toLowerCase() === "z"
					? DetailMessage.PressedUndo({ redo: shift })
					: position !== undefined &&
						  !editable &&
						  !ctrl &&
						  !meta &&
						  !alt &&
						  !shift &&
						  (key === "j" || key === "k")
						? DetailMessage.PressedKey({ key })
						: undefined,
			)
			.children(
				h.div
					.attrs({ "aria-live": "polite", ...sx(visuallyHidden) })
					.children(
						lastRefused === undefined
							? (model.undone ?? "")
							: `${propertyOf(props, lastRefused.key)?.label ?? ""}: ${lastRefused.message}`,
					),
				h.div.attrs(sx(styles.layout)).children(
					h.div.attrs(sx(styles.main)).children(
						props.trail !== undefined &&
							props.trail.length > 0 &&
							h.nav
								.attrs({ "aria-label": t(h, "detail.trail"), ...sx(styles.trail, styles.lead) })
								.children(
									...props.trail.flatMap((part, i) => [
										i > 0 &&
											h.span
												.key(`s${i}`)
												.attrs({ "aria-hidden": "true", ...sx(styles.trailSep) })
												.children("›"),
										h.span.key(`p${i}`).children(part),
									]),
								),
						h.div.attrs(sx(styles.headerRow, styles.lead)).children(
							title,
							item.busy !== undefined && BusyMark(h, item.busy),
							stepper,
							(props.actions ?? []).length > 0 &&
								h.div.attrs(sx(styles.actions)).children(
									...(props.actions ?? []).map((a) =>
										h.button
											.key(a.id)
											.attrs({
												type: "button",
												...sx(
													...buttonStyle({
														size: "sm",
														tone: a.tone ?? "neutral",
														emphasis: a.tone === "danger" ? "soft" : "outline",
													}),
												),
											})
											.on("click", DetailMessage.ClickedAction({ action: a.id }))
											.children(a.label),
									),
								),
						),
						titleShown._tag === "Refused" &&
							h.div.attrs(sx(styles.refusal, styles.lead)).children(
								h.span.children(titleShown.message),
								h.button
									.attrs({
										type: "button",
										"aria-label": t(h, "detail.dismiss"),
										...sx(styles.dismiss),
									})
									.on("click", DetailMessage.ClickedDismissRefusal({ request: titleShown.request }))
									.children("×"),
							),
						h.div
							.attrs({
								role: "status",
								...sx(
									liveRegion.quiet,
									styles.banner,
									styles.lead,
									props.banner !== undefined &&
										props.banner !== null &&
										bannerTone[props.banner.tone],
								),
							})
							.children(
								props.banner !== null && props.banner !== undefined
									? [
											h.span.attrs(sx(styles.bannerText)).children(props.banner.text),
											props.banner.action !== undefined &&
												h.button
													.attrs({
														type: "button",
														...sx(
															...buttonStyle({
																size: "sm",
																tone: props.banner.action.tone ?? "neutral",
																emphasis: "outline",
															}),
														),
													})
													.on("click", DetailMessage.ClickedBannerAction())
													.children(props.banner.action.label),
										]
									: null,
							),
						h.slots.body,
						h.div.attrs(sx(styles.activity)).children(h.slots.activity),
						h.slots.footer,
					),
					Menu(h, {
						props: {
							open: menuOpen,
							triggerId: menuOpen ? editorTriggerId : null,
							items: menuItems,
							query: model.query,
							autoHighlight: "always",
							side: "bottom",
							align: "start",
							sideOffset: 4,
						},
						onEmit: only({
							RequestedClose: () => DetailMessage.RequestedCloseEditor(),
							RequestedQuery: ({ query }) => DetailMessage.RequestedEditorQuery({ query }),
							Picked: ({ value, checked }) => DetailMessage.PickedEditorOption({ value, checked }),
						}),
						view: (menu) => {
							const fieldView = (property: Property) => {
								const key = property.key
								const value = shownValue(model, props, key)
								const shown = shownEdit(model.pending, props.outcomes, item, key)
								const locked = lockedReason(props, key)
								const editing = model.editing === key
								const state = item.cells?.[key]
								const name = `${property.label}: ${formatValue(property, value, localeOf(h, props.locale)) || "empty"}`
								const display = [
									property.kind === "checkbox"
										? h.input
												.attrs({
													type: "checkbox",
													tabindex: "-1",
													"aria-hidden": "true",
													disabled: locked === undefined ? undefined : "",
													...sx(styles.check),
												})
												.checked(value === true)
										: isList(value) &&
											  value.length > 1 &&
											  (property.kind === "relation" ||
													property.kind === "attachment" ||
													property.kind === "multiSelect")
											? // a panel has room for every linked record and file: one chip each, wrapping
												h.span.attrs(sx(styles.chips)).children(
													...value.map((one) =>
														h.span
															.key(one)
															.attrs(sx(styles.chipCell))
															.children(
																ValueView(h, {
																	property,
																	value: [one],
																	locale: localeOf(h, props.locale),
																}),
															),
													),
												)
											: ValueView(h, {
													property,
													value,
													locale: localeOf(h, props.locale),
													labelEmpty: true,
												}),
									CellMarks(h, state),
									props.showLocks === true &&
										locked !== undefined &&
										locked !== props.readOnly &&
										h.span.attrs({ "aria-hidden": "true", ...sx(styles.lock) }).children("🔒︎"),
								]
								// why it can't change, or a note on its value, where keyboard and touch reach it
								const note =
									locked ??
									state?.note ??
									(state?.setBy === undefined ? undefined : `Set by ${state.setBy.label}`)
								const hint = note === undefined || editing ? undefined : cellHintId(hintPrefix, key)
								const fieldStyle = sx(
									...cellHintHost,
									styles.field,
									locked !== undefined && styles.fieldLocked,
									shown._tag === "Pending" && styles.fieldPending,
									shown._tag === "Refused" && styles.fieldRefused,
									editing && styles.fieldOpen,
								)
								const field =
									editing && editorOf(property) === "input"
										? h.form
												.attrs(sx(styles.form))
												.on("submit", DetailMessage.SubmittedDraft())
												.children(
													h.input
														.ref(Editor)
														.attrs({
															type: inputType(property),
															inputmode: property.kind === "number" ? "decimal" : undefined,
															placeholder:
																property.kind === "attachment"
																	? t(h, "detail.fileUrlsSeparatedBy")
																	: undefined,
															"aria-label": property.label,
															...sx(styles.input),
														})
														.value(model.draft)
														.on("input", ({ value: text }) => DetailMessage.UpdatedDraft({ text }))
														.on(
															"keydown",
															({ key: pressed }) =>
																pressed === "Escape"
																	? DetailMessage.PressedEditorEscape()
																	: undefined,
															{
																preventDefault: true,
															},
														)
														.on("blur", DetailMessage.BlurredEditor()),
												)
										: editing && menuOpen
											? menu
													// the id goes on the element passed in: Menu reads it there to match `triggerId`
													.trigger({ element: triggerButton(key, name, fieldStyle) })
													.children(...display)
											: triggerButton(key, name, fieldStyle)
													.attrs({
														"aria-disabled": locked === undefined ? undefined : "true",
														"aria-busy": shown._tag === "Pending" ? "true" : undefined,
														"aria-haspopup":
															menuKind(property) && locked === undefined ? "menu" : undefined,
														"aria-pressed":
															editorOf(property) === "toggle" ? `${value === true}` : undefined,
														"aria-describedby": hint,
													})
													.on("click", DetailMessage.ClickedProperty({ key }))
													.children(
														...display,
														hint !== undefined && note !== undefined && CellHint(h, hint, note),
													)
								const refusal = refused.find((r) => r.key === key)
								return h.div
									.key(key)
									.attrs({ role: "group", "aria-label": property.label, ...sx(styles.row) })
									.children(
										h.span
											.attrs({ "aria-hidden": "true", ...sx(styles.label) })
											.children(property.label),
										field,
										property.error !== undefined &&
											h.div
												.attrs({
													"aria-hidden": "true",
													...sx(styles.refusal, styles.computedError),
												})
												.children(h.span.children(property.error)),
										refusal !== undefined &&
											h.div.attrs(sx(styles.refusal)).children(
												h.span.children(refusal.message),
												h.button
													.attrs({
														type: "button",
														"aria-label": t(h, "detail.dismiss"),
														...sx(styles.dismiss),
													})
													.on(
														"click",
														DetailMessage.ClickedDismissRefusal({ request: refusal.request }),
													)
													.children("×"),
											),
									)
							}

							const open = model.panelClosed !== true
							return h.aside
								.attrs({
									"aria-label": props.panelLabel ?? t(h, "detail.properties"),
									...sx(styles.aside),
								})
								.children(
									h.h2.attrs(sx(styles.asideTitle)).children(
										h.button
											.attrs({
												type: "button",
												"aria-expanded": `${open}`,
												...sx(styles.asideToggle),
											})
											.on("click", DetailMessage.ToggledPanel())
											.children(
												props.panelLabel ?? t(h, "detail.properties"),
												h.span
													.attrs({
														"aria-hidden": "true",
														...sx(styles.asideChevron, !open && styles.asideChevronClosed),
													})
													.children("⌄"),
											),
									),
									...(open ? panel.map((property) => fieldView(property)) : []),
									menu
										.positioner(h.div)
										.attrs(sx(styles.positioner))
										.children(
											menu
												.popup(h.div)
												.attrs(sx(motionStyles.popup, choicePickerStyle.popup))
												.children(
													...ChoicePicker(h, menu, {
														label: editingProperty?.label ?? t(h, "detail.filter"),
														placeholder:
															editingProperty === undefined
																? ""
																: t(h, "detail.changeLabel", {
																		label: editingProperty.label.toLowerCase(),
																	}),
														shortcut: props.shortcuts?.find(
															(sc) => sc.field === editingProperty?.key,
														)?.key,
														items: menuItems.map((mi) => ({
															...mi,
															glyph: menuOptions.find((o) => o.value === mi.value)?.glyph,
														})),
														none: NONE,
														multi,
														empty: t(h, "detail.noMatches"),
													}),
												),
										),
								)
						},
					}),
				),
			)
	},
})
