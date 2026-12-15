import { Mount } from "effect/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Drawer } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Effect, Stream } from "effect"
import { buttonStyle } from "./Button.ts"
import { sx, visuallyHidden } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import {
	color,
	corner,
	elevation,
	font,
	icon,
	motion,
	space,
	stroke,
	typography,
} from "./tokens.stylex.ts"
import { safeArea } from "./safeArea.stylex.ts"
import { only } from "./Emit.ts"
import { labels, localeSource } from "./Locale.ts"
import { sheetLabels } from "./locale/en/sheet.ts"

const { t } = labels(sheetLabels)

// Sheet: a panel that slides in from the end, the start or the bottom of the screen, over the page:
// filters, a record's details, a phone's menu. It's a modal dialog: focus moves in and stays, Escape
// or a press on the dimmed page asks to close, and focus goes back to what opened it. On a touch
// screen a swipe toward its edge dismisses it. The caller owns whether it's open: pass `open`, and
// store what `onOpenChange` asks for (refusing a close keeps it open).
//
//   Sheet(h, { open: model.filters, title: "Filters", side: "end",
//     onOpenChange: (open) => Msg.ChangedFilters({ open }),
//     trigger: (sheet) => sheet.trigger(h.button).children("Filters"),
//     children: [...], footer: [...] })

const STRENGTH = "--drawer-swipe-strength"

/**
 * The sheet reports how hard it was thrown on itself, and the backdrop beside it can't read that;
 * this copies it to the backdrop, so a flung sheet's backdrop fades out as quickly as the sheet goes.
 */
const FollowFling = /* @__PURE__ */ Mount.makeStream("Sheet.FollowFling", {}, (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const around = node.parentElement ?? node
				const copy = () => {
					const value =
						around
							.querySelector<HTMLElement>(`[style*="${STRENGTH}"]:not([data-follow-fling])`)
							?.style.getPropertyValue(STRENGTH) ?? ""
					if (value === node.style.getPropertyValue(STRENGTH)) {
						return
					}
					if (value === "") {
						node.style.removeProperty(STRENGTH)
					} else {
						node.style.setProperty(STRENGTH, value)
					}
				}
				const observer = new MutationObserver(copy)
				observer.observe(around, { subtree: true, attributes: true, attributeFilter: ["style"] })
				return () => observer.disconnect()
			}),
			(stop) => Effect.sync(stop),
		),
	),
)

const styles = stylex.create({
	backdrop: {
		position: "fixed",
		// an app's frame names itself --app-frame (frame.root in the templates): an overlay covers that
		// box, so an app shown inside a page keeps its overlays inside it, and never past the screen's
		// edges when the frame runs past them. With no frame, the whole screen.
		insetBlockStart: {
			default: 0,
			"@supports (anchor-scope: all)": "max(0px, anchor(--app-frame top, 0px))",
		},
		insetBlockEnd: {
			default: 0,
			"@supports (anchor-scope: all)": "max(0px, anchor(--app-frame bottom, 0px))",
		},
		insetInlineStart: {
			default: 0,
			"@supports (anchor-scope: all)": "max(0px, anchor(--app-frame self-start, 0px))",
		},
		insetInlineEnd: {
			default: 0,
			"@supports (anchor-scope: all)": "max(0px, anchor(--app-frame self-end, 0px))",
		},
		backgroundColor: color.scrim,
		opacity: {
			default: "calc(1 - var(--drawer-swipe-progress, 0))",
			":is([data-starting-style], [data-ending-style])": 0,
		},
		transitionProperty: "opacity",
		transitionDuration: {
			default: motion.drawer,
			":is([data-ending-style])": motion.slow,
			// fades out as fast as the sheet was thrown (FollowFling copies how hard)
			":is([data-ending-style][data-swipe-dismiss])": `calc(var(--drawer-swipe-strength, 1) * ${motion.slow})`,
			":is([data-swiping])": "0s",
		},
		transitionTimingFunction: motion.easeDrawer,
	},
	viewport: {
		position: "fixed",
		insetBlockStart: {
			default: 0,
			"@supports (anchor-scope: all)": "max(0px, anchor(--app-frame top, 0px))",
		},
		insetBlockEnd: {
			default: 0,
			"@supports (anchor-scope: all)": "max(0px, anchor(--app-frame bottom, 0px))",
		},
		insetInlineStart: {
			default: 0,
			"@supports (anchor-scope: all)": "max(0px, anchor(--app-frame self-start, 0px))",
		},
		insetInlineEnd: {
			default: 0,
			"@supports (anchor-scope: all)": "max(0px, anchor(--app-frame self-end, 0px))",
		},
		display: "flex",
		pointerEvents: "none",
	},
	viewportEnd: { justifyContent: "flex-end" },
	viewportStart: { justifyContent: "flex-start" },
	viewportBottom: { alignItems: "flex-end" },
	popup: {
		boxSizing: "border-box",
		display: "flex",
		flexDirection: "column",
		borderStyle: "solid",
		borderColor: color.line,
		borderWidth: 0,
		backgroundColor: color.overlay,
		color: color.fg,
		boxShadow: elevation.modal,
		fontSize: font.base,
		pointerEvents: "auto",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		// the drawer curve in, a quicker way out; while a finger drags it, it follows with no lag, and
		// with reduced motion it doesn't travel: it fades in place with the backdrop
		opacity: {
			default: 1,
			":is([data-starting-style], [data-ending-style])": {
				default: 1,
				"@media (prefers-reduced-motion: reduce)": 0,
			},
		},
		transitionProperty: {
			default: "transform",
			"@media (prefers-reduced-motion: reduce)": "opacity",
		},
		transitionDuration: {
			default: motion.drawer,
			":is([data-ending-style])": {
				default: motion.slow,
				"@media (prefers-reduced-motion: reduce)": motion.exit,
			},
			// a fast fling finishes sooner: the drawer reports how hard it was thrown, from 0.1 to 1
			":is([data-ending-style][data-swipe-dismiss])": {
				default: `calc(var(--drawer-swipe-strength, 1) * ${motion.slow})`,
				"@media (prefers-reduced-motion: reduce)": motion.exit,
			},
			":is([data-swiping])": "0s",
			"@media (prefers-reduced-motion: reduce)": motion.enter,
		},
		transitionTimingFunction: {
			default: motion.easeDrawer,
			"@media (prefers-reduced-motion: reduce)": motion.easeOut,
		},
	},
	// sides follow the reading direction: the end is the right in English and the left in Arabic. The
	// panel paints to the screen's edges; its content stays clear of the notch and home indicator.
	end: {
		height: "100%",
		paddingTop: safeArea.top,
		paddingBottom: safeArea.bottom,
		paddingInlineEnd: { default: safeArea.right, ":dir(rtl)": safeArea.left },
		borderInlineStartWidth: stroke.hairline,
		transform: {
			default: "translateX(var(--drawer-swipe-movement-x, 0px))",
			":is([data-starting-style], [data-ending-style])": {
				default: "translateX(100%)",
				":dir(rtl)": "translateX(-100%)",
			},
		},
	},
	start: {
		height: "100%",
		paddingTop: safeArea.top,
		paddingBottom: safeArea.bottom,
		paddingInlineStart: { default: safeArea.left, ":dir(rtl)": safeArea.right },
		borderInlineEndWidth: stroke.hairline,
		transform: {
			default: "translateX(var(--drawer-swipe-movement-x, 0px))",
			":is([data-starting-style], [data-ending-style])": {
				default: "translateX(-100%)",
				":dir(rtl)": "translateX(100%)",
			},
		},
	},
	bottom: {
		width: "100%",
		maxHeight: "min(85%, 720px)",
		borderTopWidth: stroke.hairline,
		borderStartStartRadius: `calc(${corner.modal} + 4px)`,
		borderStartEndRadius: `calc(${corner.modal} + 4px)`,
		paddingBottom: safeArea.bottom,
		paddingInlineStart: { default: safeArea.left, ":dir(rtl)": safeArea.right },
		paddingInlineEnd: { default: safeArea.right, ":dir(rtl)": safeArea.left },
		transform: {
			default: "translateY(var(--drawer-swipe-movement-y, 0px))",
			":is([data-starting-style], [data-ending-style])": "translateY(100%)",
		},
	},
	sm: { width: "min(88%, 320px)" },
	md: { width: "min(92%, 400px)" },
	lg: { width: "min(94%, 560px)" },
	// the grabber on a bottom sheet says it can be swiped down
	handle: {
		flexShrink: 0,
		alignSelf: "center",
		width: 36,
		height: 4,
		marginTop: space.md,
		borderRadius: corner.pill,
		backgroundColor: color.lineStrong,
	},
	header: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) auto",
		alignItems: "start",
		columnGap: space.md,
		paddingInline: space.xxl,
		paddingTop: space.xl,
		paddingBottom: space.md,
	},
	headings: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	title: {
		margin: 0,
		fontSize: font.lg,
		lineHeight: 1.3,
		fontFamily: typography.sectionFamily,
		fontWeight: typography.sectionWeight,
		letterSpacing: typography.sectionTracking,
		overflowWrap: "anywhere",
	},
	description: {
		margin: 0,
		fontSize: font.sm,
		lineHeight: 1.5,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	close: { marginTop: -4, marginInlineEnd: `calc(-1 * ${space.xs})`, color: color.muted },
	body: {
		flexGrow: 1,
		minHeight: 0,
		overflowY: "auto",
		overscrollBehavior: "contain",
		paddingInline: space.xxl,
		paddingBlock: space.md,
	},
	footer: {
		display: "flex",
		flexWrap: "wrap",
		justifyContent: "flex-end",
		gap: space.md,
		paddingInline: space.xxl,
		paddingBlock: space.lg,
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
	},
	keys: { display: "contents" },
	// a preview: a stretch of page with the sheet drawn over it, at rest
	frame: {
		position: "relative",
		boxSizing: "border-box",
		width: "100%",
		height: 400,
		overflow: "hidden",
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.modal,
		backgroundColor: color.app,
		display: "flex",
	},
	// the page under the sheet, sketched in a few lines so the dimming reads
	framePage: {
		position: "absolute",
		inset: 0,
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
		padding: space.xl,
	},
	frameLine: { height: 10, borderRadius: corner.pill, backgroundColor: color.lineStrong },
	line40: { width: "40%" },
	line60: { width: "60%" },
	line70: { width: "70%" },
	frameBackdrop: { position: "absolute", inset: 0, backgroundColor: color.scrim },
	// drawn inside a page, away from the screen's edges
	stillPopup: {
		position: "relative",
		height: "100%",
		maxWidth: "calc(100% - 48px)",
		transform: "none",
		paddingTop: 0,
		paddingBottom: 0,
		paddingInlineStart: 0,
		paddingInlineEnd: 0,
	},
	stillBottom: { height: "auto", maxWidth: "100%", maxHeight: "85%", marginTop: "auto" },
	x: { width: 14, height: 14 },
	stroke: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: icon.stroke,
		strokeLinecap: "round",
	},
})

/**
 * A sheet drawn as it looks open, over a stretch of page, with no behaviour: for a docs page or a
 * picture of a feature. It's hidden from assistive technology and takes no input. Use `Sheet` for a
 * sheet people use.
 */
export const SheetPreview = <
	M,
	C extends View.Input<M, unknown>,
	F extends View.Input<M, unknown> = [],
>(
	h: Html.H<M>,
	options: {
		/** the edge it's drawn against; the end by default */
		readonly side?: SheetSide
		/** the width of a side sheet */
		readonly size?: "sm" | "md" | "lg"
		/** the sheet's heading */
		readonly title: string
		/** a sentence under the heading */
		readonly description?: string
		/** the sheet's body */
		readonly children: C
		/** actions at the bottom, the primary one last */
		readonly footer?: F
		/** extra StyleX styles for the panel */
		readonly style?: Style
	},
) => {
	const side = sideOf(options.side)
	return h.div
		.attrs({
			"aria-hidden": "true",
			"data-still": "",
			inert: "",
			...sx(
				styles.frame,
				side === "end" && styles.viewportEnd,
				side === "start" && styles.viewportStart,
				options.style,
			),
		})
		.children(
			h.div
				.attrs(sx(styles.framePage))
				.children(
					h.div.attrs(sx(styles.frameLine, styles.line40)),
					h.div.attrs(sx(styles.frameLine, styles.line70)),
					h.div.attrs(sx(styles.frameLine, styles.line60)),
					h.div.attrs(sx(styles.frameLine, styles.line70)),
					h.div.attrs(sx(styles.frameLine, styles.line40)),
				),
			h.div.attrs(sx(styles.frameBackdrop)),
			h.div
				.attrs(
					sx(
						styles.popup,
						styles[side],
						side !== "bottom" && styles[options.size ?? "md"],
						styles.stillPopup,
						side === "bottom" && styles.stillBottom,
					),
				)
				.children(
					side === "bottom" && h.div.attrs(sx(styles.handle)),
					h.header.attrs(sx(styles.header)).children(
						h.div
							.attrs(sx(styles.headings))
							.children(
								h.h2.attrs(sx(styles.title)).children(options.title),
								options.description !== undefined &&
									h.p.attrs(sx(styles.description)).children(options.description),
							),
						h.span
							.attrs(
								sx(
									...buttonStyle({
										size: "sm",
										emphasis: "ghost",
										iconOnly: true,
										style: styles.close,
									}),
								),
							)
							.children(
								h.svg
									.attrs({ viewBox: "0 0 14 14", ...sx(styles.x) })
									.children(
										h.path.attrs({ d: "M3.5 3.5l7 7M10.5 3.5l-7 7", ...sx(styles.stroke) }),
									),
							),
					),
					h.div.attrs(sx(styles.body)).children(options.children),
					options.footer !== undefined &&
						h.footer.attrs(sx(styles.footer)).children(options.footer),
				),
		)
}

type DrawerView<M> = Parameters<typeof Drawer<M>>[1]["view"]
export type SheetParts<M> = Parameters<DrawerView<M>>[0]

/**
 * The edge a sheet slides in from. `end` and `start` follow the reading direction: `end` is the right
 * in English and the left in Arabic. `right` and `left` are the same as `end` and `start`.
 */
export type SheetSide = "end" | "start" | "bottom" | "right" | "left"

const sideOf = (side: SheetSide | undefined): "end" | "start" | "bottom" =>
	side === undefined || side === "right" ? "end" : side === "left" ? "start" : side

/** A key pressed inside a sheet, without its modifiers' details beyond whether any was held. */
export interface SheetKeyPress {
	readonly key: string
	readonly shift: boolean
	/** Ctrl, Meta or Alt was held */
	readonly modified: boolean
}

// the way a swipe dismisses it: toward its own edge
const swipeOf = (side: "end" | "start" | "bottom", direction: "ltr" | "rtl") =>
	side === "bottom" ? "down" : (side === "end") === (direction === "ltr") ? "right" : "left"

export interface SheetOptions<
	M,
	C extends View.Input<M, unknown>,
	F extends View.Input<M, unknown>,
> {
	/** names the sheet among others in the same view; needed for more than one */
	readonly key?: string
	/** whether the sheet shows; the caller keeps it */
	readonly open: boolean
	/** the edge it slides in from; the end by default */
	readonly side?: SheetSide
	/** the reading direction, so a swipe toward a start or end edge dismisses it; `ltr` by default */
	readonly direction?: "ltr" | "rtl"
	/** the width of a side sheet */
	readonly size?: "sm" | "md" | "lg"
	/** the sheet's heading and accessible name */
	readonly title: string
	/** the body opens with the same name, as a profile's big name does: the heading is read, not shown */
	readonly titleHidden?: boolean
	/** a sentence under the heading, read with it as the sheet's description */
	readonly description?: string
	/**
	 * a request to open (from `trigger`) or close (Escape, a press outside, a swipe, the close button):
	 * the Model decides
	 */
	readonly onOpenChange: (open: boolean) => M | undefined
	/** the button that opens it: apply `sheet.trigger` to a button builder, so focus comes back to it */
	readonly trigger?: (sheet: SheetParts<M>) => View.Input<M>
	/** the sheet's body */
	readonly children: C
	/** actions at the bottom, the primary one last */
	readonly footer?: F
	/**
	 * keys the sheet itself answers, wherever focus is inside it (its close button included): a
	 * message, or undefined to let the key through. Keys typed into a text field never reach it.
	 */
	readonly onKeyDown?: (press: SheetKeyPress) => M | undefined
	/** extra StyleX styles for the panel */
	readonly style?: Style
}

export const Sheet = <M, C extends View.Input<M, unknown>, F extends View.Input<M, unknown> = []>(
	h: Html.H<M>,
	options: SheetOptions<M, C, F>,
) => {
	const side = sideOf(options.side)
	return Drawer(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: { open: options.open, swipeDirection: swipeOf(side, options.direction ?? "ltr") },
		onEmit: only({
			RequestedOpen: () => options.onOpenChange(true),
			RequestedClose: () => options.onOpenChange(false),
		}),
		view: (drawer) =>
			h.div.children(
				options.trigger?.(drawer),
				drawer.portal(h.div)?.children(
					drawer
						.backdrop(h.div)
						?.attrs({ "data-follow-fling": "", ...sx(styles.backdrop) })
						.onMount(FollowFling({})),
					drawer
						.viewport(h.div)
						.attrs(
							sx(
								styles.viewport,
								side === "end" && styles.viewportEnd,
								side === "start" && styles.viewportStart,
								side === "bottom" && styles.viewportBottom,
							),
						)
						.children(
							drawer
								.popup(h.div)
								.attrs({
									"data-toast-avoid": side === "bottom" ? "" : undefined,
									...sx(
										styles.popup,
										styles[side],
										side !== "bottom" && styles[options.size ?? "md"],
										options.style,
									),
								})
								.children(
									side === "bottom" && h.div.attrs({ "aria-hidden": "true", ...sx(styles.handle) }),
									// one box around everything focusable, so the sheet's own keys reach it from the close
									// button as from the body; `display: contents` keeps the popup's layout
									h.div
										.attrs(sx(styles.keys))
										.on(
											"keydown",
											({ key, shift, ctrl, meta, alt, editable, composing }) =>
												options.onKeyDown === undefined || editable || composing
													? undefined
													: options.onKeyDown({ key, shift, modified: ctrl || meta || alt }),
											{ preventDefault: true },
										)
										.children(
											h.header.attrs(sx(styles.header)).children(
												h.div.attrs(sx(styles.headings)).children(
													drawer
														.title(h.h2)
														.attrs(sx(styles.title, options.titleHidden === true && visuallyHidden))
														.children(options.title),
													options.description !== undefined &&
														drawer
															.description(h.p)
															.attrs(sx(styles.description))
															.children(options.description),
												),
												drawer
													.close(h.button)
													.attrs({
														"aria-label": t(h, "sheet.close"),
														...sx(
															...buttonStyle({
																size: "sm",
																emphasis: "ghost",
																iconOnly: true,
																style: styles.close,
															}),
														),
													})
													.children(
														h.svg
															.attrs({
																viewBox: "0 0 14 14",
																"aria-hidden": "true",
																...sx(styles.x),
															})
															.children(
																h.path.attrs({
																	d: "M3.5 3.5l7 7M10.5 3.5l-7 7",
																	...sx(styles.stroke),
																}),
															),
													),
											),
											drawer.content(h.div).attrs(sx(styles.body)).children(options.children),
											options.footer !== undefined &&
												h.footer.attrs(sx(styles.footer)).children(options.footer),
										),
								),
						),
				),
			),
	})
}
