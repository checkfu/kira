import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Menu } from "../Menu.ts"
import { sx } from "../Sx.ts"
import { color, corner, density, elevation, font, motion, stroke, space } from "../tokens.stylex.ts"
import { labels } from "../locale/labels.ts"
import { viewportLabels } from "../locale/en/viewport.ts"
import { zoomLabel } from "./Camera.ts"

const { t } = labels(viewportLabels)

// ZoomControl: a canvas's zoom, at its corner: a step out, the level, a step in. The level opens a
// menu: in, out, zoom to fit, zoom to the selection, 50%, 100%, 200%, and the grid where the canvas
// offers one. Each is a value the app answers (`onPick`): "in", "out", "fit", "selection", "grid",
// or a factor such as "1" for 100%. `CanvasViewport` draws one; an app with a stage of its own
// places one itself, where it likes.

const styles = stylex.create({
	zoom: {
		display: "flex",
		alignItems: "center",
		height: density.control,
		padding: space.xxs,
		borderRadius: corner.control,
		backgroundColor: color.overlay,
		boxShadow: elevation.raised,
		pointerEvents: "auto",
	},
	// the level keeps one width from 10% to 999%, so the buttons beside it stay under a pointer
	// that presses them again and again
	zoomLevel: {
		display: "flex",
		justifyContent: "center",
		minInlineSize: "4.5rem",
		fontVariantNumeric: "tabular-nums",
	},
	zoomReset: {
		display: "grid",
		width: "4.5rem",
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
	},
	// on a canvas as narrow as a phone the level's menu zooms, and fingers pinch: the steps go
	zoomButton: {
		display: { default: "grid", "@container (max-width: 560px)": "none" },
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
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: color.muted,
		fontSize: font.base,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transitionProperty: "scale",
		transitionDuration: motion.fast,
		scale: { default: 1, ":active": motion.press },
	},
})

export interface ZoomControlOptions<M> {
	/** the camera's zoom now, 1 for 100% */
	readonly zoom: number
	/** something is selected, so zooming to it means something */
	readonly selection: boolean
	/** the grid's item, where the canvas offers one: shown says which way it turns */
	readonly grid?: { readonly shown: boolean } | undefined
	/** the key the canvas zooms to 100% with: Shift+0 unless it binds another */
	readonly actualSizeKey?: string | null | undefined
	readonly onZoomOut: M
	readonly onZoomIn: M
	readonly onPick: (value: string) => M
	/** a screen with no keyboard (a phone): the menu does not name keys it cannot press */
	readonly noKeys?: boolean | undefined
	/** a press on the level goes to 100%, and it has no menu: for an app whose own menu has the rest */
	readonly levelResets?: boolean | undefined
}

/** A canvas's zoom: −, the level with its menu, +. */
export const ZoomControl = <M>(h: Html.H<M>, options: ZoomControlOptions<M>) => {
	/** a menu item's key, where there is a keyboard to press it on */
	const keyed = (shortcut: string) => (options.noKeys === true ? {} : { shortcut })
	return h.div
		.key("zoom")
		.attrs({ role: "group", "aria-label": t(h, "viewport.zoom"), ...sx(styles.zoom) })
		.children(
			h.button
				.attrs({
					type: "button",
					"aria-label": t(h, "viewport.zoomOut"),
					title: t(h, "viewport.zoomOut"),
					...sx(styles.zoomButton),
				})
				.on("click", options.onZoomOut)
				.children("−"),
			options.levelResets === true
				? h.button
						.key("level")
						.attrs({
							type: "button",
							"aria-label": `${zoomLabel(options.zoom)}, ${t(h, "viewport.zoomReset")}`,
							title: t(h, "viewport.zoomReset"),
							...sx(styles.zoomButton, styles.zoomReset),
						})
						.on("click", options.onPick("1"))
						.children(zoomLabel(options.zoom))
				: h.div
						.key("level")
						.attrs(sx(styles.zoomLevel))
						.children(
							Menu(h, {
								props: {
									label: zoomLabel(options.zoom),
									emphasis: "ghost",
									size: "sm",
									align: "end",
									entries: [
										{
											_tag: "Item",
											value: "in",
											label: t(h, "viewport.zoomIn"),
											...keyed("mod+="),
										},
										{
											_tag: "Item",
											value: "out",
											label: t(h, "viewport.zoomOut"),
											...keyed("mod+-"),
										},
										{ _tag: "Separator" },
										{
											_tag: "Item",
											value: "fit",
											label: t(h, "viewport.zoomToFit"),
											...keyed("shift+1"),
										},
										{
											_tag: "Item",
											value: "selection",
											label: t(h, "viewport.zoomToSelection"),
											...keyed("shift+2"),
											disabled: !options.selection,
										},
										{ _tag: "Separator" },
										{ _tag: "Item", value: "0.5", label: "50%" },
										{
											_tag: "Item",
											value: "1",
											label: "100%",
											...(options.actualSizeKey === null
												? {}
												: keyed(options.actualSizeKey ?? "shift+0")),
										},
										{ _tag: "Item", value: "2", label: "200%" },
										...(options.grid !== undefined
											? [
													{ _tag: "Separator" as const },
													{
														_tag: "Item" as const,
														value: "grid",
														label: options.grid.shown
															? t(h, "viewport.hideGrid")
															: t(h, "viewport.showGrid"),
														...keyed("mod+'"),
													},
												]
											: []),
									],
								},
								onEmit: (event) =>
									event._tag === "RequestedPick" ? options.onPick(event.value) : undefined,
							}),
						),
			h.button
				.attrs({
					type: "button",
					"aria-label": t(h, "viewport.zoomIn"),
					title: t(h, "viewport.zoomIn"),
					...sx(styles.zoomButton),
				})
				.on("click", options.onZoomIn)
				.children("+"),
		)
}
