import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import type { Html } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"

// Whole pixels: what is carried or sized lands on them, a path's points on them or halfway, and
// close up a grid shows where they are. Both are on until this person turns them off.

/** A place or a size as it is kept: in whole pixels, or to a hundredth when they are not asked for. */
export const kept = (value: number, whole: boolean): number =>
	(whole ? Math.round(value) : Math.round(value * 100) / 100) || 0

/** The nearest half pixel to a value, with pixels counted from `start`, `scale` of them to a unit. */
const nearHalf = (value: number, start: number, scale: number) =>
	Math.round((value - start) * scale * 2) / (2 * scale) + start

/** A path's point at the nearest half pixel, so a line of any width can sit sharp; else as it is. */
export const halved = <P extends { readonly x: number; readonly y: number }>(
	point: P,
	whole: boolean,
	/** where the pixels are counted from, and how many of them one of the point's units is */
	from: {
		readonly x: number
		readonly y: number
		readonly across: number
		readonly down: number
	} = {
		x: 0,
		y: 0,
		across: 1,
		down: 1,
	},
): P => {
	return whole && from.across > 0 && from.down > 0
		? {
				...point,
				x: nearHalf(point.x, from.x, from.across),
				y: nearHalf(point.y, from.y, from.down),
			}
		: point
}

/** How near the canvas is looked at before its pixels are drawn: 600%. */
export const GRID_FROM = 6

const styles = stylex.create({
	grid: { position: "absolute", inset: 0, pointerEvents: "none" },
	// one line at the start of every pixel, whatever is under it
	lines: (size: string, at: string) => ({
		backgroundImage:
			"linear-gradient(to right, rgba(128, 128, 128, 0.3) 1px, transparent 1px), linear-gradient(to bottom, rgba(128, 128, 128, 0.3) 1px, transparent 1px)",
		backgroundSize: size,
		backgroundPosition: at,
	}),
})

/** The canvas's pixels, over everything on it, once it is looked at from near enough. */
export const PixelGrid = <M>(h: Html.H<M>, camera: Camera) => {
	const { x, y, zoom } = camera
	return (
		zoom >= GRID_FROM &&
		h.div.key("pixel-grid").attrs({
			"aria-hidden": "true",
			"data-pixel-grid": "",
			...sx(styles.grid, styles.lines(`${zoom}px ${zoom}px`, `${-x * zoom}px ${-y * zoom}px`)),
		})
	)
}

// ---- Kept in this browser ---------------------------------------------------------------------

/** The two choices: whether the grid is drawn, and whether things land on whole pixels. */
export const PixelChoice = Schema.Literals(["grid", "snap"])
export type PixelChoice = typeof PixelChoice.Type

const KEYS: Readonly<Record<PixelChoice, string>> = {
	grid: "design-pixel-grid",
	snap: "design-pixel-snap",
}

/** The choices this person turned off. A browser that refuses storage: none. */
export const readPixelsOff = Effect.sync((): ReadonlyArray<PixelChoice> => {
	try {
		return PixelChoice.literals.filter((each) => localStorage.getItem(KEYS[each]) === "off")
	} catch {
		return []
	}
})

/** Keeps a choice for every design opened in this browser. */
export const KeepPixels = AppCommand.make(
	"design/KeepPixels",
	{ args: { choice: PixelChoice, on: Schema.Boolean } },
	({ choice, on }) =>
		Effect.sync(() => {
			try {
				if (on) {
					localStorage.removeItem(KEYS[choice])
				} else {
					localStorage.setItem(KEYS[choice], "off")
				}
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
