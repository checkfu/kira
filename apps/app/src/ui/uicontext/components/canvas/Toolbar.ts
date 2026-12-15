import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Toolbar as KitToolbar } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { formatKeys, spokenKeys } from "../Kbd.ts"
import { Menu } from "../Menu.ts"
import { ScrollArea } from "../ScrollArea.ts"
import { SegmentedControl } from "../SegmentedControl.ts"
import { sx } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import { color, corner, density, elevation, motion, space, stroke } from "../tokens.stylex.ts"
import type { CanvasMode, CanvasTool } from "./Viewport.core.ts"
import { toolIconPaths } from "./tools.ts"
import type { ToolbarGroup } from "./tools.ts"
import { labels, localeSource } from "../Locale.ts"
import { toolbarLabels } from "../locale/en/toolbar.ts"

const english = toolbarLabels
const { t } = labels(english)

// Toolbar: the floating toolbar of a canvas, at its top or bottom. Tools sit in groups; a group with
// more than one tool shows the one in use and a small arrow that opens the others, so shapes, pens
// and pointers each take one slot. Each tool names its shortcut in its tooltip and accessible name.
// An optional mode switch (design, prototype, inspect) and extra controls (undo, redo, a zoom) sit
// at the end. It's a toolbar: one Tab stop per control, and the tools are toggle buttons.
//
// The caller owns the tool and the mode; picking asks for them. Tool switches don't animate: they
// happen dozens of times an hour from the keyboard.

/** A tool's 20px icon. */
export const ToolIcon = <M>(h: Html.H<M>, tool: CanvasTool) =>
	h.svg
		.attrs({
			width: "20",
			height: "20",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.6",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(h.path.attrs({ d: toolIconPaths[tool] }))

const styles = stylex.create({
	bar: {
		display: "flex",
		maxWidth: "100%",
		padding: space.xs,
		borderRadius: corner.popover,
		backgroundColor: color.overlay,
		boxShadow: elevation.menu,
		pointerEvents: "auto",
	},
	// too wide for its bar, the row scrolls sideways and each end fades while more lies past it
	scroller: { minWidth: 0, borderRadius: corner.control },
	row: { display: "flex", alignItems: "center", gap: space.xxs, width: "max-content" },
	group: { display: "flex", alignItems: "center", flexShrink: 0 },
	tool: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: { default: `calc(${density.control} + 4px)`, "@media (pointer: coarse)": 44 },
		height: { default: `calc(${density.control} + 4px)`, "@media (pointer: coarse)": 44 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: color.fg,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		scale: { default: 1, ":active": motion.press },
		transitionProperty: "scale",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	// the tool in hand: a tint of the accent with its icon in the accent, quiet beside the drawing
	toolOn: {
		backgroundColor: `color-mix(in srgb, ${color.accent} 14%, ${color.panel})`,
		color: color.accent,
	},
	// on a touch screen the flyout is a whole target beside its tool, not tucked under it
	flyout: {
		marginInlineStart: { default: `calc(-1 * ${space.xs})`, "@media (pointer: coarse)": 0 },
		width: { default: 16, "@media (pointer: coarse)": "auto" },
	},
	sep: { flexShrink: 0, width: 1, height: 20, marginInline: space.xs, backgroundColor: color.line },
	modes: { flexShrink: 0, marginInlineStart: space.xs },
})

export interface ToolbarOptions<M, E extends View.Input<M, unknown>> {
	readonly tool: CanvasTool
	readonly groups: ReadonlyArray<ToolbarGroup>
	readonly onToolChange: (tool: CanvasTool) => M
	/** the tool each group shows, by group id: the caller remembers the last one used */
	readonly shown?: Readonly<Record<string, CanvasTool>>
	readonly mode?: {
		readonly value: CanvasMode
		readonly options: ReadonlyArray<CanvasMode>
		readonly onChange: (mode: CanvasMode) => M
	}
	/** controls after the tools: undo and redo, a zoom */
	readonly end?: E
	readonly style?: Style
}

const modeNames: Record<CanvasMode, string> = {
	design: "Design",
	prototype: "Prototype",
	inspect: "Inspect",
}

// The kit's toolbar: the tools are one Tab stop and the arrow keys move between them; each flyout,
// the mode switch and the end controls keep their own stops.
export const Toolbar = <M, E extends View.Input<M, unknown> = never>(
	h: Html.H<M>,
	options: ToolbarOptions<M, E>,
) =>
	KitToolbar(h, {
		key: "tools",
		props: { items: options.groups.map((group) => ({ value: group.id })) },
		view: (toolbar) =>
			toolbar
				.root(
					h.div.attrs({ "aria-label": t(h, "toolbar.tools"), ...sx(styles.bar, options.style) }),
				)
				.children(
					ScrollArea(h, {
						key: "row",
						orientation: "horizontal",
						style: styles.scroller,
						children: h.div.attrs({ "data-toolbar-row": "", ...sx(styles.row) }).children(
							options.groups.map((group) => {
								const active = group.tools.find((t) => t.tool === options.tool)
								const shownTool =
									active ??
									group.tools.find((t) => t.tool === options.shown?.[group.id]) ??
									group.tools[0]!
								const on = active !== undefined
								const shownLabel = t(h, shownTool.label)
								const name =
									shownTool.shortcut === undefined
										? shownLabel
										: `${shownLabel} (${formatKeys(shownTool.shortcut)})`
								return h.div
									.key(group.id)
									.attrs(sx(styles.group))
									.children(
										toolbar
											.button({ element: h.button, value: group.id })
											.attrs({
												"aria-pressed": on ? "true" : "false",
												"aria-label":
													shownTool.shortcut === undefined
														? shownLabel
														: `${shownLabel}, ${spokenKeys(shownTool.shortcut)}`,
												title: name,
												"data-tool": shownTool.tool,
												...sx(styles.tool, on && styles.toolOn),
											})
											.on("click", options.onToolChange(shownTool.tool))
											.children(ToolIcon(h, shownTool.tool)),
										group.tools.length > 1 &&
											h.span.attrs(sx(styles.flyout)).children(
												Menu(h, {
													key: `flyout-${group.id}`,
													props: {
														label: t(h, "toolbar.moreJoinTools", {
															join: group.tools
																.map((tool) => t(h, tool.label).toLowerCase())
																.slice(0, 3)
																.join(", "),
														}),
														iconOnly: true,
														icon: "⌄",
														emphasis: "ghost",
														size: "xs",
														entries: group.tools.map((tool) => ({
															_tag: "Item" as const,
															value: tool.tool,
															label: t(h, tool.label),
															...(tool.shortcut !== undefined && { shortcut: tool.shortcut }),
														})),
													},
													onEmit: (event) =>
														event._tag === "RequestedPick"
															? options.onToolChange(event.value as CanvasTool)
															: undefined,
												}),
											),
									)
							}),
							options.mode !== undefined &&
								h.span.attrs({ "aria-hidden": "true", ...sx(styles.sep) }),
							options.mode !== undefined &&
								h.div.attrs(sx(styles.modes)).children(
									SegmentedControl(h, {
										key: "mode",
										label: t(h, "toolbar.mode"),
										size: "sm",
										value: options.mode.value,
										options: options.mode.options.map((m) => ({ value: m, label: modeNames[m] })),
										onChange: (value) => options.mode!.onChange(value as CanvasMode),
									}),
								),
							options.end !== undefined &&
								h.span.attrs({ "aria-hidden": "true", ...sx(styles.sep) }),
							options.end,
						),
					}),
				),
	})

export { boardTools, designTools, type ToolbarGroup, type ToolbarTool } from "./tools.ts"
