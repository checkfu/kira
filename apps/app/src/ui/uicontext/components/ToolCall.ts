import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { CopyButton } from "./CopyButton.ts"
import { formatCount } from "./domain/Format.ts"
import { RunStatus } from "./domain/Run.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, font, motion, space, corner } from "./tokens.stylex.ts"
import { Citation } from "./Cite.ts"

// K-TOOL-CALL: what an assistant's tools did, as calm one-line rows in its answer. A finished call
// reads in the past tense with what it found ("Searched the web · 8 sources"); a running one reads
// in the present, greyed, with a sweep of light ("Searching the web"). Each row is a native
// <details>, closed by default: opening it shows the sources the call read, or its input and
// result. Several calls in a row fold under one line ("3 tool calls") once they've all finished, so
// a long answer keeps its prose up front.
//
//   ToolCalls(h, { calls: message.calls, key: message.id })

/** One call to a tool: a web search, a page read, a calendar lookup, code that ran. */
export const ToolCall = Schema.Struct({
	id: Schema.String,
	/** what it did, in the past tense: "Searched the web", "Read 3 pages" */
	title: Schema.String,
	/** what it's doing, in the present tense, while it runs: "Searching the web" */
	active: Schema.optional(Schema.String),
	status: RunStatus,
	/** which tool, for its mark: web, read, code, files, calendar, mail, or the app's word */
	tool: Schema.optional(Schema.String),
	/** what it found, short: "8 sources", "4 results"; counted from `sources` when left out */
	summary: Schema.optional(Schema.String),
	/** the call's input and result, already formatted (often JSON) */
	input: Schema.optional(Schema.String),
	result: Schema.optional(Schema.String),
	/** what to call the input and the result when the row opens; "Input" and "Result" by default */
	inputLabel: Schema.optional(Schema.String),
	resultLabel: Schema.optional(Schema.String),
	/** already formatted: "1.2s" */
	duration: Schema.optional(Schema.String),
	/** for a failed or refused call: what went wrong, in a sentence, shown without opening it */
	error: Schema.optional(Schema.String),
	/** what it read: shown as a list when the row opens */
	sources: Schema.optional(Schema.Array(Citation)),
})
export type ToolCall = typeof ToolCall.Type

// Each tool's mark on a 16-pixel grid with a 1.4 stroke.
const toolPaths: ReadonlyMap<string, string> = new Map([
	[
		"web",
		"M8 2.25a5.75 5.75 0 1 0 0 11.5 5.75 5.75 0 0 0 0-11.5z M2.5 8h11 M8 2.25c1.6 1.6 2.4 3.5 2.4 5.75S9.6 12.15 8 13.75C6.4 12.15 5.6 10.25 5.6 8S6.4 3.85 8 2.25z",
	],
	["search", "M7 2.75a4.25 4.25 0 1 0 0 8.5 4.25 4.25 0 0 0 0-8.5z M10.1 10.1l3.15 3.15"],
	["read", "M4 1.75h5.5l2.75 2.75v9.75H4z M9.5 1.75V4.5h2.75 M6 8h4 M6 10.5h4"],
	["code", "M5.5 4.5 2 8l3.5 3.5 M10.5 4.5 14 8l-3.5 3.5"],
	["files", "M2 4.25a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"],
	["calendar", "M2.75 3.75h10.5v9.5H2.75z M2.75 6.75h10.5 M5.5 2v3 M10.5 2v3"],
	["mail", "M2.25 3.75h11.5v8.5H2.25z M2.5 4.25 8 8.5l5.5-4.25"],
	[
		"data",
		"M8 2.25c3 0 5.25.9 5.25 2s-2.25 2-5.25 2-5.25-.9-5.25-2 2.25-2 5.25-2z M2.75 4.25v7.5c0 1.1 2.25 2 5.25 2s5.25-.9 5.25-2v-7.5 M2.75 8c0 1.1 2.25 2 5.25 2s5.25-.9 5.25-2",
	],
])
const TOOL =
	"M9.75 2.5a3 3 0 0 0-2.9 3.8L2.5 10.65a1.3 1.3 0 0 0 1.85 1.85L8.7 8.15a3 3 0 0 0 3.8-2.9l-1.5 1.5-1.75-.5-.5-1.75z"

const styles = stylex.create({
	list: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		margin: 0,
		padding: 0,
		listStyle: "none",
		minWidth: 0,
	},
	call: {
		minWidth: 0,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		overflow: "hidden",
	},
	summary: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		minHeight: { default: 40, "@media (pointer: coarse)": 44 },
		paddingInline: space.md,
		boxSizing: "border-box",
		listStyle: "none",
		"::-webkit-details-marker": { display: "none" },
		cursor: "pointer",
		fontSize: font.sm,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover)": { default: "transparent", ":hover": color.hover },
		},
		transitionProperty: "background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
	},
	still: { cursor: "default", backgroundColor: "transparent" },
	mark: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 24,
		height: 24,
		borderRadius: corner.tag,
		boxShadow: `inset 0 0 0 1px ${color.line}`,
		backgroundColor: color.raised,
		color: color.muted,
	},
	title: {
		flexGrow: 1,
		minWidth: 0,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	// a running call: grey words with a sweep of light passing through them
	running: {
		color: "transparent",
		backgroundImage: `linear-gradient(90deg, ${color.faint} 0%, ${color.faint} 40%, ${color.fg} 50%, ${color.faint} 60%, ${color.faint} 100%)`,
		backgroundSize: "250% 100%",
		backgroundClip: "text",
		animationName: {
			default: stylex.keyframes({
				"0%": { backgroundPosition: "100% 0" },
				"100%": { backgroundPosition: "0% 0" },
			}),
			"@media (prefers-reduced-motion: reduce)": "none",
		},
		animationDuration: "1.8s",
		animationTimingFunction: "linear",
		animationIterationCount: "infinite",
	},
	failed: { color: color.danger },
	meta: {
		flexShrink: 0,
		color: color.faint,
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
	},
	chevron: {
		flexShrink: 0,
		width: 12,
		height: 12,
		color: color.faint,
		transitionProperty: "transform",
		transitionDuration: motion.move,
		transitionTimingFunction: motion.easeOut,
		transform: { default: "rotate(0deg)", [stylex.when.ancestor("[open]")]: "rotate(180deg)" },
	},
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		paddingInline: space.md,
		paddingBottom: space.md,
		paddingTop: space.xs,
		borderTopWidth: 1,
		borderTopStyle: "solid",
		borderTopColor: color.line,
	},
	sources: {
		display: "flex",
		flexDirection: "column",
		margin: 0,
		padding: 0,
		paddingTop: space.xs,
		listStyle: "none",
	},
	source: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		minWidth: 0,
		minHeight: 32,
		fontSize: font.sm,
	},
	favicon: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 18,
		height: 18,
		borderRadius: corner.pill,
		backgroundColor: color.selected,
		color: color.muted,
		fontSize: 10,
		fontWeight: 600,
		textTransform: "uppercase",
	},
	sourceTitle: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
		textUnderlineOffset: 2,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		borderRadius: corner.tag,
	},
	host: {
		flexShrink: 0,
		maxWidth: "40%",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.faint,
		fontSize: font.xs,
	},
	payloadHead: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
		minHeight: 28,
	},
	label: { fontSize: font.xs, fontWeight: 500, color: color.muted },
	code: {
		margin: 0,
		padding: `${space.sm} ${space.md}`,
		maxHeight: 240,
		overflow: "auto",
		borderRadius: corner.control,
		backgroundColor: color.raised,
		boxShadow: `inset 0 0 0 1px ${color.line}`,
		fontFamily: font.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	error: {
		margin: 0,
		paddingInline: space.md,
		paddingBottom: space.md,
		fontSize: font.sm,
		color: color.danger,
		overflowWrap: "anywhere",
	},
	// several finished calls under one quiet line
	group: { minWidth: 0 },
	groupSummary: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		minHeight: { default: 28, "@media (pointer: coarse)": 44 },
		paddingInline: space.xs,
		marginInlineStart: `calc(-1 * ${space.xs})`,
		borderRadius: corner.tag,
		listStyle: "none",
		"::-webkit-details-marker": { display: "none" },
		cursor: "pointer",
		color: { default: color.muted, ":hover": color.fg },
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
		transitionProperty: "color",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	groupChevron: {
		width: 12,
		height: 12,
		transitionProperty: "transform",
		transitionDuration: motion.move,
		transitionTimingFunction: motion.easeOut,
		transform: { default: "rotate(0deg)", [stylex.when.ancestor("[open]")]: "rotate(90deg)" },
	},
	groupBody: { paddingTop: space.sm },
})

const icon = <M>(h: Html.H<M>, d: string, style: Style, size = 14) =>
	h.svg
		.attrs({
			viewBox: "0 0 16 16",
			width: String(size),
			height: String(size),
			fill: "none",
			"aria-hidden": "true",
			...sx(style),
		})
		.children(
			h.path.attrs({
				d,
				stroke: "currentColor",
				"stroke-width": "1.4",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
			}),
		)

/** "8 sources": what a call shows at its end, from its own words or its sources. */
export const callSummary = (call: Pick<ToolCall, "summary" | "sources">) =>
	call.summary ??
	(call.sources !== undefined && call.sources.length > 0
		? formatCount(call.sources.length, "source")
		: undefined)

/** The host a source lives on, for its line: "docs.example.dev". */
export const hostOf = (citation: Citation) => {
	if (citation.source !== undefined) {
		return citation.source
	}
	const match = /^https?:\/\/(?:www\.)?([^/?#]+)/iu.exec(citation.href ?? "")
	return match?.[1]
}

const running = (call: ToolCall) => call.status === "running" || call.status === "queued"

/** What a call says right now: present tense while it runs, past tense after. */
export const callLabel = (call: ToolCall) =>
	running(call) ? (call.active ?? call.title) : call.title

const Payload = <M>(h: Html.H<M>, key: string, label: string, value: string) => [
	h.div.attrs(sx(styles.payloadHead)).children(
		h.span.attrs(sx(styles.label)).children(label),
		CopyButton(h, {
			key,
			props: { value, label: "Copy", accessibleName: `Copy ${label.toLowerCase()}` },
		}),
	),
	h.pre.attrs(sx(styles.code)).children(value),
]

/** A source the call read: its first letter, title as a link, and host. */
const SourceRow = <M>(h: Html.H<M>, citation: Citation) => {
	const host = hostOf(citation)
	return h.li
		.key(citation.id)
		.attrs(sx(styles.source))
		.children(
			h.span
				.attrs({ "aria-hidden": "true", ...sx(styles.favicon) })
				.children((host ?? citation.title).slice(0, 1)),
			citation.href === undefined || citation.unavailable === true
				? h.span.attrs(sx(styles.sourceTitle)).children(citation.title)
				: h.a
						.attrs({
							href: citation.href,
							target: "_blank",
							rel: "noopener noreferrer",
							...sx(styles.sourceTitle),
						})
						.children(citation.title),
			host !== undefined && h.span.attrs(sx(styles.host)).children(host),
		)
}

/** One call as a row; opening it shows what it read, or its input and result. */
export const ToolCallRow = <M>(
	h: Html.H<M>,
	call: ToolCall,
	options: { readonly key?: string } = {},
) => {
	const live = running(call)
	const sources = call.sources ?? []
	const opens =
		!live && (sources.length > 0 || call.input !== undefined || call.result !== undefined)
	const meta = live ? undefined : callSummary(call)
	const prefix = `${options.key ?? "tool"}:${call.id}`
	const head = [
		h.span.attrs(sx(styles.mark)).children(icon(h, toolPaths.get(call.tool ?? "") ?? TOOL, null)),
		h.span
			.attrs({
				"aria-live": live ? "polite" : undefined,
				...sx(styles.title, live && styles.running, call.status === "failed" && styles.failed),
			})
			.children(callLabel(call)),
		meta !== undefined && h.span.attrs(sx(styles.meta)).children(meta),
		call.duration !== undefined &&
			meta === undefined &&
			!live &&
			h.span.attrs(sx(styles.meta)).children(call.duration),
	]
	const error =
		call.error !== undefined &&
		call.error.trim() !== "" &&
		h.p.attrs({ role: "alert", ...sx(styles.error) }).children(call.error)
	if (!opens) {
		return h.div
			.key(call.id)
			.attrs({ "aria-busy": live ? "true" : undefined, ...sx(styles.call) })
			.children(h.div.attrs(sx(styles.summary, styles.still)).children(...head), error)
	}
	return h.details
		.key(call.id)
		.attrs(sx(styles.call, stylex.defaultMarker()))
		.children(
			h.summary
				.attrs(sx(styles.summary))
				.children(...head, icon(h, "M4 6l4 4 4-4", styles.chevron, 12)),
			h.div
				.attrs(sx(styles.body))
				.children(
					sources.length > 0 &&
						h.ul
							.attrs({ "aria-label": "Sources", ...sx(styles.sources) })
							.children(...sources.map((s) => SourceRow(h, s))),
					sources.length === 0 &&
						call.input !== undefined &&
						Payload(h, `${prefix}:input`, call.inputLabel ?? "Input", call.input),
					sources.length === 0 &&
						call.result !== undefined &&
						Payload(h, `${prefix}:result`, call.resultLabel ?? "Result", call.result),
				),
			error,
		)
}

/**
 * An answer's tool calls, in order. One call, or any still running, shows as rows; several
 * finished calls fold under "3 tool calls", which opens to the rows.
 */
export const ToolCalls = <M>(
	h: Html.H<M>,
	options: {
		readonly calls: ReadonlyArray<ToolCall>
		/** names this list's rows among others in the same view */
		readonly key?: string
		/** the list's accessible name; "Tool calls" by default */
		readonly label?: string
	},
) => {
	const { calls } = options
	const label = options.label ?? "Tool calls"
	const rows = h.ul
		.attrs({ "aria-label": label, ...sx(styles.list) })
		.children(
			...calls.map((call) =>
				h.li
					.key(call.id)
					.children(ToolCallRow(h, call, options.key === undefined ? {} : { key: options.key })),
			),
		)
	if (calls.length < 2 || calls.some(running)) {
		return rows
	}
	const found = new Set(calls.flatMap((c) => (c.sources ?? []).map((s) => s.href ?? s.id))).size
	return h.details
		.attrs(sx(styles.group, stylex.defaultMarker()))
		.children(
			h.summary
				.attrs(sx(styles.groupSummary))
				.children(
					formatCount(calls.length, "tool call"),
					found > 0 && ` · ${formatCount(found, "source")}`,
					icon(h, "M6 4l4 4-4 4", styles.groupChevron, 12),
				),
			h.div.attrs(sx(styles.groupBody)).children(rows),
		)
}
