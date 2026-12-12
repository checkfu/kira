import type { CanvasEdited } from "@kira/board/Designs"
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { text } from "../text.stylex.ts"
import { panBy, wheelZoom } from "../ui/uicontext/components/canvas/Camera.ts"
import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// The canvas of a design file: its top frames side by side on a plane the camera moves over.
// A layer is drawn as the element it is, with the styles it holds, and laid out by the
// browser: what the canvas shows is the HTML and CSS itself, not a picture of it.

export type Layer = CanvasEdited["layers"][number]

/** Where the camera starts: the first frame a little in from the corner. */
export const FIRST_VIEW: Camera = { x: -64, y: -56, zoom: 1 }

/** What the stage tells the page: what was pressed, how the wheel moved, which key. */
export const stageMessages = {
	/** a press on a layer, or on the empty canvas (null) */
	PressedLayer: { layer: Schema.NullOr(Schema.String) },
	/** the wheel moved at (x, y) on the stage; with the zoom key held, or a pinch, it zooms */
	ScrolledWheel: {
		x: Schema.Finite,
		y: Schema.Finite,
		dx: Schema.Finite,
		dy: Schema.Finite,
		zoom: Schema.Boolean,
	},
	PressedStageKey: { key: Schema.String },
	/** a text was pressed twice: its words are now typed in place */
	OpenedText: { layer: Schema.String },
	/** typing in place ended: the words as they were left, or null when it was given up */
	ClosedText: { layer: Schema.String, content: Schema.NullOr(Schema.String) },
} as const

const StageMessage = UiSchema.TaggedEnum(stageMessages)
type StageMessage = typeof StageMessage.Type

/** The camera after the wheel moved: a pan, or a zoom about the pointer. */
export const scrolled = (
	camera: Camera,
	wheel: {
		readonly x: number
		readonly y: number
		readonly dx: number
		readonly dy: number
		readonly zoom: boolean
	},
): Camera => (wheel.zoom ? wheelZoom(camera, wheel, wheel.dy) : panBy(camera, -wheel.dx, -wheel.dy))

/**
 * Follows presses and the wheel on the stage. Wheel moves are added up and sent once a frame,
 * so the page changes at most once a frame however fast they arrive.
 */
/** The browser's own pinch would zoom the whole page. */
const onGesture = (event: Event) => event.preventDefault()

const Track = Mount.makeStream("DesignStage.Track", {}, (node: HTMLElement) =>
	Stream.callback<StageMessage>((queue) => {
		const offer = (message: StageMessage) => Queue.offerUnsafe(queue, message)
		// a pointer press carries no count of presses: the double click does
		const onDouble = (event: MouseEvent) => {
			const under = document.elementFromPoint(event.clientX, event.clientY)
			const text = under?.closest('[data-plane] [data-kind="text"]')
			const id = text?.getAttribute("data-layer")
			if (id !== null && id !== undefined) {
				offer(StageMessage.OpenedText({ layer: id }))
			}
		}
		return Effect.acquireRelease(
			Effect.sync(() => {
				const wheel = { x: 0, y: 0, dx: 0, dy: 0, zoom: false }
				let frame = 0
				const flush = () => {
					frame = 0
					if (wheel.dx !== 0 || wheel.dy !== 0) {
						offer(StageMessage.ScrolledWheel({ ...wheel }))
						wheel.dx = 0
						wheel.dy = 0
					}
				}
				const onWheel = (event: WheelEvent) => {
					event.preventDefault()
					const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1
					const zoom = event.ctrlKey || event.metaKey
					// a burst that switches between zoom and pan starts a new message
					if (zoom !== wheel.zoom) {
						flush()
					}
					const rect = node.getBoundingClientRect()
					wheel.zoom = zoom
					wheel.x = event.clientX - rect.left
					wheel.y = event.clientY - rect.top
					wheel.dx += event.deltaX * lines
					wheel.dy += event.deltaY * lines
					if (frame === 0) {
						frame = requestAnimationFrame(flush)
					}
				}
				const onDown = (event: PointerEvent) => {
					if (event.button !== 0) {
						return
					}
					const under = document.elementFromPoint(event.clientX, event.clientY)
					// what floats over the canvas (the zoom buttons, a notice) is not the canvas
					if (under === null || !(under === node || under.closest("[data-plane]") !== null)) {
						return
					}
					const layer = under.closest("[data-layer]")
					offer(StageMessage.PressedLayer({ layer: layer?.getAttribute("data-layer") ?? null }))
				}
				node.addEventListener("wheel", onWheel, { passive: false })
				node.addEventListener("pointerdown", onDown)
				node.addEventListener("dblclick", onDouble)
				node.addEventListener("gesturestart", onGesture)
				return () => {
					cancelAnimationFrame(frame)
					node.removeEventListener("wheel", onWheel)
					node.removeEventListener("pointerdown", onDown)
					node.removeEventListener("dblclick", onDouble)
					node.removeEventListener("gesturestart", onGesture)
				}
			}),
			(stop) => Effect.sync(stop),
		).pipe(Effect.andThen(Effect.never))
	}),
)

/**
 * Typing a text's words in place: the element takes the caret with its words selected, and
 * says what it holds when the caret leaves. Escape gives the typing up; Enter with the
 * command key ends it. Its keys stay its own: the canvas does not hear them.
 */
const TypeWords = Mount.makeStream(
	"DesignStage.TypeWords",
	{ args: { layer: Schema.String } },
	(node: HTMLElement, { layer }) =>
		Stream.callback<StageMessage>((queue) => {
			const offer = (message: StageMessage) => Queue.offerUnsafe(queue, message)
			return Effect.acquireRelease(
				Effect.sync(() => {
					let given = false
					const onKey = (event: KeyboardEvent) => {
						event.stopPropagation()
						if (event.key === "Escape") {
							given = true
							node.blur()
						} else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
							event.preventDefault()
							node.blur()
						}
					}
					const onBlur = () =>
						offer(StageMessage.ClosedText({ layer, content: given ? null : node.innerText }))
					node.addEventListener("keydown", onKey)
					node.addEventListener("blur", onBlur)
					node.focus()
					globalThis.getSelection()?.selectAllChildren(node)
					return () => {
						node.removeEventListener("keydown", onKey)
						node.removeEventListener("blur", onBlur)
					}
				}),
				(stop) => Effect.sync(stop),
			).pipe(Effect.andThen(Effect.never))
		}),
)

/** The address of a stored file: the only thing an image fetches. */
const STORED = /^\/api\/files\/[\w-]{1,80}$/u

/** A drawing's markup as the address of a picture. A picture of svg needs its namespace said. */
export const drawingSrc = (markup: string): string => {
	const svg = markup.trimStart()
	const named = /^<svg[^>]*\sxmlns=/u.test(svg)
		? svg
		: svg.replace(/^<svg/u, '<svg xmlns="http://www.w3.org/2000/svg"')
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(named)}`
}

const styles = stylex.create({
	typing: { userSelect: "text", cursor: "text", outlineStyle: "none" },
	stage: {
		position: "relative",
		flex: 1,
		minWidth: 0,
		overflow: "hidden",
		backgroundColor: color.app,
		outlineStyle: "none",
		touchAction: "none",
		userSelect: "none",
		cursor: "default",
	},
	plane: {
		position: "absolute",
		insetBlockStart: 0,
		insetInlineStart: 0,
		display: "flex",
		alignItems: "flex-start",
		gap: 80,
		transformOrigin: "0 0",
	},
	artboard: { position: "relative", flexShrink: 0 },
	label: {
		position: "absolute",
		insetBlockEnd: "100%",
		insetInlineStart: 0,
		margin: 0,
		paddingBlockEnd: 6,
		fontSize: text.base,
		color: color.muted,
		whiteSpace: "nowrap",
		transformOrigin: "0 100%",
		scale: "calc(1 / var(--zoom))",
	},
	labelPicked: { color: color.accent },
	// drawn at the same weight on screen whatever the zoom
	picked: {
		outlineStyle: "solid",
		outlineColor: color.accent,
		outlineWidth: "calc(2px / var(--zoom))",
		outlineOffset: "calc(-1px / var(--zoom))",
	},
	placeholder: {
		backgroundColor: color.raised,
		borderWidth: 1,
		borderStyle: "dashed",
		borderColor: color.lineStrong,
		minWidth: 24,
		minHeight: 24,
	},
})

const byPlace = (one: Layer, other: Layer) =>
	one.place < other.place ? -1 : one.place > other.place ? 1 : one.id < other.id ? -1 : 1

/** The layers of a page in the order they are drawn: top frames, and what is in each frame. */
export const arranged = (layers: ReadonlyArray<Layer>, page: string | undefined) => {
	const inside = new Map<string, Array<Layer>>()
	const tops: Array<Layer> = []
	for (const layer of layers) {
		if (layer.parent === null) {
			if (layer.page === page) {
				tops.push(layer)
			}
		} else {
			const held = inside.get(layer.parent) ?? []
			held.push(layer)
			inside.set(layer.parent, held)
		}
	}
	tops.sort(byPlace)
	for (const held of inside.values()) {
		held.sort(byPlace)
	}
	return { tops, inside: (frame: string): ReadonlyArray<Layer> => inside.get(frame) ?? [] }
}

export const Stage = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
	h: Html.H<M>,
	options: {
		readonly camera: Camera
		readonly tops: ReadonlyArray<Layer>
		readonly inside: (frame: string) => ReadonlyArray<Layer>
		readonly selected: string | null
		/** the text whose words are being typed in place */
		readonly typing: string | null
		readonly to: (message: StageMessage) => M
	},
	...overlay: C
) => {
	const { camera, selected } = options
	/** A layer as the element it is. Its styles were checked by the board before they were kept. */
	const draw = (layer: Layer): View.Content<M> => {
		const element = h.div.key(layer.id).attrs({
			"data-layer": layer.id,
			"data-kind": layer.kind,
			...sx(
				(layer.kind === "image" || layer.kind === "vector") && styles.placeholder,
				layer.id === selected && styles.picked,
			),
		})
		switch (layer.kind) {
			case "frame":
				return element.style(layer.styles).children(options.inside(layer.id).map(draw))
			case "text":
				return layer.id === options.typing
					? // an element of its own while it is typed in, so the caret is given on its making
						h.div
							.key(`${layer.id}:typing`)
							.attrs({
								"data-layer": layer.id,
								"data-kind": layer.kind,
								contenteditable: "plaintext-only",
								...sx(styles.picked, styles.typing),
							})
							.onMount(TypeWords({ layer: layer.id }).pipe(Mount.map(options.to)))
							.style(layer.styles)
							.children(layer.content)
					: element.style(layer.styles).children(layer.content)
			case "image":
				// only a stored file is fetched: any other address is the empty box
				return STORED.test(layer.content)
					? h.img
							.key(layer.id)
							.attrs({
								"data-layer": layer.id,
								"data-kind": layer.kind,
								src: layer.content,
								alt: layer.name,
								draggable: "false",
								...sx(layer.id === selected && styles.picked),
							})
							.style(layer.styles)
					: element.attrs({ role: "img", "aria-label": layer.name }).style(layer.styles).children()
			case "vector":
				// A drawing is shown as a picture of its markup, never as markup in the page: a
				// picture runs no script and fetches nothing, whatever the drawing holds.
				return layer.content.trimStart().startsWith("<svg")
					? h.img
							.key(layer.id)
							.attrs({
								"data-layer": layer.id,
								"data-kind": layer.kind,
								src: drawingSrc(layer.content),
								alt: layer.name,
								draggable: "false",
								...sx(layer.id === selected && styles.picked),
							})
							.style(layer.styles)
					: element.attrs({ role: "img", "aria-label": layer.name }).style(layer.styles).children()
		}
	}
	return h.div
		.attrs({ role: "application", "aria-label": "Canvas", tabindex: "0", ...sx(styles.stage) })
		.onMount(Track().pipe(Mount.map(options.to)))
		.on("keydown", ({ key }) => options.to(StageMessage.PressedStageKey({ key })))
		.children(
			h.div
				.attrs({ "data-plane": "", ...sx(styles.plane) })
				.style({
					"--zoom": String(camera.zoom),
					transform: `translate(${-camera.x * camera.zoom}px, ${-camera.y * camera.zoom}px) scale(${camera.zoom})`,
				})
				.children(
					options.tops.map((layer) =>
						h.div
							.key(layer.id)
							.attrs(sx(styles.artboard))
							.children(
								h.p
									.attrs({
										"data-layer": layer.id,
										...sx(styles.label, layer.id === selected && styles.labelPicked),
									})
									.children(layer.name === "" ? "Frame" : layer.name),
								draw(layer),
							),
					),
				),
			...overlay,
		)
}
