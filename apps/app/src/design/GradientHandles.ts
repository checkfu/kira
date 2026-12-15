import { Effect, Queue, Stream } from "effect"
import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { touch } from "../ui/uicontext/components/Touch.ts"
import { fillOpen, readFills, repainted } from "./Fills.ts"
import { readGradient, writeGradient } from "./Gradient.ts"
import { handlesOf, pulled, pullOf } from "./GradientPull.ts"
import type { Pull } from "./GradientPull.ts"
import { unnamed } from "./InspectorColor.ts"
import type { Palette } from "./InspectorColor.ts"
import type { Layer } from "./Stage.ts"
import { along } from "./Turn.ts"

// While a gradient is open in the inspector its handles are on the layer it fills: the line it
// runs along, or its center and how far it reaches. They lie and turn as the layer does. The
// inspector has each of them as a number too, so they are for the pointer alone.

const styles = stylex.create({
	sheet: { position: "absolute", pointerEvents: "none" },
	lines: { position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" },
	pull: {
		position: "absolute",
		boxSizing: "border-box",
		width: 14,
		height: 14,
		transform: "translate(-50%, -50%)",
		borderRadius: "50%",
		borderWidth: 2,
		borderStyle: "solid",
		// white with a dark ring, in every theme: it is over the design, which has none
		borderColor: "#ffffff",
		boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.4)",
		backgroundColor: color.accent,
		pointerEvents: "auto",
		touchAction: "none",
		cursor: "grab",
	},
	shade: (backgroundColor: string) => ({ backgroundColor }),
})

/** A handle carried: which, the gradient as it was when it was pressed, and where it is now. */
export interface Pulled {
	readonly from: string
	readonly pull: Pull
	/** in the layer's own pixels, as it is drawn on the screen */
	readonly x: number
	readonly y: number
	readonly live: boolean
}

export const GradientPullTrack = Mount.makeStream("Design.GradientPull", {}, (node: HTMLElement) =>
	Stream.callback<Pulled>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let held: { pull: Pull; from: string; last: { x: number; y: number } | null } | null = null
				// from the sheet's middle, which a turn leaves where it is, along the layer's own sides
				const placeOf = (event: PointerEvent) => {
					const box = node.getBoundingClientRect()
					const local = along(
						{ turn: Number(node.dataset["turn"] ?? 0) },
						event.clientX - (box.left + box.width / 2),
						event.clientY - (box.top + box.height / 2),
					)
					return {
						x: local.dx * Number(node.dataset["across"] ?? 1) + node.offsetWidth / 2,
						y: local.dy * Number(node.dataset["down"] ?? 1) + node.offsetHeight / 2,
					}
				}
				const said = (place: { x: number; y: number }, live: boolean) => {
					if (held !== null) {
						Queue.offerUnsafe(queue, { from: held.from, pull: held.pull, ...place, live })
					}
				}
				const onDown = (event: PointerEvent) => {
					const handle =
						event.target instanceof Element
							? event.target.closest<HTMLElement>("[data-pull]")
							: null
					const pull = pullOf(handle?.dataset["pull"])
					if (event.button !== 0 || pull === undefined) {
						return
					}
					// the canvas would carry the layer by this press
					event.preventDefault()
					event.stopPropagation()
					held = { pull, from: node.dataset["gradient"] ?? "", last: null }
					node.setPointerCapture(event.pointerId)
				}
				const onMove = (event: PointerEvent) => {
					if (held !== null) {
						event.stopPropagation()
						held.last = placeOf(event)
						said(held.last, true)
					}
				}
				const onUp = (event: PointerEvent) => {
					if (held !== null) {
						event.stopPropagation()
						if (held.last !== null) {
							said(held.last, false)
						}
						held = null
					}
				}
				node.addEventListener("pointerdown", onDown)
				node.addEventListener("pointermove", onMove)
				node.addEventListener("pointerup", onUp)
				node.addEventListener("pointercancel", onUp)
				return () => {
					node.removeEventListener("pointerdown", onDown)
					node.removeEventListener("pointermove", onMove)
					node.removeEventListener("pointerup", onUp)
					node.removeEventListener("pointercancel", onUp)
				}
			}),
			(release) => Effect.sync(release),
		).pipe(Effect.andThen(Effect.never)),
	),
)

/** Whether a layer's own `scale` flips it, across and down: -1 where it does. */
const flipOf = (scale: string | undefined) => {
	const [across = "1", down = across] = (scale ?? "").trim().split(/\s+/u)
	return { across: across.startsWith("-") ? -1 : 1, down: down.startsWith("-") ? -1 : 1 }
}

/** The open gradient's handles over the layer it fills, or nothing while none is open. */
export const GradientHandles = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer | undefined
		/** what is open in the inspector */
		readonly picking: string | null
		/** where the layer lies on the stage; null while it has no handles */
		readonly frame: {
			readonly x: number
			readonly y: number
			readonly width: number
			readonly height: number
			readonly turn: number
		} | null
		readonly tokens: Palette["tokens"]
		readonly tinted: (props: ReadonlyArray<string>, value: string, live: boolean) => M
	},
) => {
	const { layer, frame } = options
	const index = fillOpen(options.picking)
	if (layer === undefined || frame === null || index === undefined) {
		return false
	}
	const text = layer.kind === "text"
	const fills = readFills(layer.styles, text)
	const fill = fills[index]
	if (fill === undefined || fill.hidden || fill.paint._tag !== "Gradient") {
		return false
	}
	const { gradient } = fill.paint
	const size = { width: frame.width, height: frame.height }
	const shown = handlesOf(gradient, size)
	const flip = flipOf(layer.styles["scale"])
	const line = { fill: "none", stroke: "#ffffff", "stroke-width": "1.5" }
	const under = { fill: "none", stroke: "rgba(0, 0, 0, 0.4)", "stroke-width": "3" }
	return h.div
		.key("gradient")
		.attrs({
			"aria-hidden": "true",
			"data-gradient": writeGradient(gradient),
			"data-turn": String(frame.turn),
			"data-across": String(flip.across),
			"data-down": String(flip.down),
			...sx(styles.sheet),
		})
		.style({
			left: `${frame.x}px`,
			top: `${frame.y}px`,
			width: `${frame.width}px`,
			height: `${frame.height}px`,
			rotate: `${frame.turn}deg`,
			scale: `${flip.across} ${flip.down}`,
		})
		.onMount(
			GradientPullTrack().pipe(
				Mount.map(({ from, pull, x, y, live }) => {
					const next = pulled(readGradient(from) ?? gradient, pull, { x, y }, size)
					const { home, value } = repainted(
						fills,
						index,
						{ _tag: "Gradient", gradient: next },
						text,
					)
					return options.tinted([home], value, live)
				}),
			),
		)
		.children(
			h.svg.attrs(sx(styles.lines)).children(
				// each drawn twice, dark under light, so it is seen on any color
				[under, line].flatMap((look, pass) => [
					...shown.lines.map(({ from, to }, at) =>
						h.line.key(`line:${pass}:${at}`).attrs({
							x1: String(from.x),
							y1: String(from.y),
							x2: String(to.x),
							y2: String(to.y),
							...look,
						}),
					),
					shown.ellipse !== null &&
						h.ellipse.key(`ellipse:${pass}`).attrs({
							cx: String(shown.ellipse.center.x),
							cy: String(shown.ellipse.center.y),
							rx: String(shown.ellipse.radius.x),
							ry: String(shown.ellipse.radius.y),
							...look,
						}),
				]),
			),
			shown.pulls.map((each) =>
				h.span
					.key(each.pull)
					.attrs({
						"data-pull": each.pull,
						...sx(
							touch.target,
							styles.pull,
							each.color !== undefined && styles.shade(unnamed(each.color, options.tokens)),
						),
					})
					.style({ left: `${each.at.x}px`, top: `${each.at.y}px` }),
			),
		)
}
