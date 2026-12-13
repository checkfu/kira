import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import type { CanvasTool } from "../canvas/Viewport.ts"
import { formatKeys, spokenKeys } from "../Kbd.ts"
import { Menu } from "../Menu.ts"
import { type Style, sx } from "../Sx.ts"
import { font, space, weight } from "../tokens.stylex.ts"
import { chrome } from "./chrome.ts"
import { Icon, type IconName } from "./icons.ts"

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
	{ tool: "arrow", label: "Arrow", icon: "arrow", digit: "5", key: "shift+l" },
	{ tool: "line", label: "Line", icon: "line", digit: "6", key: "l" },
	{ tool: "pen", label: "Draw", icon: "pen", digit: "7", key: "p" },
	{ tool: "text", label: "Text", icon: "text", digit: "8", key: "t" },
	{ tool: "image", label: "Image", icon: "image", digit: "9" },
	{ tool: "eraser", label: "Eraser", icon: "eraser", digit: "0", key: "e" },
]

export const extraTools: ReadonlyArray<BoardTool> = [
	{ tool: "sticky", label: "Sticky note", icon: "sticky", key: "s" },
	{ tool: "frame", label: "Frame", icon: "frame", key: "f" },
	{ tool: "laser", label: "Laser", icon: "laser", key: "k" },
]

/** The tool a digit picks. */
export const toolForDigit = (digit: string) => boardTools.find((t) => t.digit === digit)?.tool

/** On a phone: the tools that stay in the bar. */
const phoneTools: ReadonlySet<CanvasTool> = new Set(["select", "pen", "sticky", "rect", "arrow"])

const styles = stylex.create({
	bar: { maxWidth: "100%", overflowX: "auto", scrollbarWidth: "none" },
	assistant: { display: "inline-flex", alignItems: "center", gap: space.xs, width: "auto", paddingInline: space.sm, fontSize: font.sm, fontWeight: weight.medium },
	more: { flexShrink: 0 },
})

const name = (t: BoardTool) => [t.digit, t.key].filter((k): k is string => k !== undefined)

export interface ToolbarOptions<M> {
	readonly tool: CanvasTool
	readonly locked: boolean
	readonly onToolChange: (tool: CanvasTool) => M
	readonly onLock: M
	/** the assistant's button; left out, the bar has none */
	readonly assistant?: { readonly open: boolean; readonly onToggle: M }
	/** tools the app has no use for yet */
	readonly without?: ReadonlyArray<CanvasTool>
	/** a phone: fewer tools, the rest in More */
	readonly layout?: "auto" | "phone"
	readonly style?: Style
}

export const BoardToolbar = <M>(h: Html.H<M>, options: ToolbarOptions<M>) => {
	const button = (t: BoardTool) => {
		const on = options.tool === t.tool
		const keys = name(t)
		return h.button.key(t.tool).attrs({
			type: "button",
			"aria-pressed": on ? "true" : "false",
			"aria-label": keys.length === 0 ? t.label : `${t.label}, ${keys.map((k) => spokenKeys(k)).join(" or ")}`,
			title: keys.length === 0 ? t.label : `${t.label} — ${keys.map((k) => formatKeys(k)).join(" or ")}`,
			"data-tool": t.tool,
			...sx(chrome.icon, on && chrome.iconOn),
		}).on("click", options.onToolChange(t.tool)).children(
			// the digit lives in the tooltip and the spoken name, not under every icon
			Icon(h, t.icon),
		)
	}
	const compact = options.layout === "phone"
	const offered = (t: BoardTool) => !(options.without ?? []).includes(t.tool)
	const all = [...boardTools, ...extraTools].filter(offered)
	const shown = compact ? all.filter((t) => phoneTools.has(t.tool)) : null
	const hidden = compact ? all.filter((t) => !phoneTools.has(t.tool)) : []
	const hiddenOn = hidden.find((t) => t.tool === options.tool)
	return h.div.attrs({ role: "toolbar", "aria-label": "Tools", ...sx(chrome.island, styles.bar, options.style) }).children(
		!compact && h.button.key("lock").attrs({
			type: "button",
			"aria-pressed": options.locked ? "true" : "false",
			"aria-label": "Keep the tool picked after drawing, Q",
			title: "Keep tool picked — Q",
			...sx(chrome.icon, options.locked && chrome.iconSoft),
		}).on("click", options.onLock).children(Icon(h, options.locked ? "lock" : "unlock")),
		!compact && h.span.key("sep-lock").attrs({ "aria-hidden": "true", ...sx(chrome.sep) }),
		compact
			? [...shown!, ...(hiddenOn === undefined ? [] : [hiddenOn])].map(button)
			: boardTools.filter(offered).map(button),
		!compact && h.span.key("sep-extra").attrs({ "aria-hidden": "true", ...sx(chrome.sep) }),
		!compact && extraTools.filter(offered).map(button),
		compact && h.span.key("more").attrs(sx(styles.more)).children(Menu(h, {
			key: "more-tools",
			props: {
				label: "More tools",
				iconOnly: true,
				emphasis: "ghost",
				align: "end",
				entries: hidden.map((t) => ({ _tag: "Item" as const, value: t.tool, label: t.label })),
			},
			onEmit: (event) => (event._tag === "RequestedPick" ? options.onToolChange(event.value as CanvasTool) : undefined),
		})),
		options.assistant !== undefined && h.span.key("sep-ai").attrs({ "aria-hidden": "true", ...sx(chrome.sep) }),
		options.assistant !== undefined && h.button.key("assistant").attrs({
			type: "button",
			"aria-pressed": options.assistant.open ? "true" : "false",
			"aria-label": "AI assistant",
			title: "Assistant: make a diagram, make a sketch real",
			...sx(chrome.icon, !compact && styles.assistant, options.assistant.open && chrome.iconSoft),
		}).on("click", options.assistant.onToggle).children(Icon(h, "sparkle"), !compact && h.span.children("AI")),
	)
}
