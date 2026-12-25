import { Html } from "effect/ui/html"
import type { View } from "effect/ui"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { formatNumber } from "./domain/Format.ts"
import type { ToolCall, ToolCallKind } from "./domain/ToolCall.ts"
import {
	callWords,
	isOpen,
	live,
	shortTarget,
	ToolCallGroupLogic,
	ToolCallGroupMessage,
	toolCallSummary,
} from "./ToolCallGroup.core.ts"
import type { ToolCallGroupModel, ToolCallGroupProps } from "./ToolCallGroup.core.ts"
import { formatElapsed } from "./domain/Time.ts"
import { spinning } from "./Loop.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import {
	color,
	corner,
	font,
	leading,
	motion,
	space,
	stroke,
	density,
	weight,
	family,
} from "./tokens.stylex.ts"
import { DiffStat } from "./DiffStat.ts"
import { iconStroke } from "./IconStroke.ts"
import { given, labels, localeOf } from "./Locale.ts"
import { toolCallGroupLabels } from "./locale/en/toolCallGroup.ts"

const { t } = labels(toolCallGroupLabels)

// Tool Call Group: a run of an agent's tool calls, folded into one receipt. Folded, it reads like a
// sentence: "Read 4 files, edited 2 files, ran 3 commands". Open, each call is a row in the past
// tense ("Edited src/api/client.ts +12 −4", "Ran bun test 2.4s"). While a call runs, the group stays
// open and its row says what's happening now ("Editing…") with a spinner; once every call is done
// it folds by itself, unless the person opened or closed it. A failed call shows its output.
//
//   ToolCallGroup(h, { key: item.id, props: { id: item.id, calls } })

export {
	callWords,
	ToolCall,
	ToolCallGroupLogic,
	ToolCallGroupProps,
	ToolCallKind,
	toolCallSummary,
} from "./ToolCallGroup.core.ts"
export { formatElapsed }

const ToolCallGroupAgent = Agent.contract({
	component: "ToolCallGroup",
	message: ToolCallGroupMessage,
	id: (props: ToolCallGroupProps) => props.agentId ?? `tool-calls:${props.id}`,
	label: (_model: ToolCallGroupModel, props) =>
		toolCallSummary(props.calls, props.locale) || "Tool calls",
	snapshot: {
		schema: Schema.Struct({
			open: Schema.Boolean,
			calls: Schema.Array(
				Schema.Struct({ kind: Schema.String, target: Schema.String, status: Schema.String }),
			),
		}),
		from: (model, props) => ({
			open: isOpen(model, props),
			calls: props.calls.map((c) => ({ kind: c.kind, target: c.target, status: c.status })),
		}),
	},
	actions: {
		ClickedHeader: { description: "Open or fold the list of tool calls", consequential: false },
	},
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", minWidth: 0 },
	header: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		alignSelf: "flex-start",
		paddingBlock: space.xs,
		maxInlineSize: "100%",
		minBlockSize: { default: 28, "@media (pointer: coarse)": density.control },
		paddingInline: space.sm,
		marginInlineStart: `calc(-1 * ${space.sm})`,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "background-color, color, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	summary: { minWidth: 0, overflowWrap: "anywhere" },
	chevron: {
		flexShrink: 0,
		color: color.faint,
		transitionProperty: "transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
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
		borderInlineStartWidth: stroke.hairline,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		marginInlineStart: space.xs,
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		minBlockSize: 26,
		fontSize: font.sm,
		color: color.muted,
	},
	verb: { flexShrink: 0, color: color.fg, fontWeight: weight.medium },
	target: {
		flexGrow: 0,
		flexShrink: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontFamily: family.mono,
		fontSize: font.xs,
		paddingInline: space.xs,
		borderRadius: corner.tag,
		backgroundColor: color.raised,
	},
	meta: {
		flexShrink: 0,
		marginInlineStart: "auto",
		color: color.faint,
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
	},
	failed: { color: color.danger },
	queued: { color: color.faint, fontWeight: weight.regular },
	icon: { flexShrink: 0, color: color.faint },
	spinner: {
		flexShrink: 0,
		color: color.muted,
	},
	steps: { marginInlineStart: space.xl, fontSize: font.sm, color: color.muted },
	stepsSummary: {
		cursor: "pointer",
		paddingBlock: space.xs,
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
		overflowWrap: "anywhere",
	},
	output: {
		margin: 0,
		marginBlock: space.xs,
		padding: space.md,
		maxBlockSize: 200,
		overflow: "auto",
		overscrollBehavior: "contain",
		borderRadius: corner.control,
		backgroundColor: color.raised,
		fontFamily: family.mono,
		fontSize: font.xs,
		lineHeight: leading.body,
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
	helper: "M8 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3.5 13.5a4.5 4.5 0 0 1 9 0",
	think: "M8 2.5a4 4 0 0 0-2.5 7.1V11h5V9.6A4 4 0 0 0 8 2.5ZM6.5 13.5h3",
	other: "M6 3 4 8l2 5M10 3l2 5-2 5",
}

const Icon = <M>(h: Html.H<M>, d: string, ...style: ReadonlyArray<Style>) =>
	h.svg
		.attrs({
			width: "14",
			height: "14",
			viewBox: "0 0 16 16",
			fill: "none",
			"aria-hidden": "true",
			...sx(...(style.length === 0 ? [styles.icon] : style)),
		})
		.children(
			h.path.attrs({
				d,
				stroke: "currentColor",
				"stroke-width": "1.4",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
				...sx(iconStroke.w140),
			}),
		)

/** A small turning arc, still when the reader asks for less motion. */
export const Spinner = <M>(h: Html.H<M>, label = "Working") =>
	h.svg
		.attrs({
			width: "14",
			height: "14",
			viewBox: "0 0 16 16",
			fill: "none",
			role: "img",
			"aria-label": label,
			...sx(styles.spinner, spinning),
		})
		.children(
			h.circle.attrs({
				cx: "8",
				cy: "8",
				r: "6",
				stroke: "currentColor",
				"stroke-opacity": "0.25",
				"stroke-width": "1.75",
				...sx(iconStroke.w175),
			}),
			h.path.attrs({
				d: "M14 8a6 6 0 0 0-6-6",
				stroke: "currentColor",
				"stroke-width": "1.75",
				"stroke-linecap": "round",
				...sx(iconStroke.w175),
			}),
		)

/** One call: what it did and to what, how it went, and what its helper did where it started one. */
const callRow = <M>(h: Html.H<M>, call: ToolCall, locale: string | undefined): View.Content<M> => {
	const hasStat = call.additions !== undefined || call.deletions !== undefined
	return h.li.key(call.id).children(
		h.div.attrs(sx(styles.row)).children(
			call.status === "running"
				? Spinner(h, "Running")
				: Icon(h, kindIcons[call.kind], styles.icon, call.status === "failed" && styles.failed),
			h.span
				.attrs(
					sx(
						styles.verb,
						call.status === "failed" && styles.failed,
						call.status === "queued" && styles.queued,
					),
				)
				.children(callWords(call)),
			call.target !== "" &&
				h.code.attrs({ title: call.target, ...sx(styles.target) }).children(shortTarget(call)),
			hasStat &&
				DiffStat(h, {
					additions: call.additions ?? 0,
					deletions: call.deletions ?? 0,
					hideZero: true,
					...given("locale", locale),
				}),
			h.span
				.attrs(sx(styles.meta))
				.children(
					call.status === "failed"
						? t(h, "toolCallGroup.failed")
						: call.status === "refused"
							? t(h, "toolCallGroup.denied")
							: call.status === "skipped"
								? t(h, "toolCallGroup.notRun")
								: call.status === "waiting"
									? t(h, "toolCallGroup.waitingForYou")
									: call.status === "held"
										? t(h, "toolCallGroup.waitsForApproval")
										: call.status === "queued"
											? t(h, "toolCallGroup.next")
											: call.status === "stopped"
												? t(h, "toolCallGroup.stopped")
												: call.note !== undefined
													? call.note
													: call.duration !== undefined
														? formatElapsed(call.duration)
														: "",
				),
		),
		(call.status === "failed" || call.status === "refused") &&
			call.output !== undefined &&
			h.pre.attrs(sx(styles.output)).children(call.output),
		call.steps !== undefined && stepsView(h, call.steps, locale),
	)
}

/** What a helper did, folded to a line that says what it does now, or did in all. */
const stepsView = <M>(
	h: Html.H<M>,
	steps: ReadonlyArray<ToolCall>,
	locale: string | undefined,
): View.Content<M> => {
	const current = steps.findLast((step) => live(step.status))
	return h.details
		.attrs(sx(styles.steps))
		.children(
			h.summary
				.attrs(sx(styles.stepsSummary))
				.children(
					current === undefined
						? toolCallSummary(steps, locale, h)
						: `${callWords(current)} ${shortTarget(current)}`,
				),
			h.ol
				.attrs({ "aria-label": t(h, "toolCallGroup.toolCalls"), ...sx(styles.list) })
				.children(steps.map((step) => callRow(h, step, locale))),
		)
}

export const ToolCallGroup = /* @__PURE__ */ Html.component(ToolCallGroupLogic).make({
	subscriptions: ($) => [ToolCallGroupAgent($)],
	view: (h, model) => {
		const props = h.props
		const open = isOpen(model, props)
		const current =
			props.calls.find((c) => c.status === "running") ?? props.calls.find((c) => live(c.status))
		// nothing runs, and the session waits on its ask: the header says what it wants, with no spinner.
		// A call kira held for approval is said in the summary ("1 waits for approval"), never as
		// failed. SEEN: a bot's held command read "· 1 failed" in red
		const waiting =
			current === undefined ? props.calls.find((c) => c.status === "waiting") : undefined
		const failed = props.calls.filter((c) => c.status === "failed").length
		const listId = h.id("calls")
		return h.div.attrs(sx(styles.root)).children(
			h.button
				.attrs({
					type: "button",
					"aria-expanded": `${open}`,
					"aria-controls": listId,
					...sx(styles.header),
				})
				.on("click", ToolCallGroupMessage.ClickedHeader())
				.children(
					current !== undefined
						? Spinner(h, "Running")
						: Icon(h, "m6 4 4 4-4 4", styles.chevron, open && styles.chevronOpen),
					h.span
						.attrs(sx(styles.summary))
						.children(
							current !== undefined
								? `${callWords(current)} ${shortTarget(current)}`
								: waiting !== undefined
									? `${callWords(waiting)} ${shortTarget(waiting)}`
									: toolCallSummary(props.calls, localeOf(h, props.locale), h),
						),
					failed > 0 &&
						h.span.attrs(sx(styles.count, styles.failed)).children(
							t(h, "toolCallGroup.formatnumberFailed", {
								formatNumber: formatNumber(failed, localeOf(h, props.locale)),
							}),
						),
					current !== undefined &&
						props.calls.length > 1 &&
						h.span.attrs(sx(styles.count)).children(
							t(h, "toolCallGroup.formatnumberCalls", {
								formatNumber: formatNumber(props.calls.length, localeOf(h, props.locale)),
							}),
						),
				),
			open &&
				h.ol
					.attrs({ id: listId, "aria-label": t(h, "toolCallGroup.toolCalls"), ...sx(styles.list) })
					.children(props.calls.map((call) => callRow(h, call, localeOf(h, props.locale)))),
		)
	},
})
