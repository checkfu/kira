import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { formatNumber, middleTruncate } from "./domain/Format.ts"
import { RunStatus } from "./domain/Run.ts"
import { type Style, sx } from "./Sx.ts"
import { color, font, motion, space, corner, elevation } from "./tokens.stylex.ts"
import { DiffStat } from "./DiffStat.ts"

// K-TOOL-CALL-GROUP: a run of an agent's tool calls, folded into one receipt. Folded, it reads like a
// sentence: "Read 4 files, edited 2 files, ran 3 commands". Open, each call is a row in the past
// tense ("Edited src/api/client.ts +12 −4", "Ran bun test 2.4s"). While a call runs, the group stays
// open and its row says what's happening now ("Editing…") with a spinner; once every call is done
// it folds by itself, unless the person opened or closed it. A failed call shows its output.
//
//   ToolCallGroup(h, { key: item.id, props: { id: item.id, calls } })

export const ToolCallKind = Schema.Literals(["read", "search", "list", "edit", "create", "delete", "run", "fetch", "browse", "think", "other"])
export type ToolCallKind = typeof ToolCallKind.Type

export const ToolCall = Schema.Struct({
	id: Schema.String,
	kind: ToolCallKind,
	/** what it acted on: a path, a command, a query, a URL */
	target: Schema.String,
	status: RunStatus,
	/** for an edit or a new file: lines added and removed */
	additions: Schema.optional(Schema.Number),
	deletions: Schema.optional(Schema.Number),
	/** milliseconds it took */
	duration: Schema.optional(Schema.Number),
	/** what it printed or returned, shown under a failed call and when the row opens */
	output: Schema.optional(Schema.String),
	/** words in place of the kind's own, past tense: "Took a screenshot" */
	label: Schema.optional(Schema.String),
})
export type ToolCall = typeof ToolCall.Type

// each kind's words: past, present, and the noun its count takes
const words: Record<ToolCallKind, readonly [past: string, present: string, one: string, other: string]> = {
	read: ["Read", "Reading", "file", "files"],
	search: ["Searched", "Searching", "search", "searches"],
	list: ["Listed", "Listing", "folder", "folders"],
	edit: ["Edited", "Editing", "file", "files"],
	create: ["Created", "Creating", "file", "files"],
	delete: ["Deleted", "Deleting", "file", "files"],
	run: ["Ran", "Running", "command", "commands"],
	fetch: ["Fetched", "Fetching", "page", "pages"],
	browse: ["Opened", "Opening", "page", "pages"],
	think: ["Thought", "Thinking", "time", "times"],
	other: ["Called", "Calling", "tool", "tools"],
}

const order: ReadonlyArray<ToolCallKind> = ["read", "search", "list", "fetch", "browse", "edit", "create", "delete", "run", "think", "other"]

const live = (status: RunStatus) => status === "running" || status === "queued"

/** "Read 4 files, edited 2 files, ran 3 commands": the calls in one sentence, by kind. */
export const toolCallSummary = (calls: ReadonlyArray<ToolCall>, locale?: string) => {
	const parts = order.flatMap((kind) => {
		const n = calls.filter((c) => c.kind === kind).length
		if (n === 0) return []
		const [past, , one, other] = words[kind]
		if (kind === "search") return [`${past} ${n === 1 ? "once" : `${formatNumber(n, locale)} times`}`]
		if (kind === "think") return [`${past} ${n === 1 ? "once" : `${formatNumber(n, locale)} times`}`]
		return [`${past} ${formatNumber(n, locale)} ${n === 1 ? one : other}`]
	})
	return parts.map((p, i) => (i === 0 ? p : p.charAt(0).toLowerCase() + p.slice(1))).join(", ")
}

/** "2.4s", "1m 12s": how long a call took. */
export const formatElapsed = (ms: number) => {
	if (!Number.isFinite(ms) || ms < 0) return "—"
	if (ms < 1000) return `${Math.max(0, Math.round(ms / 100) / 10)}s`
	const s = Math.round(ms / 1000)
	if (s < 60) return `${s}s`
	const m = Math.floor(s / 60)
	if (m < 60) return `${m}m ${s % 60}s`
	return `${Math.floor(m / 60)}h ${m % 60}m`
}

const callWords = (call: ToolCall) => call.label ?? (call.status === "running" || call.status === "queued" ? words[call.kind][1] : words[call.kind][0])

export const ToolCallGroupProps = Schema.Struct({
	/** names the group for agents */
	id: Schema.String,
	calls: Schema.Array(ToolCall),
	agentId: Schema.optional(Schema.String),
	locale: Schema.optional(Schema.String),
})
export type ToolCallGroupProps = typeof ToolCallGroupProps.Type

const ToolCallGroupModel = Schema.Struct({
	/** the person's choice; null follows the calls: open while one runs */
	open: Schema.NullOr(Schema.Boolean),
})
type ToolCallGroupModel = typeof ToolCallGroupModel.Type

const ToolCallGroupMessage = UiSchema.TaggedEnum({ ClickedHeader: {} })

const running = (props: ToolCallGroupProps) => props.calls.some((c) => live(c.status))
const isOpen = (model: ToolCallGroupModel, props: ToolCallGroupProps) => model.open ?? running(props)

const ToolCallGroupAgent = Agent.contract({
	component: "ToolCallGroup",
	message: ToolCallGroupMessage,
	id: (props: ToolCallGroupProps) => props.agentId ?? `tool-calls:${props.id}`,
	label: (_model: ToolCallGroupModel, props) => toolCallSummary(props.calls, props.locale) || "Tool calls",
	snapshot: {
		schema: Schema.Struct({
			open: Schema.Boolean,
			calls: Schema.Array(Schema.Struct({ kind: Schema.String, target: Schema.String, status: Schema.String })),
		}),
		from: (model, props) => ({ open: isOpen(model, props), calls: props.calls.map((c) => ({ kind: c.kind, target: c.target, status: c.status })) }),
	},
	actions: { ClickedHeader: { description: "Open or fold the list of tool calls", consequential: false } },
})

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } })

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", minWidth: 0 },
	header: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		alignSelf: "flex-start",
		paddingBlock: space.xs,
		maxInlineSize: "100%",
		minBlockSize: { default: 28, "@media (pointer: coarse)": 40 },
		paddingInline: space.sm,
		marginInlineStart: `calc(-1 * ${space.sm})`,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", "@media (hover: hover)": { default: "transparent", ":hover": color.hover } },
		color: { default: color.muted, ":hover": color.fg },
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "background-color, color, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	summary: { minWidth: 0, overflowWrap: "anywhere" },
	chevron: { flexShrink: 0, color: color.faint, transitionProperty: "transform", transitionDuration: motion.fast, transitionTimingFunction: motion.easeOut },
	chevronOpen: { transform: "rotate(90deg)" },
	count: { flexShrink: 0, color: color.faint, fontVariantNumeric: "tabular-nums" },
	list: {
		display: "flex",
		flexDirection: "column",
		margin: 0,
		marginBlockStart: space.xxs,
		paddingInlineStart: space.md,
		paddingInlineEnd: 0,
		paddingBlock: 0,
		listStyle: "none",
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		marginInlineStart: space.xs,
	},
	row: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0, minBlockSize: 26, fontSize: font.sm, color: color.muted },
	verb: { flexShrink: 0, color: color.fg, fontWeight: 500 },
	target: {
		flexGrow: 0,
		flexShrink: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontFamily: font.mono,
		fontSize: font.xs,
		paddingInline: space.xs,
		borderRadius: corner.tag,
		backgroundColor: color.raised,
	},
	meta: { flexShrink: 0, marginInlineStart: "auto", color: color.faint, fontSize: font.xs, fontVariantNumeric: "tabular-nums" },
	failed: { color: color.danger },
	queued: { color: color.faint, fontWeight: 400 },
	icon: { flexShrink: 0, color: color.faint },
	spinner: {
		flexShrink: 0,
		color: color.muted,
		animationName: { default: spin, "@media (prefers-reduced-motion: reduce)": "none" },
		animationDuration: "0.9s",
		animationTimingFunction: "linear",
		animationIterationCount: "infinite",
	},
	output: {
		margin: 0,
		marginBlock: space.xs,
		padding: space.md,
		maxBlockSize: 200,
		overflow: "auto",
		borderRadius: corner.control,
		backgroundColor: color.raised,
		fontFamily: font.mono,
		fontSize: font.xs,
		lineHeight: 1.5,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		color: color.fg,
	},
})

const kindIcons: Record<ToolCallKind, string> = {
	read: "M4 2.5h5l3 3v8H4zM9 2.5v3h3",
	search: "m13.5 13.5-3-3M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
	list: "M2.5 4.5h4l1.5 1.5h5.5v6.5h-11z",
	edit: "M10 3l3 3-7 7H3v-3l7-7Z",
	create: "M4 2.5h5l3 3v8H4zM8 8v4M6 10h4",
	delete: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9",
	run: "m3.5 5 3 3-3 3M8 11.5h4.5",
	fetch: "M8 2.5v8m0 0L5 7.5m3 3 3-3M3 13.5h10",
	browse: "M2.5 3.5h11v9h-11zM2.5 6h11",
	think: "M8 2.5a4 4 0 0 0-2.5 7.1V11h5V9.6A4 4 0 0 0 8 2.5ZM6.5 13.5h3",
	other: "M6 3 4 8l2 5M10 3l2 5-2 5",
}

const Icon = <M>(h: Html.H<M>, d: string, ...style: ReadonlyArray<Style>) =>
	h.svg.attrs({ width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", ...sx(...(style.length === 0 ? [styles.icon] : style)) })
		.children(h.path.attrs({ d, stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round", "stroke-linejoin": "round" }))

/** A small turning arc, still when the reader asks for less motion. */
export const Spinner = <M>(h: Html.H<M>, label = "Working") =>
	h.svg.attrs({ width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", role: "img", "aria-label": label, ...sx(styles.spinner) }).children(
		h.circle.attrs({ cx: "8", cy: "8", r: "6", stroke: "currentColor", "stroke-opacity": "0.25", "stroke-width": "1.75" }),
		h.path.attrs({ d: "M14 8a6 6 0 0 0-6-6", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round" }),
	)

/** A path reads best with its file name whole: the middle of a long one goes. */
const shortTarget = (call: ToolCall) =>
	call.kind === "read" || call.kind === "edit" || call.kind === "create" || call.kind === "delete" || call.kind === "list" ? middleTruncate(call.target, 52) : call.target

export const ToolCallGroup = Html.component({
	name: "ToolCallGroup",
	props: ToolCallGroupProps,
	model: ToolCallGroupModel,
	message: ToolCallGroupMessage,
}).make({
	init: () => ({ open: null }),
	subscriptions: ($) => [ToolCallGroupAgent($)],
	update: {
		ClickedHeader: ($) => $.evolve({ open: !isOpen($.model, $.props) }),
	},
	view: (h, model) => {
		const props = h.props
		const open = isOpen(model, props)
		const current = props.calls.find((c) => c.status === "running") ?? props.calls.find((c) => live(c.status))
		const failed = props.calls.filter((c) => c.status === "failed").length
		const listId = h.id("calls")
		return h.div.attrs(sx(styles.root)).children(
			h.button.attrs({ type: "button", "aria-expanded": `${open}`, "aria-controls": listId, ...sx(styles.header) })
				.on("click", ToolCallGroupMessage.ClickedHeader())
				.children(
					current !== undefined ? Spinner(h, "Running") : Icon(h, "m6 4 4 4-4 4", styles.chevron, open && styles.chevronOpen),
					h.span.attrs(sx(styles.summary)).children(
						current !== undefined ? `${callWords(current)} ${shortTarget(current)}` : toolCallSummary(props.calls, props.locale),
					),
					failed > 0 && h.span.attrs(sx(styles.count, styles.failed)).children(`${formatNumber(failed, props.locale)} failed`),
					current !== undefined && props.calls.length > 1 && h.span.attrs(sx(styles.count)).children(`${formatNumber(props.calls.length, props.locale)} calls`),
				),
			open && h.ol.attrs({ id: listId, "aria-label": "Tool calls", ...sx(styles.list) }).children(
				props.calls.map((call) => {
					const hasStat = call.additions !== undefined || call.deletions !== undefined
					return h.li.key(call.id).children(
						h.div.attrs(sx(styles.row)).children(
							call.status === "running" ? Spinner(h, "Running") : Icon(h, kindIcons[call.kind], styles.icon, call.status === "failed" && styles.failed),
							h.span.attrs(sx(styles.verb, call.status === "failed" && styles.failed, call.status === "queued" && styles.queued)).children(callWords(call)),
							call.target !== "" && h.code.attrs({ title: call.target, ...sx(styles.target) }).children(shortTarget(call)),
							hasStat && DiffStat(h, { additions: call.additions ?? 0, deletions: call.deletions ?? 0, hideZero: true, ...(props.locale === undefined ? {} : { locale: props.locale }) }),
							h.span.attrs(sx(styles.meta)).children(
								call.status === "failed" ? "Failed" : call.status === "waiting" ? "Waiting for you" : call.status === "queued" ? "Next" : call.status === "stopped" ? "Stopped"
									: call.duration !== undefined ? formatElapsed(call.duration) : "",
							),
						),
						call.status === "failed" && call.output !== undefined && h.pre.attrs(sx(styles.output)).children(call.output),
					)
				}),
			),
		)
	},
})
