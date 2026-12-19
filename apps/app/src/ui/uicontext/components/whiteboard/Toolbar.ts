import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import type { CanvasTool } from "../canvas/Viewport.ts"
import { formatKeys, spokenKeys } from "../Kbd.ts"
import { Menu } from "../Menu.ts"
import { sx } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import { color, font, space, weight } from "../tokens.stylex.ts"
import { chrome } from "./chrome.ts"
import { Icon } from "./icons.ts"
import type { IconName } from "./icons.ts"

// The board's Toolbar: every tool in one row, each with the digit that picks it, a lock that keeps
// the tool picked after drawing, and the Assistant at the end. On a phone the everyday tools stay and
// the rest move into More. Tool switches don't animate: people make them dozens of times an hour.

export interface BoardTool {
	readonly tool: CanvasTool
	readonly label: string
	readonly icon: IconName
	/** the digit that picks it */
	readonly digit?: string
	/** a letter that also picks it: "r", "shift+l" */
	readonly key?: string
}

export const boardTools: ReadonlyArray<BoardTool> = [
	{ tool: "hand", label: "Hand", icon: "hand", key: "h" },
	{ tool: "select", label: "Select", icon: "select", digit: "1", key: "v" },
	{ tool: "rect", label: "Rectangle", icon: "rect", digit: "2", key: "r" },
	{ tool: "diamond", label: "Diamond", icon: "diamond", digit: "3", key: "d" },
	{ tool: "ellipse", label: "Ellipse", icon: "ellipse", digit: "4", key: "o" },
	{ tool: "arrow", label: "Arrow", icon: "arrow", digit: "5", key: "a" },
	{ tool: "line", label: "Line", icon: "line", digit: "6", key: "l" },
	{ tool: "pen", label: "Draw", icon: "pen", digit: "7", key: "p" },
	{ tool: "text", label: "Text", icon: "text", digit: "8", key: "t" },
	{ tool: "image", label: "Image", icon: "image", digit: "9" },
	{ tool: "eraser", label: "Eraser", icon: "eraser", digit: "0", key: "e" },
]

export const extraTools: ReadonlyArray<BoardTool> = [
	{ tool: "sticky", label: "Sticky note", icon: "sticky", key: "n" },
	{ tool: "frame", label: "Frame", icon: "frame", key: "f" },
	{ tool: "laser", label: "Laser", icon: "laser", key: "k" },
]

/** On a phone: the tools that stay in the bar, the last giving its place to one picked from More. */
const phoneTools: ReadonlyArray<CanvasTool> = ["select", "pen", "sticky", "rect", "arrow"]

/**
 * A phone's bar with this tool in hand: always as many, so what follows them stays on the screen.
 * The pen's own button, once a stylus has been used, takes the place of one.
 */
const phoneBar = (inHand: CanvasTool, penSeen: boolean): ReadonlyArray<CanvasTool> => {
	const kept = penSeen ? phoneTools.slice(0, -1) : phoneTools
	return kept.includes(inHand) ? kept : [...kept.slice(0, -1), inHand]
}

const styles = stylex.create({
	bar: { maxWidth: "100%", overflowX: "auto", scrollbarWidth: "none" },
	assistant: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		width: "auto",
		paddingInline: space.sm,
		fontSize: font.sm,
		fontWeight: weight.medium,
	},
	more: { flexShrink: 0 },
	badge: {
		position: "absolute",
		insetBlockEnd: 2,
		insetInlineEnd: 3,
		display: { default: "block", "@media (pointer: coarse)": "none" },
		fontSize: font.xxs,
		lineHeight: 1,
		color: color.muted,
		pointerEvents: "none",
	},
})

const name = (t: BoardTool) => [t.digit, t.key].filter((k): k is string => k !== undefined)

export interface ToolbarOptions<M> {
	readonly tool: CanvasTool
	readonly locked: boolean
	readonly onToolChange: (tool: CanvasTool) => M
	readonly onLock: M
	/** the assistant's button; left out, the bar has none */
	readonly assistant?: { readonly open: boolean; readonly onToggle: M }
	/**
	 * the look of what is picked, a press away: a phone's bar has it, where the look is a sheet
	 * the bar opens; left out, the bar has no such button
	 */
	readonly look?: { readonly open: boolean; readonly onToggle: M }
	/** a stylus has been used: whether it draws while fingers move around the board; left out, the bar has no such button */
	readonly pen?: { readonly on: boolean; readonly onToggle: M }
	/** tools the app has no use for yet */
	readonly without?: ReadonlyArray<CanvasTool>
	/** a phone: fewer tools, the rest in More */
	readonly layout?: "auto" | "phone"
	readonly style?: Style
}

/** One of a floating bar's tools: its icon, named with the keys that pick it, tinted while in hand. */
export interface ToolButtonOptions<M> {
	readonly key: string
	readonly label: string
	readonly icon: IconName
	/** the keys that pick it, said with its name and shown on hover */
	readonly keys?: ReadonlyArray<string>
	/** in hand: tinted and pressed; left out, the button is an action, not a tool kept in hand */
	readonly on?: boolean
	/**
	 * the keys said as part of its name ("Rectangle, r"), or its name alone with the keys given
	 * as `aria-keyshortcuts`; in the name by default
	 */
	readonly keysInName?: boolean
	/** its key as a tiny mark in the corner, for whoever has a keyboard */
	readonly badge?: string
	readonly message: M
}

export const ToolButton = <M>(h: Html.H<M>, options: ToolButtonOptions<M>) => {
	const keys = options.keys ?? []
	return h.button
		.key(options.key)
		.attrs({
			type: "button",
			...(options.on !== undefined && { "aria-pressed": options.on ? "true" : "false" }),
			"aria-label":
				keys.length === 0 || options.keysInName === false
					? options.label
					: `${options.label}, ${keys.map((k) => spokenKeys(k)).join(" or ")}`,
			...(keys.length > 0 &&
				options.keysInName === false && {
					"aria-keyshortcuts": keys.map((k) => (k.length === 1 ? k.toUpperCase() : k)).join(" "),
				}),
			title:
				keys.length === 0
					? options.label
					: `${options.label} — ${keys.map((k) => formatKeys(k)).join(" or ")}`,
			"data-tool": options.key,
			...sx(chrome.icon, options.on === true && chrome.iconOn),
		})
		.on("click", options.message)
		.children(
			// every key is in the tooltip and the spoken name; the mark is the one to learn
			Icon(h, options.icon),
			options.badge !== undefined &&
				h.span.attrs({ "aria-hidden": "true", ...sx(styles.badge) }).children(options.badge),
		)
}

/**
 * The floating bar a canvas's tools sit in: one island over the drawing, the same on every canvas.
 * Place it with `style`; fill it with `ToolButton`s, separators (`toolSeparator`) and any control.
 */
export const ToolIsland = <M>(
	h: Html.H<M>,
	options: { readonly label?: string; readonly style?: Style },
	children: ReadonlyArray<View.Input<M, never>>,
) =>
	h.div
		.attrs({
			role: "toolbar",
			"aria-label": options.label ?? "Tools",
			...sx(chrome.island, styles.bar, options.style),
		})
		.children(...children)

/** A rule between groups of tools in a `ToolIsland`. */
export const toolSeparator = <M>(h: Html.H<M>, key: string) =>
	h.span.key(key).attrs({ "aria-hidden": "true", ...sx(chrome.sep) })

/** The message for the tool picked from the menu of those the bar has no room for. */
const pickedTool = <M>(
	tools: ReadonlyArray<BoardTool>,
	value: string,
	then: (tool: CanvasTool) => M,
): M | undefined => {
	const picked = tools.find((t) => t.tool === value)
	return picked === undefined ? undefined : then(picked.tool)
}

export const BoardToolbar = <M>(h: Html.H<M>, options: ToolbarOptions<M>) => {
	const compact = options.layout === "phone"
	const badge = (t: BoardTool) => {
		const key = t.digit ?? t.key
		return compact || key === undefined ? {} : { badge: key.toUpperCase() }
	}
	const button = (t: BoardTool) =>
		ToolButton(h, {
			key: t.tool,
			label: t.label,
			icon: t.icon,
			keys: name(t),
			on: options.tool === t.tool,
			...badge(t),
			message: options.onToolChange(t.tool),
		})
	const offered = (t: BoardTool) => !(options.without ?? []).includes(t.tool)
	const all = [...boardTools, ...extraTools].filter(offered)
	const inBar = phoneBar(options.tool, options.pen !== undefined)
	const hidden = compact ? all.filter((t) => !inBar.includes(t.tool)) : []
	return ToolIsland(h, { ...(options.style !== undefined && { style: options.style }) }, [
		!compact &&
			h.button
				.key("lock")
				.attrs({
					type: "button",
					"aria-pressed": options.locked ? "true" : "false",
					"aria-label": "Keep the tool picked after drawing, Q",
					title: "Keep tool picked — Q",
					...sx(chrome.icon, options.locked && chrome.iconSoft),
				})
				.on("click", options.onLock)
				.children(Icon(h, options.locked ? "lock" : "unlock")),
		options.pen !== undefined &&
			h.button
				.key("pen-mode")
				.attrs({
					type: "button",
					"aria-pressed": options.pen.on ? "true" : "false",
					"aria-label": "Draw with the pen, move with fingers",
					title: "Pen mode: the pen draws, fingers move around",
					...sx(chrome.icon, options.pen.on && chrome.iconSoft),
				})
				.on("click", options.pen.onToggle)
				.children(Icon(h, "penMode")),
		!compact && h.span.key("sep-lock").attrs({ "aria-hidden": "true", ...sx(chrome.sep) }),
		compact
			? all.flatMap((t) => (inBar.includes(t.tool) ? [button(t)] : []))
			: boardTools.flatMap((t) => (offered(t) ? [button(t)] : [])),
		!compact && h.span.key("sep-extra").attrs({ "aria-hidden": "true", ...sx(chrome.sep) }),
		!compact && extraTools.flatMap((t) => (offered(t) ? [button(t)] : [])),
		compact &&
			h.span
				.key("more")
				.attrs(sx(styles.more))
				.children(
					Menu(h, {
						key: "more-tools",
						props: {
							label: "More tools",
							iconOnly: true,
							emphasis: "ghost",
							align: "end",
							entries: hidden.map((t) => ({
								_tag: "Item" as const,
								value: t.tool,
								label: t.label,
							})),
						},
						onEmit: (event) =>
							event._tag === "RequestedPick"
								? pickedTool(hidden, event.value, options.onToolChange)
								: undefined,
					}),
				),
		options.look !== undefined &&
			h.button
				.key("look")
				.attrs({
					type: "button",
					"aria-expanded": options.look.open ? "true" : "false",
					"aria-label": "Style",
					title: "Style",
					...sx(chrome.icon, options.look.open && chrome.iconSoft),
				})
				.on("click", options.look.onToggle)
				.children(Icon(h, "style")),
		options.assistant !== undefined &&
			h.span.key("sep-ai").attrs({ "aria-hidden": "true", ...sx(chrome.sep) }),
		options.assistant !== undefined &&
			h.button
				.key("assistant")
				.attrs({
					type: "button",
					"aria-pressed": options.assistant.open ? "true" : "false",
					"aria-label": "AI assistant",
					title: "Assistant: make a diagram, make a sketch real",
					...sx(
						chrome.icon,
						!compact && styles.assistant,
						options.assistant.open && chrome.iconSoft,
					),
				})
				.on("click", options.assistant.onToggle)
				.children(Icon(h, "sparkle"), !compact && h.span.children("AI")),
	])
}
