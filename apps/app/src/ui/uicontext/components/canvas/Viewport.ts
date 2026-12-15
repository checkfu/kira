import { designArchive, LAYERS_DRAG, readPaste } from "./Clipboard.ts"
import { Component, Mount } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Queue, Schema, Stream } from "effect"
import * as Agent from "../agent/Agent.ts"
import { isTypingTarget } from "../PageKeys.ts"
import { controlFocus } from "./ControlFocus.ts"
import { sx, visuallyHidden } from "../Sx.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	motion,
	space,
	weight,
	family,
	stroke,
	leading,
} from "../tokens.stylex.ts"
import { touchArea } from "../touch.stylex.ts"
import { arrowLabel } from "./ArrowLabel.ts"
import { sideMiddles } from "./Binding.ts"
import type { Hold } from "./Binding.ts"
import { boxToScreen, gridSpacing, toScreen, toWorld, visibleBounds, zoomLabel } from "./Camera.ts"
import type { Camera } from "./Camera.ts"
import { ZoomControl } from "./Zoom.ts"
import { canvasColor } from "./canvas.stylex.ts"
import { boardCss, defaultInk, defaultSticky, inkOn, parseHex, toCss } from "./Color.ts"
import { box, boxFromPoints, center, inkPath, intersects, round, union } from "./Geometry.ts"
import type { Box, Point } from "./Geometry.ts"
import { cornersOnScreen, handlePoints, turnPoint, shapesIn } from "./Hit.ts"
import { spacingBar, spacingLabel, spacingTargets, spacingValue, spacingZones } from "./Spacing.ts"
import { GRID_COLOR, GRID_FILL_OPACITY, GRID_LINE_OPACITY, gridPaths } from "./LayoutGrid.ts"
import { dropGuide, guideOnScreen, markLabel, RULER, rulerMarks, rulerStep } from "./Rulers.ts"
import {
	boundsOf,
	connectorEnds,
	connectorRoute,
	handles,
	indexScene,
	isConnector,
	isHidden,
	isLocked,
	selectionBounds,
	topmost,
} from "./Scene.ts"
import type { HandleName, PathNode, SceneIndex, Shape } from "./Scene.ts"
import { hintOf } from "./Hints.ts"
import { linkAddress } from "./ShapeLink.ts"
import { headedLine } from "./Heads.ts"
import { fitLabel, heldBy, labelLines } from "./Labels.ts"
import { fitText, textLines } from "./TextBox.ts"
import { isLoop } from "./Line.ts"
import { hasPoints, middles, pointsShown } from "./LineEdit.ts"
import { wholeOf } from "./Crop.ts"
import {
	BOARD_FRAME,
	dashArray,
	inkOutline,
	inkSize,
	loopHatch,
	routePath,
	shapePaths,
	sketchRoute,
	stickyHeight,
	stickyTextHeight,
} from "./Sketch.ts"
import { formatSize, labelSize, measureBetween, measureLabelAt } from "./Snap.ts"
import type { Gap, Guide, Measure } from "./Snap.ts"
import {
	canEdit,
	CanvasViewportLogic,
	CanvasViewportMessage,
	controlKeeps,
	creatingBox,
	creatingEnds,
	grownSteps,
	keysReach,
	defaultFont,
	minimapFrame,
	namedFrames,
	pinchBetween,
	previewOf,
	showsTextBar,
	touchedHandle,
	visiblePaints,
	wireOnScreen,
	withWordsFont,
	worksControl,
} from "./Viewport.core.ts"
import type { KeyFocus, CanvasViewportModel, CanvasViewportProps } from "./Viewport.core.ts"
import { TextBar } from "./TextBar.ts"
import { paintImage } from "./Paint.ts"
import { outlinesData, outlinesOf, pathData } from "./Path.ts"
import { countLabel, labels, withNotes } from "../Locale.ts"
import { viewportLabels } from "../locale/en/viewport.ts"

const { t } = labels(viewportLabels)

// CanvasViewport: the infinite canvas every canvas product starts from. It draws a scene of shapes
// (frames, shapes, text, sticky notes, ink, connectors, images, components) on a dotted plane, and
// owns everything about looking and pointing: the camera, hover, the selection box with its resize
// and rotate handles, marquee selection, smart guides, Alt measurements, drawing with each tool,
// text editing in place, collaborators' cursors and selections, comment pins and prototype wires.
//
// Navigation: Space-drag, middle-drag or the hand tool pans; two-finger scroll pans; pinch or
// Mod-scroll zooms at the cursor; Shift+0 is 100%, Shift+1 fits everything, Shift+2 fits the
// selection, Mod+= and Mod+- step the zoom. Pan and zoom follow the input frame by frame: the
// camera is a pure value in the Model and the plane moves by a transform alone.
//
// Selection: click selects the shape under the pointer (a top-level frame's children directly),
// Shift adds or removes, Mod selects the deepest shape, a drag on empty space draws a marquee,
// Enter selects the children and Shift+Enter the parent, double-click enters a group or edits text.
//
// The app owns the scene, the selection and the tool: every change is a request it applies (with
// `applyChanges` and `History` from Scene.ts and History.ts) and passes back through props.

// --- the pointer, wheel and keys, in a mount -------------------------------------------------------

type TrackMessage = CanvasViewportMessage

/**
 * A collaborator's cursor glides to each position it's told, whatever the update rate: a critically
 * damped spring, stepped once a frame, so a cursor heard ten times a second moves as smoothly as one
 * heard sixty. It moves in canvas coordinates, so panning and zooming stay instant. With reduced
 * motion it jumps.
 */
const GlideCursor = /* @__PURE__ */ Mount.make(
	"CanvasViewport.GlideCursor",
	{
		args: {
			x: Schema.Number,
			y: Schema.Number,
			cx: Schema.Number,
			cy: Schema.Number,
			zoom: Schema.Number,
		},
	},
	(node: HTMLElement, first, changes) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")
				let target = first
				const pos = { x: first.x, y: first.y }
				const vel = { x: 0, y: 0 }
				let frame = 0
				let last = 0
				const draw = () => {
					node.style.transform = `translate(${round((pos.x - target.cx) * target.zoom, 1)}px, ${round((pos.y - target.cy) * target.zoom, 1)}px)`
					node.style.opacity = "1"
				}
				const step = (now: number) => {
					const dt = Math.min(0.05, last === 0 ? 1 / 60 : (now - last) / 1000)
					last = now
					// ω = 12: settles in about a third of a second without overshoot
					const w = 12
					for (const axis of ["x", "y"] as const) {
						const accel = w * w * (target[axis] - pos[axis]) - 2 * w * vel[axis]
						vel[axis] += accel * dt
						pos[axis] += vel[axis] * dt
					}
					draw()
					const resting =
						Math.abs(target.x - pos.x) < 0.05 &&
						Math.abs(target.y - pos.y) < 0.05 &&
						Math.hypot(vel.x, vel.y) < 0.5
					if (resting) {
						pos.x = target.x
						pos.y = target.y
						vel.x = vel.y = 0
						draw()
						frame = 0
						last = 0
					} else {
						frame = requestAnimationFrame(step)
					}
				}
				const to = (next: typeof first) => {
					target = next
					if (reduce.matches) {
						pos.x = next.x
						pos.y = next.y
						draw()
						return
					}
					draw()
					if (frame === 0) {
						frame = requestAnimationFrame(step)
					}
				}
				draw()
				return { to, stop: () => cancelAnimationFrame(frame) }
			}),
			({ stop }) => Effect.sync(stop),
		).pipe(
			Effect.andThen(({ to }) => Stream.runForEach(changes, (next) => Effect.sync(() => to(next)))),
			Effect.as(Component.noop),
		),
)

/** The image files dropped or pasted: on the clipboard a copied image comes as an item, not a file. */
const filesIn = (data: DataTransfer | null): ReadonlyArray<File> => {
	if (data === null) {
		return []
	}
	return data.files.length > 0
		? [...data.files]
		: [...data.items]
				.filter((i) => i.kind === "file")
				.map((i) => i.getAsFile())
				.filter((f): f is File => f !== null)
}
const isSvgFile = (f: File) => f.type === "image/svg+xml" || /\.svg$/iu.test(f.name)
/** Pictures to place as images; an SVG comes in as layers instead. */
const imagesIn = (data: DataTransfer | null) =>
	filesIn(data).filter((f) => f.type.startsWith("image/") && !isSvgFile(f))
const svgsIn = (data: DataTransfer | null) => filesIn(data).filter(isSvgFile)
/** An SVG file's drawing as layers from outside, named after the file. */
const readSvg = (file: File, done: (shapes: ReadonlyArray<Shape>) => void) => {
	void file.text().then((text) => {
		const pasted = readPaste({
			html: "",
			text: "",
			svg: text,
			name: file.name.replace(/\.svg$/iu, ""),
		})
		if (pasted?._tag === "Layers") {
			done(pasted.shapes)
		}
	})
}

export type ReadImage = {
	readonly name: string
	readonly src: string
	readonly w: number
	readonly h: number
	readonly preview?: { readonly size: number; readonly type: string }
}

/**
 * Reads an image file into an address the canvas can draw, with its natural size; one without a
 * size is drawn 300 square. When the app stores pictures (`uploads`) the address is a local preview,
 * so the scene, its undo and its saves hold a short address, never the picture; otherwise the
 * picture is read in whole.
 */
export const readImage = (
	file: File,
	preview: boolean,
	done: (image: ReadImage) => void,
	refused: () => void = () => {},
) => {
	// a copied image comes as "image.png"
	const base = file.name.replace(/\.[^.]+$/u, "")
	const name = base === "" || base === "image" ? "Pasted image" : base
	const sized = (src: string, extra: Partial<ReadImage> = {}, failed: () => void = refused) => {
		const img = new Image()
		img.onload = () =>
			done({ name, src, w: img.naturalWidth || 300, h: img.naturalHeight || 300, ...extra })
		img.onerror = failed
		img.src = src
	}
	if (preview) {
		const src = URL.createObjectURL(file)
		sized(src, { preview: { size: file.size, type: file.type } }, () => {
			URL.revokeObjectURL(src)
			refused()
		})
		return
	}
	const reader = new FileReader()
	reader.onload = () => sized(String(reader.result))
	reader.onerror = refused
	reader.readAsDataURL(file)
}

/**
 * The key a shortcut names. Shift+digit arrives as "!" or ")", and on a Mac Alt+A as "å": read
 * those from the key's code.
 */
const keyOf = (e: KeyboardEvent) => {
	if (e.shiftKey && /^Digit\d$/u.test(e.code)) {
		return e.code.slice(5)
	}
	if (e.altKey && /^Key[A-Z]$/u.test(e.code)) {
		return e.code.slice(3).toLowerCase()
	}
	if (
		(e.altKey || (e.shiftKey && (e.metaKey || e.ctrlKey))) &&
		(e.code === "BracketLeft" || e.code === "BracketRight")
	) {
		return e.code === "BracketLeft" ? "[" : "]"
	}
	return e.key
}

/** How long a finger is held still for the menu, in milliseconds, and how far it may stray, in pixels. */
const HOLD = 500
const HOLD_SLOP = 10

const isMac = () => /Mac|iPhone|iPad/u.test(navigator.platform)

/**
 * Follows the pointer, the wheel, the keys and the viewport's size. Moves and wheel deltas are
 * folded into one message per animation frame, so the Model changes at most once a frame however
 * fast the input arrives. The pointer is captured on press, so a drag keeps tracking outside.
 */
export const Track = /* @__PURE__ */ Mount.makeStream(
	"CanvasViewport.Track",
	{},
	(node: HTMLElement) =>
		Stream.callback<TrackMessage>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const offer = (message: TrackMessage) => Queue.offerUnsafe(queue, message)
					const local = (event: { clientX: number; clientY: number }) => {
						const rect = node.getBoundingClientRect()
						return { x: event.clientX - rect.left, y: event.clientY - rect.top }
					}
					const mods = (event: MouseEvent | KeyboardEvent) => ({
						shift: event.shiftKey,
						alt: event.altKey,
						mod: event.metaKey || event.ctrlKey,
					})
					const targetOf = (event: Event) => {
						const el = (event.target as Element | null)?.closest?.("[data-shape]")
						return el === null || el === undefined ? null : el.getAttribute("data-shape")
					}
					// how hard a stylus presses; a mouse's is made up, and a finger's means little
					const pressureOf = (event: PointerEvent) =>
						event.pointerType === "pen" && event.pressure > 0 ? { pressure: event.pressure } : {}
					const ui = (event: Event) =>
						(event.target as Element | null)?.closest?.("[data-canvas-ui]") != null
					let pressed: number | null = null
					// what is pressing: a palm resting while the pen draws is no finger of its own
					let pressedBy = ""
					let lastMove: PointerEvent | null = null
					let pendingMove: PointerEvent | null = null
					let frame = 0
					const flush = () => {
						frame = 0
						if (pendingMove !== null) {
							const e = pendingMove
							pendingMove = null
							offer(
								CanvasViewportMessage.MovedPointer({
									...local(e),
									target: pressed === null ? targetOf(e) : hitAt(e),
									pressed: pressed !== null,
									...pressureOf(e),
									...mods(e),
								}),
							)
						}
						if (wheel.dx !== 0 || wheel.dy !== 0) {
							offer(
								CanvasViewportMessage.ScrolledWheel({
									...wheel.at,
									dx: wheel.dx,
									dy: wheel.dy,
									zoom: wheel.zoom,
								}),
							)
							wheel.dx = 0
							wheel.dy = 0
						}
					}
					const schedule = () => {
						if (frame === 0) {
							frame = requestAnimationFrame(flush)
						}
					}
					// while captured, the event target is the viewport: find what's under the pointer instead
					const hitAt = (e: PointerEvent) => {
						const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-shape]")
						return el === null || el === undefined || !node.contains(el)
							? null
							: el.getAttribute("data-shape")
					}
					let minimap: Element | null = null
					let lastPress = { x: 0, y: 0, t: -Infinity, n: 0 }
					const onMinimap = (e: PointerEvent) => {
						const rect = minimap!.getBoundingClientRect()
						offer(
							CanvasViewportMessage.PressedMinimap({
								x: (e.clientX - rect.left) / rect.width,
								y: (e.clientY - rect.top) / rect.height,
							}),
						)
					}
					// Two fingers on a touch screen pinch and pan the canvas. Each finger's place is kept
					// from its press; the second one down gives up whatever the first had started.
					const fingers = new Map<number, { x: number; y: number }>()
					const pair = (): readonly [{ x: number; y: number }, { x: number; y: number }] | null => {
						const [a, b] = [...fingers.values()]
						return a === undefined || b === undefined ? null : [a, b]
					}
					// A finger held still asks for the menu, as a right click does: `HOLD` and `HOLD_SLOP` are the
					// menu's own, so what the press began stops as the menu opens
					let holding: { readonly timer: number; readonly x: number; readonly y: number } | null =
						null
					const letGo = () => {
						if (holding !== null) {
							clearTimeout(holding.timer)
						}
						holding = null
					}
					const hold = (e: PointerEvent) => {
						const target = targetOf(e)
						letGo()
						holding = {
							x: e.clientX,
							y: e.clientY,
							timer: window.setTimeout(() => {
								holding = null
								offer(CanvasViewportMessage.OpenedMenu({ target, mod: false, held: true }))
							}, HOLD),
						}
					}
					const lifted = (e: PointerEvent) => {
						letGo()
						fingers.delete(e.pointerId)
					}
					// the menu around the canvas leaves a field and the bars on it their own right click and hold
					const keepOwnMenu = (e: Event) => {
						if (ui(e)) {
							e.stopPropagation()
						}
					}
					const handlesOnScreen = () =>
						[...node.querySelectorAll("[data-handle]")].map((each) => {
							const rect = each.getBoundingClientRect()
							return {
								name: each.getAttribute("data-handle") ?? "",
								x: rect.left + rect.width / 2,
								y: rect.top + rect.height / 2,
							}
						})
					const down = (e: PointerEvent) => {
						if (e.pointerType === "touch" && pressed !== null && pressedBy === "pen") {
							e.preventDefault()
							return
						}
						// the pen takes over from the hand that came down before it
						if (e.pointerType === "pen" && fingers.size > 0 && !ui(e)) {
							letGo()
							fingers.clear()
							if (pressed !== null && pressedBy === "touch" && minimap === null) {
								pressed = null
								pendingMove = null
								offer(CanvasViewportMessage.CancelledPointer())
							}
						}
						if (e.pointerType === "touch" && !ui(e)) {
							fingers.set(e.pointerId, local(e))
							if (fingers.size === 1) {
								hold(e)
							} else {
								letGo()
							}
							if (fingers.size === 2) {
								e.preventDefault()
								if (pressed !== null) {
									pressed = null
									pendingMove = null
									offer(CanvasViewportMessage.CancelledPointer())
								}
								return
							}
							if (fingers.size > 2) {
								return
							}
						}
						const map = (e.target as Element | null)?.closest?.("[data-minimap]") ?? null
						if (map !== null && e.button === 0) {
							e.preventDefault()
							minimap = map
							pressed = e.pointerId
							pressedBy = e.pointerType
							node.setPointerCapture(e.pointerId)
							onMinimap(e)
							return
						}
						if (ui(e) || pressed !== null) {
							return
						}
						// a Mac's Control click is its right click, and the browser opens the menu for it
						const control = e.button === 0 && e.ctrlKey && isMac()
						if (e.button === 2 || control) {
							offer(
								CanvasViewportMessage.OpenedMenu({
									target: targetOf(e),
									mod: e.metaKey || (e.ctrlKey && !control),
								}),
							)
							return
						}
						if (e.button !== 0 && e.button !== 1) {
							return
						}
						e.preventDefault()
						// a press focuses the canvas for its keys without the keyboard's focus ring
						node.focus({ preventScroll: true, focusVisible: false })
						pressed = e.pointerId
						pressedBy = e.pointerType
						node.setPointerCapture(e.pointerId)
						const under =
							(e.target as Element | null)
								?.closest?.("[data-handle]")
								?.getAttribute("data-handle") ?? null
						// a finger takes the corner it is nearest to, though it missed the corner's few pixels
						const handle =
							e.pointerType === "touch"
								? touchedHandle({ x: e.clientX, y: e.clientY }, under, handlesOnScreen())
								: under
						const label = (e.target as Element | null)?.closest?.("[data-label]") != null
						// pointer events carry no click count: a press near the last one, soon after, counts up
						const near =
							Math.hypot(e.clientX - lastPress.x, e.clientY - lastPress.y) < 6 &&
							e.timeStamp - lastPress.t < 450
						lastPress = {
							x: e.clientX,
							y: e.clientY,
							t: e.timeStamp,
							n: near ? lastPress.n + 1 : 1,
						}
						offer(
							CanvasViewportMessage.PressedPointer({
								...local(e),
								button: e.button,
								clicks: lastPress.n,
								target: targetOf(e),
								handle,
								label,
								...(e.pointerType === "touch" && { touch: true }),
								...(e.pointerType === "pen" && { pen: true }),
								...pressureOf(e),
								...mods(e),
							}),
						)
					}
					const move = (e: PointerEvent) => {
						if (
							holding !== null &&
							Math.max(Math.abs(e.clientX - holding.x), Math.abs(e.clientY - holding.y)) > HOLD_SLOP
						) {
							letGo()
						}
						if (fingers.size >= 2 && fingers.has(e.pointerId)) {
							const was = pair()
							fingers.set(e.pointerId, local(e))
							const now = pair()
							if (was !== null && now !== null) {
								offer(CanvasViewportMessage.PinchedViewport(pinchBetween(was, now)))
							}
							return
						}
						if (pressed !== null && e.pointerId !== pressed) {
							return
						}
						lastMove = e
						if (minimap !== null) {
							onMinimap(e)
							return
						}
						if (pressed === null && ui(e)) {
							return
						}
						pendingMove = e
						schedule()
					}
					const up = (e: PointerEvent) => {
						lifted(e)
						if (e.pointerId !== pressed) {
							return
						}
						if (minimap !== null) {
							minimap = null
							pressed = null
							return
						}
						if (pendingMove !== null) {
							cancelAnimationFrame(frame)
							flush()
						}
						pressed = null
						offer(
							CanvasViewportMessage.ReleasedPointer({ ...local(e), target: hitAt(e), ...mods(e) }),
						)
					}
					const cancel = (e: PointerEvent) => {
						lifted(e)
						if (e.pointerId !== pressed) {
							return
						}
						pressed = null
						minimap = null
						pendingMove = null
						offer(CanvasViewportMessage.CancelledPointer())
					}
					const leave = () => {
						if (pressed === null) {
							offer(CanvasViewportMessage.LeftViewport())
						}
					}
					const wheel = { dx: 0, dy: 0, zoom: false, at: { x: 0, y: 0 } }
					const onWheel = (e: WheelEvent) => {
						if (ui(e) && (e.target as Element).closest("[data-canvas-scroll]") != null) {
							return
						}
						e.preventDefault()
						const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? node.clientHeight : 1
						const zoom = e.ctrlKey || e.metaKey
						// a burst switching between zoom and pan starts a new message
						if (zoom !== wheel.zoom && (wheel.dx !== 0 || wheel.dy !== 0)) {
							flush()
						}
						wheel.zoom = zoom
						wheel.at = local(e)
						wheel.dx += (e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX) * scale
						wheel.dy += (e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY) * scale
						schedule()
					}
					let hovered = false
					// what takes the keys for itself while it is open
					const OVERLAYS = "dialog[open], [role=dialog], [role=menu], [role=listbox]"
					// one that is shown: a closed one stays in the page, hidden
					const covered = () =>
						[...document.querySelectorAll(OVERLAYS)].some((each) => each.checkVisibility())
					const enter = () => {
						hovered = true
					}
					const exit = () => {
						hovered = false
					}
					// keys reach the canvas while it has focus, or while the pointer is over it and no field
					// has the caret: shortcuts work with the inspector focused, as people expect. An app that
					// marks the region around the canvas and its panels (`data-canvas-keys`) sends it the keys
					// pressed on the panels too, all but those that work the focused control
					const focus = (): KeyFocus => {
						const focused = document.activeElement
						if (focused === null || focused === document.body) {
							return covered() ? "covered" : "nothing"
						}
						if (node.contains(focused)) {
							return "canvas"
						}
						const region = node.closest("[data-canvas-keys]")
						return region !== null && region.contains(focused) && focused.closest(OVERLAYS) === null
							? "panel"
							: "elsewhere"
					}
					const active = () =>
						keysReach({
							focus: focus(),
							hovered,
							marked: node.closest("[data-canvas-keys]") !== null,
						})
					const handled = (e: KeyboardEvent) => {
						const mod = e.metaKey || e.ctrlKey
						if (
							e.key === " " ||
							e.key === "Backspace" ||
							e.key === "Delete" ||
							e.key.startsWith("Arrow") ||
							e.key === "Escape" ||
							e.key === "Enter"
						) {
							return true
						}
						// Tab steps through layers while one is selected and the canvas has focus; otherwise it leaves
						if (
							e.key === "Tab" &&
							!mod &&
							!e.altKey &&
							document.activeElement === node &&
							node.getAttribute("data-selected") !== "0"
						) {
							return true
						}
						if (mod && /^[zydgacx=+\-0[\]]$/iu.test(e.key)) {
							return true
						}
						// Mod+Shift+[ and ] arrive as { and }, and Mod+Shift+< and > size the words: not the browser's
						if (
							mod &&
							(e.code === "BracketLeft" ||
								e.code === "BracketRight" ||
								(e.shiftKey && (e.key === "<" || e.key === ">")))
						) {
							return true
						}
						if (e.shiftKey && /^[0123]$/u.test(e.code.replace(/^Digit/u, ""))) {
							return true
						}
						return false
					}
					// Mod+V waits a moment for the paste it starts: an image on the clipboard becomes a layer,
					// copied layers paste back, other text becomes a text layer, and anything else pastes the
					// canvas's own copy, also when no paste event comes
					let pasting = 0
					const pasteKey = (e: KeyboardEvent) =>
						CanvasViewportMessage.PressedKey({ key: e.key, repeat: false, ...mods(e) })
					const control = controlFocus(document)
					const keydown = (e: KeyboardEvent) => {
						if (e.defaultPrevented || e.isComposing || isTypingTarget(e.target) || !active()) {
							return
						}
						if (control.keeps(e.key)) {
							return
						}
						// a menu open from a button closes at Escape, and the tool stays
						if (e.key === "Escape" && document.activeElement !== node && covered()) {
							return
						}
						if (
							ui(e) &&
							controlKeeps(
								e.key,
								(e.target as Element).closest(OVERLAYS) === null ? "button" : "overlay",
							)
						) {
							return
						}
						if (!node.contains(document.activeElement) && !hovered && worksControl(e.key)) {
							return
						}
						if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "v") {
							clearTimeout(pasting)
							const key = pasteKey(e)
							pasting = window.setTimeout(() => {
								pasting = 0
								offer(key)
							}, 150)
							return
						}
						if (handled(e)) {
							e.preventDefault()
						}
						remodify(e)
						offer(CanvasViewportMessage.PressedKey({ key: keyOf(e), repeat: e.repeat, ...mods(e) }))
					}
					const paste = (e: ClipboardEvent) => {
						if (pasting === 0) {
							return
						}
						const images = imagesIn(e.clipboardData)
						const svgs = svgsIn(e.clipboardData)
						// text that holds layers or an SVG wins over a picture of them
						const html = e.clipboardData?.getData("text/html") ?? ""
						const read =
							e.clipboardData === null
								? null
								: readPaste({
										html,
										text: e.clipboardData.getData("text/plain"),
										svg: e.clipboardData.getData("image/svg+xml"),
									})
						const pasted =
							read?._tag === "Layers" || (images.length === 0 && svgs.length === 0) ? read : null
						// another design app's layers: read once the reader loads, or pasted as what else came with them
						const archive = designArchive(html)
						if (archive !== null) {
							clearTimeout(pasting)
							pasting = 0
							e.preventDefault()
							const fallback = () => {
								if (pasted !== null) {
									offer(
										pasted._tag === "Layers"
											? CanvasViewportMessage.PastedLayers({ shapes: pasted.shapes, outside: true })
											: CanvasViewportMessage.PastedText({ text: pasted.text }),
									)
								}
							}
							void import("./DesignPaste.ts")
								.then(({ designShapes }) =>
									offer(
										CanvasViewportMessage.PastedLayers({
											shapes: designShapes(archive),
											outside: true,
											source: "a design app",
										}),
									),
								)
								.catch(fallback)
							return
						}
						if (images.length === 0 && svgs.length === 0 && pasted === null) {
							return
						}
						clearTimeout(pasting)
						pasting = 0
						e.preventDefault()
						if (pasted === null && svgs.length > 0) {
							svgs.forEach((file) =>
								readSvg(file, (shapes) =>
									offer(CanvasViewportMessage.PastedLayers({ shapes, outside: true })),
								),
							)
						}
						if (pasted !== null) {
							offer(
								pasted._tag === "Layers"
									? CanvasViewportMessage.PastedLayers({
											shapes: pasted.shapes,
											...(pasted.outside === true && { outside: true }),
											...(pasted.source !== undefined && { source: pasted.source }),
										})
									: CanvasViewportMessage.PastedText({ text: pasted.text }),
							)
						} else {
							images.forEach((file, i) =>
								readImage(file, node.dataset.uploads !== undefined, (image) =>
									offer(
										CanvasViewportMessage.DroppedImage({
											...image,
											x: 0,
											y: 0,
											at: false,
											index: i,
										}),
									),
								),
							)
						}
					}
					const dragover = (e: DragEvent) => {
						const types = e.dataTransfer?.types ?? []
						if (!types.includes("Files") && !types.includes(LAYERS_DRAG)) {
							return
						}
						e.preventDefault()
						if (e.dataTransfer !== null) {
							e.dataTransfer.dropEffect = "copy"
						}
					}
					const drop = (e: DragEvent) => {
						// layers dragged from beside the canvas, such as a library's: a copy goes where they are let go
						const layers = e.dataTransfer?.getData(LAYERS_DRAG) ?? ""
						if (layers !== "") {
							e.preventDefault()
							const read = readPaste({ html: "", text: layers })
							if (read?._tag === "Layers") {
								offer(
									CanvasViewportMessage.PastedLayers({
										shapes: read.shapes,
										outside: true,
										...local(e),
									}),
								)
							}
							return
						}
						const images = imagesIn(e.dataTransfer)
						const svgs = svgsIn(e.dataTransfer)
						// a whiteboard reads other files too: a saved board
						const others =
							node.dataset.files === undefined
								? []
								: filesIn(e.dataTransfer).filter((f) => !images.includes(f) && !svgs.includes(f))
						if (images.length === 0 && svgs.length === 0 && others.length === 0) {
							return
						}
						e.preventDefault()
						const at = local(e)
						others.forEach((file) =>
							offer(CanvasViewportMessage.DroppedFile({ uri: URL.createObjectURL(file), ...at })),
						)
						svgs.forEach((file) =>
							readSvg(file, (shapes) =>
								offer(CanvasViewportMessage.PastedLayers({ shapes, outside: true, ...at })),
							),
						)
						images.forEach((file, i) =>
							readImage(file, node.dataset.uploads !== undefined, (image) =>
								offer(CanvasViewportMessage.DroppedImage({ ...image, ...at, at: true, index: i })),
							),
						)
					}
					// Shift, Alt or Mod pressed or let go mid-drag changes the gesture now, not at the next move
					const remodify = (e: KeyboardEvent) => {
						if (
							pressed === null ||
							lastMove === null ||
							(e.key !== "Shift" && e.key !== "Alt" && e.key !== "Meta" && e.key !== "Control")
						) {
							return
						}
						offer(
							CanvasViewportMessage.MovedPointer({
								...local(lastMove),
								target: hitAt(lastMove),
								pressed: true,
								...mods(e),
							}),
						)
					}
					const keyup = (e: KeyboardEvent) => {
						remodify(e)
						if (
							e.key === " " ||
							e.key === "Alt" ||
							e.key === "Shift" ||
							e.key === "Meta" ||
							e.key === "Control"
						) {
							offer(CanvasViewportMessage.ReleasedKey({ key: e.key }))
						}
					}
					const blur = () => {
						offer(CanvasViewportMessage.ReleasedKey({ key: " " }))
						offer(CanvasViewportMessage.ReleasedKey({ key: "Alt" }))
						// let go over another window it is not heard here
						offer(CanvasViewportMessage.ReleasedKey({ key: "Meta" }))
					}
					// Safari's own pinch: cancel it so the page doesn't zoom; the wheel carries ctrlKey for it elsewhere
					const gesture = (e: Event) => e.preventDefault()
					const observer = new ResizeObserver(() =>
						offer(
							CanvasViewportMessage.MeasuredViewport({ w: node.clientWidth, h: node.clientHeight }),
						),
					)
					observer.observe(node)
					node.addEventListener("pointerdown", down)
					node.addEventListener("pointermove", move)
					node.addEventListener("pointerup", up)
					node.addEventListener("pointercancel", cancel)
					node.addEventListener("pointerleave", leave)
					node.addEventListener("pointerenter", enter)
					node.addEventListener("pointerleave", exit)
					node.addEventListener("wheel", onWheel, { passive: false })
					node.addEventListener("gesturestart", gesture)
					node.addEventListener("contextmenu", keepOwnMenu)
					node.addEventListener("touchstart", keepOwnMenu, { passive: true })
					node.addEventListener("auxclick", gesture)
					const unfocused = control.listen()
					document.addEventListener("keydown", keydown)
					document.addEventListener("keyup", keyup)
					document.addEventListener("paste", paste)
					node.addEventListener("dragover", dragover)
					node.addEventListener("drop", drop)
					window.addEventListener("blur", blur)
					return () => {
						cancelAnimationFrame(frame)
						observer.disconnect()
						node.removeEventListener("pointerdown", down)
						node.removeEventListener("pointermove", move)
						node.removeEventListener("pointerup", up)
						node.removeEventListener("pointercancel", cancel)
						node.removeEventListener("pointerleave", leave)
						node.removeEventListener("pointerenter", enter)
						node.removeEventListener("pointerleave", exit)
						node.removeEventListener("wheel", onWheel)
						node.removeEventListener("gesturestart", gesture)
						node.removeEventListener("contextmenu", keepOwnMenu)
						node.removeEventListener("touchstart", keepOwnMenu)
						letGo()
						node.removeEventListener("auxclick", gesture)
						clearTimeout(pasting)
						unfocused()
						document.removeEventListener("keydown", keydown)
						document.removeEventListener("keyup", keyup)
						document.removeEventListener("paste", paste)
						node.removeEventListener("dragover", dragover)
						node.removeEventListener("drop", drop)
						window.removeEventListener("blur", blur)
					}
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

const DraftRef = /* @__PURE__ */ Html.ref("CanvasViewport.draft", "textarea")
const silent = () => Component.noop

const px = (n: number) => `${round(n, 3)}px`

const pulse = stylex.keyframes({
	"0%": { opacity: 1 },
	"50%": { opacity: 0.45 },
	"100%": { opacity: 1 },
})

const styles = stylex.create({
	root: {
		position: "relative",
		overflow: "hidden",
		width: "100%",
		height: "100%",
		minHeight: 240,
		backgroundColor: canvasColor.stage,
		touchAction: "none",
		userSelect: "none",
		WebkitUserSelect: "none",
		overscrollBehavior: "none",
		// a ring inside the edge when the keyboard brings focus here; none for a click
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		fontFamily: family.sans,
		color: color.fg,
	},
	select: { cursor: "default" },
	hand: { cursor: "grab" },
	grabbing: { cursor: "grabbing" },
	cross: { cursor: "crosshair" },
	text: { cursor: "text" },
	comment: { cursor: "cell" },
	// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
	plane: { position: "absolute", left: 0, top: 0, width: 0, height: 0, transformOrigin: "0 0" },
	// until the canvas knows its size the camera isn't fitted yet: show nothing rather than a jump
	unmeasured: { visibility: "hidden" },
	layer: { position: "absolute", inset: 0, pointerEvents: "none" },
	shape: { position: "absolute", boxSizing: "border-box", transformOrigin: "center" },
	clip: { overflow: "hidden" },
	textBody: { whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: 0 },
	labelBody: { whiteSpace: "pre" },
	// fixed shape: a sticky note is drawn on the canvas, the same paper in every theme
	sticky: {
		boxSizing: "border-box",
		padding: 16,
		boxShadow: "0 1px 2px rgb(0 0 0 / 0.12), 0 6px 16px -6px rgb(0 0 0 / 0.25)",
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		textAlign: "center",
	},
	svg: { position: "absolute", overflow: "visible", pointerEvents: "none" },
	hit: { pointerEvents: "stroke" },
	hitFill: { pointerEvents: "fill" },
	// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
	shapeSvg: {
		position: "absolute",
		left: 0,
		top: 0,
		width: "100%",
		height: "100%",
		overflow: "visible",
		pointerEvents: "none",
	},
	labelHit: { fill: "transparent", pointerEvents: "all" },
	labelText: { pointerEvents: "all", userSelect: "none" },
	// a followed view glides between the positions it's told, as the person's cursor does
	// eslint-disable-next-line no-restricted-syntax -- a steady glide timed to how often positions arrive, not a UI duration
	following: {
		transitionProperty: { default: "transform", "@media (prefers-reduced-motion: reduce)": "none" },
		transitionDuration: "420ms",
		transitionTimingFunction: "linear",
	},
	editorLabelSheet: { backgroundColor: canvasColor.sheet },
	editorLabel: {
		textAlign: "center",
		backgroundColor: canvasColor.stage,
		borderRadius: `calc(${corner.tag} - 2px)`,
	},
	componentSet: {
		outlineWidth: 1,
		outlineStyle: "dashed",
		outlineColor: canvasColor.component,
		outlineOffset: 0,
		borderRadius: `calc(${corner.tag} - 2px)`,
	},
	image: { backgroundSize: "cover", backgroundPosition: "center" },
	// the whole of a picture under the part of it that shows
	whole: { position: "absolute" },
	// and around that part while it is being cropped: faint, over what else is there
	around: { position: "absolute", opacity: 0.35, pointerEvents: "none" },
	// a picture the app is still storing shows through a veil
	uploading: {
		"::after": {
			content: '""',
			position: "absolute",
			inset: 0,
			backgroundColor: color.panel,
			opacity: 0.45,
			pointerEvents: "none",
		},
	},
	overlay: {
		position: "absolute",
		inset: 0,
		width: "100%",
		height: "100%",
		overflow: "visible",
		pointerEvents: "none",
	},
	handle: { pointerEvents: "all" },
	endHandle: { cursor: "move" },
	guideX: { pointerEvents: "stroke", cursor: "ew-resize" },
	guideY: { pointerEvents: "stroke", cursor: "ns-resize" },
	ruler: {
		position: "absolute",
		overflow: "hidden",
		backgroundColor: color.panel,
		color: color.muted,
		userSelect: "none",
		touchAction: "none",
	},
	// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
	rulerTop: {
		top: 0,
		left: 0,
		right: 0,
		height: 20,
		borderBottomWidth: 1,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		cursor: "ns-resize",
	},
	// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
	rulerLeft: {
		top: 0,
		left: 0,
		bottom: 0,
		width: 20,
		borderRightWidth: 1,
		borderRightStyle: "solid",
		borderRightColor: color.line,
		cursor: "ew-resize",
	},
	// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
	rulerCorner: {
		top: 0,
		left: 0,
		width: 20,
		height: 20,
		borderRightWidth: 1,
		borderBottomWidth: 1,
		borderRightStyle: "solid",
		borderBottomStyle: "solid",
		borderRightColor: color.line,
		borderBottomColor: color.line,
	},
	rulerSvg: {
		position: "absolute",
		inset: 0,
		width: "100%",
		height: "100%",
		fontSize: font.xxs,
		fill: "currentColor",
	},
	label: {
		position: "absolute",
		// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
		left: 0,
		top: 0,
		maxWidth: 400,
		overflow: "hidden",
		whiteSpace: "nowrap",
		textOverflow: "ellipsis",
		fontSize: font.xs,
		lineHeight: leading.body,
		color: {
			default: canvasColor.frameLabel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		pointerEvents: "auto",
		cursor: "default",
	},
	// BOARD_FRAME.name, written out: a style is read before any module runs
	labelBoard: {
		fontSize: 14,
		color: {
			default: canvasColor.boardFrameName,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
	},
	labelSelected: {
		color: {
			default: canvasColor.selection,
			":hover": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": canvasColor.selection,
			},
		},
	},
	labelComponent: {
		color: {
			default: canvasColor.component,
			":hover": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": canvasColor.component,
			},
		},
	},
	labelAgent: {
		color: {
			default: canvasColor.agent,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": canvasColor.agent },
		},
		fontWeight: weight.medium,
	},
	generating: {
		animationName: { default: pulse, "@media (prefers-reduced-motion: reduce)": "none" },
		animationDuration: motion.pulse,
		animationIterationCount: "infinite",
		animationTimingFunction: motion.easeInOut,
	},
	pill: {
		position: "absolute",
		// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
		left: 0,
		top: 0,
		translate: "-50% 0",
		paddingInline: 5,
		borderRadius: `calc(${corner.tag} - 2px)`,
		fontSize: font.xs,
		lineHeight: leading.body,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
		color: canvasColor.selectionFg,
		backgroundColor: canvasColor.selection,
		pointerEvents: "none",
	},
	pillGuide: { backgroundColor: canvasColor.guide },
	pillMeasure: { backgroundColor: canvasColor.measure },
	pillComponent: { backgroundColor: canvasColor.component },
	pillCenter: { translate: "-50% -50%" },
	// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
	cursor: {
		position: "absolute",
		left: 0,
		top: 0,
		pointerEvents: "none",
		willChange: "transform",
		opacity: 0,
	},
	// let go, a laser's line fades where it is
	laser: { transitionProperty: "opacity", transitionDuration: "600ms" },
	cursorTag: {
		position: "absolute",
		// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
		left: 14,
		top: 16,
		paddingInline: space.sm,
		paddingBlock: space.xxs,
		borderRadius: corner.pill,
		fontSize: font.xs,
		fontWeight: weight.medium,
		lineHeight: leading.body,
		whiteSpace: "nowrap",
		color: canvasColor.selectionFg,
	},
	pinInitials: { "::before": { content: "attr(data-initials)" } },
	review: {
		position: "absolute",
		// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
		left: 0,
		top: 0,
		display: "flex",
		gap: space.xxs,
		padding: space.xxs,
		translate: "-100% 6px",
		borderRadius: corner.control,
		backgroundColor: color.overlay,
		boxShadow: elevation.menu,
		pointerEvents: "auto",
	},
	reviewButton: {
		height: {
			default: `calc(${density.control} - 8px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		scale: { default: 1, ":active": motion.press },
		transitionProperty: "scale",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	reviewKeep: {
		backgroundColor: {
			default: canvasColor.agent,
			"@media (hover: hover) and (pointer: fine)": {
				default: canvasColor.agent,
				":hover": canvasColor.agent,
			},
		},
		color: canvasColor.selectionFg,
	},
	// under what it is about, in its middle
	unlock: { translate: "-50% 6px" },
	// where the tools are not: at the foot, and on a narrow canvas above the row the zoom is in
	back: {
		position: "absolute",
		bottom: { default: space.lg, "@container (max-width: 639px)": 136 },
		insetInlineStart: "50%",
		transform: "translateX(-50%)",
		padding: space.xxs,
		borderRadius: corner.control,
		backgroundColor: color.overlay,
		boxShadow: elevation.menu,
		pointerEvents: "auto",
	},
	// a shape's link: a small round mark over its top right corner, in the page's own colors
	linkMark: {
		position: "absolute",
		// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
		left: 0,
		top: 0,
		display: "grid",
		placeItems: "center",
		width: 22,
		height: 22,
		translate: "-50% -50%",
		borderRadius: "50%",
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		color: color.fg,
		boxShadow: elevation.raised,
		cursor: "pointer",
		pointerEvents: "auto",
		textDecoration: "none",
	},
	// fixed shape: a comment pin on the canvas keeps its teardrop in every theme
	pin: {
		position: "absolute",
		// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
		left: 0,
		top: 0,
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		padding: 0,
		borderWidth: 2,
		borderStyle: "solid",
		borderColor: color.panel,
		borderStartStartRadius: 14,
		borderStartEndRadius: 14,
		borderEndEndRadius: 14,
		borderEndStartRadius: 2,
		translate: "0 -100%",
		color: canvasColor.selectionFg,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.semibold,
		boxShadow: elevation.raised,
		cursor: "pointer",
		pointerEvents: "auto",
		transitionProperty: "scale",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		scale: { default: 1, ":active": motion.press },
		transformOrigin: "0 100%",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		"::before": { content: "''", position: "absolute", inset: `min(-6px, ${touchArea.reach})` },
	},
	pinActive: { scale: 1.15 },
	pinResolved: { opacity: 0.55 },
	editor: {
		position: "absolute",
		// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
		left: 0,
		top: 0,
		margin: 0,
		padding: 0,
		borderWidth: 0,
		resize: "none",
		overflow: "hidden",
		backgroundColor: "transparent",
		outline: "none",
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		transformOrigin: "0 0",
		pointerEvents: "auto",
		caretColor: canvasColor.selection,
	},
	// a drawing board is a sheet of its own, white in the light and near black in the dark
	sheet: { backgroundColor: canvasColor.sheet },
	// eslint-disable-next-line no-restricted-syntax -- canvas coordinates run left to right in every direction
	textBar: { position: "absolute", left: 0, top: 0 },
	editorTitle: {
		maxWidth: 400,
		whiteSpace: "nowrap",
		fontFamily: "inherit",
		fontSize: font.xs,
		lineHeight: leading.body,
		color: color.fg,
		pointerEvents: "auto",
	},
	editorTitleBoard: { fontSize: 14 },
	// under the bar of tools, which the app floats over the canvas; a phone has neither the room nor the keys
	hint: {
		position: "absolute",
		insetBlockStart: 62,
		insetInline: 0,
		margin: 0,
		display: { default: "block", "@container (max-width: 639px)": "none" },
		paddingInline: space.lg,
		textAlign: "center",
		fontSize: font.xs,
		lineHeight: leading.body,
		color: color.muted,
		pointerEvents: "none",
	},
	editorHug: { whiteSpace: "pre", overflowWrap: "normal" },
	editorSticky: { textAlign: "center", padding: space.xl, boxSizing: "border-box" },
	chrome: {
		position: "absolute",
		insetInlineEnd: space.lg,
		// a narrow canvas keeps the bottom for the tools: the zoom moves to the top
		bottom: { default: space.lg, "@container (max-width: 639px)": "auto" },
		top: { default: "auto", "@container (max-width: 639px)": space.lg },
		display: "flex",
		alignItems: "flex-end",
		// stacked, so the corner stays narrow beside a centred toolbar
		flexDirection: "column",
		gap: space.md,
		pointerEvents: "none",
	},
	chromeStart: {
		insetInlineEnd: "auto",
		insetInlineStart: space.lg,
		alignItems: "flex-start",
	},
	// on a narrow canvas whose tools are at the bottom: at the start, just above them
	chromeLow: {
		insetInlineEnd: { default: space.lg, "@container (max-width: 639px)": "auto" },
		insetInlineStart: { default: "auto", "@container (max-width: 639px)": space.lg },
		top: "auto",
	},
	chromeLowStart: { top: "auto" },
	minimap: {
		display: { default: "block", "@container (max-width: 560px)": "none" },
		overflow: "hidden",
		width: 176,
		height: 120,
		borderRadius: corner.control,
		backgroundColor: color.overlay,
		boxShadow: elevation.raised,
		pointerEvents: "auto",
		cursor: "pointer",
		touchAction: "none",
	},
	host: {
		containerType: "size",
		position: "relative",
		width: "100%",
		height: "100%",
		minHeight: 0,
	},
})

/** A person's color, deepened so white text on it reads at 4.5:1 whatever the hue. */
const deepen = (tone: string) => `color-mix(in oklab, ${tone} 72%, black)`

const dyn = stylex.create({
	transform: (transform: string) => ({ transform }),
	// the plane carries its zoom too, for what keeps its size on screen (`perScreen`)
	plane: (transform: string, zoom: string) => ({ transform, "--canvas-zoom": zoom }),
	// eslint-disable-next-line no-restricted-syntax -- canvas coordinates
	place: (left: string, top: string, width: string, height: string) => ({
		left,
		top,
		width,
		height,
	}),
	turn: (rotate: string) => ({ rotate }),
	sheet: (backgroundColor: string) => ({ backgroundColor }),
	look: (
		backgroundImage: string,
		outlineWidth: string,
		outlineStyle: "solid" | "dashed" | "dotted" | "none",
		outlineColor: string,
		outlineOffset: string,
		boxShadow: string,
		borderRadius: string,
		opacity: string,
		filter: string,
	) => ({
		backgroundImage,
		outlineWidth,
		outlineStyle,
		outlineColor,
		outlineOffset,
		boxShadow,
		borderRadius,
		opacity,
		filter,
	}),
	type: (
		fontFamily: string,
		fontSize: string,
		fontWeight: string,
		lineHeight: string,
		letterSpacing: string,
		textAlign: "left" | "center" | "right",
		color: string,
	) => ({ fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, textAlign, color }),
	deco: (
		fontStyle: "normal" | "italic",
		textDecorationLine: "none" | "underline" | "line-through",
	) => ({ fontStyle, textDecorationLine }),
	dots: (backgroundImage: string, backgroundSize: string, backgroundPosition: string) => ({
		backgroundImage,
		backgroundSize,
		backgroundPosition,
	}),
	// with its tools at the bottom of a narrow canvas, the zoom sits `above` pixels up, beside the undo pair
	low: (above: number) => ({
		bottom: { default: space.lg, "@container (max-width: 639px)": `${above}px` },
	}),
	image: (backgroundImage: string) => ({ backgroundImage }),
	origin: (transformOrigin: string) => ({ transformOrigin }),
	tint: (backgroundColor: string) => ({ backgroundColor }),
	at: (transform: string) => ({ transform }),
	max: (maxWidth: string) => ({ maxWidth }),
	fade: (opacity: string) => ({ opacity }),
	padTop: (paddingTop: string) => ({ paddingTop }),
})

/** A shape's top fill as CSS: what a label sitting on it knocks out its line with. */
type Css = (hex: string, opacity?: number) => string

/** A length on the plane that stays this many pixels on screen at any zoom. */
const perScreen = (length: number) => `calc(${length}px / var(--canvas-zoom, 1))`

/** Stacked fills as one CSS background: the last paint is on top. */
const backgroundOf = (shape: Shape, css: Css = toCss) => {
	const fills = visiblePaints(shape.fills)
	if (fills.length === 0) {
		return "none"
	}
	return [...fills]
		.reverse()
		.map((f) => paintImage(f, css))
		.join(", ")
}

const strokeOf = (shape: Shape, css: Css = toCss) => {
	const stroke = visiblePaints(shape.strokes)[0]
	const width = shape.strokeWidth ?? 1
	if (stroke === undefined || width <= 0) {
		return { width: "0px", style: "none" as const, color: "transparent", offset: "0px" }
	}
	return {
		width: `${width}px`,
		style: shape.dash ?? "solid",
		color: css(stroke.color, stroke.opacity ?? 1),
		offset: `${-width}px`,
	}
}

const effectsOf = (shape: Shape) => {
	const effects = (shape.effects ?? []).filter((e) => e.visible !== false)
	const shadows = effects
		.filter((e) => e.kind !== "blur")
		.map(
			(e) =>
				`${e.kind === "inner-shadow" ? "inset " : ""}${e.x}px ${e.y}px ${e.blur}px ${e.spread}px ${toCss(e.color)}`,
		)
	const blur = effects.find((e) => e.kind === "blur")
	return {
		shadow: shadows.length === 0 ? "none" : shadows.join(", "),
		filter: blur === undefined ? "none" : `blur(${blur.blur}px)`,
	}
}

const cursorFor = (props: CanvasViewportProps, model: CanvasViewportModel) => {
	if (model.gesture._tag === "Panning") {
		return styles.grabbing
	}
	if (model.space || props.tool === "hand") {
		return styles.hand
	}
	if (props.tool === "text") {
		return styles.text
	}
	if (props.tool === "comment") {
		return styles.comment
	}
	if (props.tool !== "select" && props.tool !== "laser") {
		return styles.cross
	}
	return styles.select
}

const connectorPath = (a: Point, b: Point, route: Shape["route"]) => {
	if (route === "elbow") {
		if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
			const mx = (a.x + b.x) / 2
			return {
				d: `M${a.x} ${a.y} L${mx} ${a.y} L${mx} ${b.y} L${b.x} ${b.y}`,
				last: { x: mx, y: b.y },
			}
		}
		const my = (a.y + b.y) / 2
		return {
			d: `M${a.x} ${a.y} L${a.x} ${my} L${b.x} ${my} L${b.x} ${b.y}`,
			last: { x: b.x, y: my },
		}
	}
	if (route === "curved") {
		const dx = Math.max(40, Math.abs(b.x - a.x) / 2)
		const c1 = { x: a.x + dx * Math.sign(b.x - a.x || 1), y: a.y }
		const c2 = { x: b.x - dx * Math.sign(b.x - a.x || 1), y: b.y }
		return { d: `M${a.x} ${a.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`, last: c2 }
	}
	return { d: `M${a.x} ${a.y} L${b.x} ${b.y}`, last: a }
}

type H = Html.H<CanvasViewportMessage>

// the text bar's size, to keep it inside the view
const TEXT_BAR_H = 32
const TEXT_BAR_W = 520
/** The room a text field keeps past its words for the caret. */
const CARET_W = 2
const textBarKeys: ReadonlySet<string> = new Set(["b", "i", "u", "<", ">"])

/** One shape and what's inside it, placed relative to its parent at `ox`, `oy`. */
const ShapeView = (
	h: H,
	index: SceneIndex,
	shape: Shape,
	ox: number,
	oy: number,
	preview: ReadonlyMap<string, Shape>,
	editing: string | null,
	sketch?: boolean,
): View.Content<CanvasViewportMessage> | null => {
	const s = preview.get(shape.id) ?? shape
	if (s.hidden === true) {
		return null
	}
	const kids = index.children.get(s.id) ?? []
	const attrs = { "data-shape": s.id }
	const board = sketch !== undefined
	const css: Css = board ? boardCss : toCss
	if (isConnector(s)) {
		const {
			a: a0,
			b: b0,
			via: via0,
		} = connectorRoute({ ...index, byId: new Map([...index.byId, ...preview]) }, s)
		const a = { x: a0.x - ox, y: a0.y - oy },
			b = { x: b0.x - ox, y: b0.y - oy }
		const stroke = visiblePaints(s.strokes)[0]
		const width = s.strokeWidth ?? 2
		const ink = css(stroke === undefined ? defaultInk : stroke.color, stroke?.opacity ?? 1)
		const via = via0?.map((p) => ({ x: p.x - ox, y: p.y - oy }))
		const { path, heads, ink: drawn } = headedLine(s, a, b, via, width)
		const dash = dashArray(s.dash, width)
		const text = editing === s.id ? "" : (s.text ?? "")
		const size = s.font?.size ?? 16
		// a line that goes all the way round has an inside, filled as a box's is
		const fill = isLoop(s) ? visiblePaints(s.fills)[0] : undefined
		const fillCss = fill === undefined ? null : css(fill.color, fill.opacity ?? 1)
		const hatch = fillCss === null ? "" : loopHatch(s, sketch === true, s.roughness ?? 1)
		const clip = `clip-${s.id}`
		const label = text === "" ? null : arrowLabel(s, { a, b, via }, path.mid, text)
		const cut = `cut-${s.id}`
		return h.svg
			.key(s.id)
			.attrs({
				...attrs,
				...sx(styles.svg, dyn.place("0px", "0px", "1px", "1px")),
				width: "1",
				height: "1",
				...(s.opacity !== undefined && s.opacity < 1 && { opacity: String(s.opacity) }),
			})
			.children(
				hatch !== "" &&
					h.defs.children(h.clipPath.attrs({ id: clip }).children(h.path.attrs({ d: path.d }))),
				fillCss !== null &&
					h.path.attrs({
						d: path.d,
						fill: hatch === "" ? fillCss : "transparent",
						stroke: "none",
						...sx(styles.hitFill),
					}),
				hatch !== "" &&
					h.g.attrs({ "clip-path": `url(#${clip})` }).children(
						h.path.attrs({
							d: hatch,
							transform: `translate(${round(s.x - ox)} ${round(s.y - oy)})`,
							fill: "none",
							stroke: fillCss ?? "none",
							"stroke-width": String(Math.max(1, Math.min(2, width / 2 + 0.5))),
							"stroke-linecap": "round",
						}),
					),
				label !== null &&
					h.clipPath
						.key("cut")
						.attrs({ id: cut })
						.children(h.path.attrs({ d: label.rest })),
				h.path.attrs({
					d: path.d,
					fill: "none",
					stroke: "transparent",
					"stroke-width": String(Math.max(12, width + 10)),
					...sx(styles.hit),
				}),
				h.path.attrs({
					...(label !== null && { "clip-path": `url(#${cut})` }),
					d:
						sketch === true
							? sketchRoute(s.id, drawn.a, drawn.b, drawn.route, s.roughness ?? 1, drawn.via)
							: routePath(drawn.a, drawn.b, drawn.route, drawn.via).d,
					fill: "none",
					stroke: ink,
					"stroke-width": String(width),
					"stroke-linecap": "round",
					"stroke-linejoin": "round",
					...(dash !== undefined && { "stroke-dasharray": dash }),
				}),
				heads.map((head, i) =>
					h.path.key(`head-${i}`).attrs({
						d: head.d,
						fill: head.filled ? ink : "none",
						stroke: ink,
						"stroke-width": String(width),
						"stroke-linecap": "round",
						"stroke-linejoin": "round",
					}),
				),
				label !== null &&
					h.g.key("label").children(
						h.rect.attrs({
							x: String(round(label.x)),
							y: String(round(label.y)),
							width: String(round(label.w)),
							height: String(round(label.h)),
							...sx(styles.labelHit),
						}),
						h.svgText
							.attrs({
								x: String(round(path.mid.x)),
								y: String(round(path.mid.y - ((label.lines.length - 1) * label.leading) / 2)),
								"text-anchor": "middle",
								"dominant-baseline": "central",
								fill: ink,
								"font-size": String(size),
								"font-family": `${s.font?.family ?? "Inter"}, Inter, ui-sans-serif, system-ui, sans-serif`,
								...sx(styles.labelText),
							})
							.children(
								label.lines.map((line, i) =>
									h.tspan
										.key(`l${i}`)
										.attrs({ x: String(round(path.mid.x)), dy: i === 0 ? "0" : `${label.leading}` })
										.children(line),
								),
							),
					),
			)
	}
	const rotation = s.rotation ?? 0
	const place = dyn.place(px(s.x - ox), px(s.y - oy), px(s.w), px(s.h))
	const turn = rotation === 0 ? null : dyn.turn(`${rotation}deg`)
	if (s.kind === "draw") {
		const stroke = visiblePaints(s.strokes)[0]
		const width = s.strokeWidth ?? 2
		const d = inkPath(s.points ?? [])
		const ink = css(stroke === undefined ? defaultInk : stroke.color, stroke?.opacity ?? 1)
		// a whiteboard's pen draws a filled outline that swells and thins with speed
		const outline = board && s.highlight !== true
		return h.svg
			.key(s.id)
			.attrs({
				...attrs,
				...sx(styles.svg, place, turn),
				viewBox: `0 0 ${Math.max(1, s.w)} ${Math.max(1, s.h)}`,
				preserveAspectRatio: "none",
				...(s.opacity !== undefined && s.opacity < 1 && { opacity: String(s.opacity) }),
			})
			.children(
				h.path.attrs({
					d,
					fill: "none",
					stroke: "transparent",
					"stroke-width": String(Math.max(12, width + 8)),
					"stroke-linecap": "round",
					...sx(styles.hit),
				}),
				outline
					? h.path.attrs({
							d: inkOutline(s.points ?? [], inkSize(width), s.pressures),
							fill: ink,
							stroke: "none",
						})
					: h.path.attrs({
							d,
							fill: "none",
							stroke: ink,
							"stroke-width": String(width),
							"stroke-linecap": "round",
							"stroke-linejoin": "round",
							"vector-effect": "non-scaling-stroke",
						}),
			)
	}
	if (s.kind === "path" && s.path !== undefined) {
		const d = outlinesData(outlinesOf(s))
		const fill = outlinesOf(s).some((p) => p.closed) ? visiblePaints(s.fills).at(-1) : undefined
		const stroke = visiblePaints(s.strokes).at(-1)
		const width = s.strokeWidth ?? (stroke === undefined ? 0 : 1)
		return h.svg
			.key(s.id)
			.attrs({
				...attrs,
				...sx(styles.svg, place, turn),
				viewBox: `0 0 ${Math.max(1, s.w)} ${Math.max(1, s.h)}`,
				preserveAspectRatio: "none",
				...(s.opacity !== undefined && s.opacity < 1 && { opacity: String(s.opacity) }),
			})
			.children(
				h.path.attrs({
					d,
					fill: "none",
					stroke: "transparent",
					"stroke-width": String(Math.max(12, width + 8)),
					"vector-effect": "non-scaling-stroke",
					...sx(styles.hit),
				}),
				h.path.attrs({
					d,
					fill: fill === undefined ? "none" : css(fill.color, fill.opacity ?? 1),
					...(s.fillRule === "evenodd" && { "fill-rule": "evenodd" }),
					stroke:
						stroke === undefined || width <= 0 ? "none" : css(stroke.color, stroke.opacity ?? 1),
					"stroke-width": String(width),
					"stroke-linecap": "round",
					"stroke-linejoin": "round",
					"vector-effect": "non-scaling-stroke",
					...(fill !== undefined && sx(styles.hitFill)),
				}),
			)
	}
	// a whiteboard draws boxes, ellipses and diamonds as paths: hand-drawn, hatched or both
	if (
		(s.kind === "rect" || s.kind === "ellipse" || s.kind === "diamond") &&
		(board || s.kind === "diamond" || (s.fillStyle ?? "solid") !== "solid")
	) {
		const paths = shapePaths(s, sketch === true, s.roughness ?? 1)
		const fill = visiblePaints(s.fills)[0]
		const ink = visiblePaints(s.strokes)[0]
		const width = s.strokeWidth ?? (ink === undefined ? 0 : 1)
		const fillCss = fill === undefined ? null : css(fill.color, fill.opacity ?? 1)
		const hatch = paths.hatch !== "" && fillCss !== null
		const dash = dashArray(s.dash, width)
		const clip = `clip-${s.id}`
		return h.div
			.key(s.id)
			.attrs({
				...attrs,
				...sx(styles.shape, place, turn, s.opacity !== undefined && dyn.fade(String(s.opacity))),
			})
			.children(
				h.svg
					.attrs({
						"aria-hidden": "true",
						viewBox: `0 0 ${round(Math.max(1, s.w))} ${round(Math.max(1, s.h))}`,
						...sx(styles.shapeSvg),
					})
					.children(
						hatch &&
							h.defs.children(
								h.clipPath.attrs({ id: clip }).children(h.path.attrs({ d: paths.area })),
							),
						fillCss !== null &&
							!hatch &&
							h.path.attrs({ d: paths.area, fill: fillCss, stroke: "none" }),
						hatch &&
							h.path.attrs({
								d: paths.hatch,
								fill: "none",
								stroke: fillCss,
								"stroke-width": String(Math.max(1, Math.min(2, width / 2 + 0.5))),
								"stroke-linecap": "round",
								"clip-path": `url(#${clip})`,
							}),
						ink !== undefined &&
							width > 0 &&
							h.path.attrs({
								d: paths.stroke,
								fill: "none",
								stroke: css(ink.color, ink.opacity ?? 1),
								"stroke-width": String(width),
								"stroke-linecap": "round",
								"stroke-linejoin": "round",
								...(dash !== undefined && { "stroke-dasharray": dash }),
							}),
					),
				kids.map((k) => ShapeView(h, index, k, s.x, s.y, preview, editing, sketch)),
			)
	}
	const fx = effectsOf(s)
	const stroke = strokeOf(s, css)
	const radiusValue = s.kind === "ellipse" ? "50%" : px(s.radius ?? 0)
	// a whiteboard's frame is its line alone, whatever color it was kept with: a sheet laid on a sheet is not seen
	const bordered = board && s.kind === "frame"
	const look =
		s.kind === "group"
			? null
			: bordered
				? dyn.look(
						"none",
						perScreen(BOARD_FRAME.line),
						"solid",
						canvasColor.boardFrame,
						perScreen(-BOARD_FRAME.line / 2),
						"none",
						perScreen(BOARD_FRAME.radius),
						String(s.opacity ?? 1),
						"none",
					)
				: dyn.look(
						s.kind === "text" ? "none" : backgroundOf(s, css),
						stroke.width,
						stroke.style,
						stroke.color,
						stroke.offset,
						s.kind === "sticky"
							? "0 1px 2px rgb(0 0 0 / 0.12), 0 6px 16px -6px rgb(0 0 0 / 0.25)"
							: fx.shadow,
						radiusValue,
						String(s.opacity ?? 1),
						fx.filter,
					)
	const font = s.font ?? defaultFont
	const textColor =
		s.kind === "sticky"
			? css(inkOn(s.fills?.[0]?.color ?? defaultSticky))
			: css(visiblePaints(s.fills)[0]?.color ?? defaultInk, visiblePaints(s.fills)[0]?.opacity ?? 1)
	const type =
		s.kind === "text" || s.kind === "sticky"
			? dyn.type(
					`${font.family}, ${"Inter, ui-sans-serif, system-ui, sans-serif"}`,
					px(font.size),
					String(font.weight),
					String(font.lineHeight),
					px(font.letterSpacing),
					s.kind === "sticky" ? "center" : font.align,
					textColor,
				)
			: null
	const deco =
		s.kind === "text" && (font.italic === true || (font.decoration ?? "none") !== "none")
			? decoOf(font)
			: null
	// a shape's words break where they were measured to, the same here as in an export
	const held = s.kind === "text" ? heldBy(index, shape) : undefined
	const words =
		held !== undefined
			? labelLines(preview.get(held.id) ?? held, s)
			: s.kind === "text" && s.textBox !== undefined
				? textLines(s)
				: undefined
	const body =
		s.kind === "text" || s.kind === "sticky"
			? editing === s.id
				? null
				: words === undefined
					? h.p.attrs(sx(styles.textBody)).children(s.text ?? "")
					: h.p.attrs(sx(styles.textBody, styles.labelBody)).children(words.join("\n"))
			: null
	// a cropped picture is drawn whole, and its box shows the part it was cropped to
	const whole =
		s.kind === "image" && s.crop !== undefined && s.src !== undefined ? wholeOf(s) : null
	return h.div
		.key(s.id)
		.attrs({
			...attrs,
			...(s.kind === "component" || s.kind === "instance" ? { "data-kind": s.kind } : {}),
			...sx(
				styles.shape,
				place,
				turn,
				look,
				type,
				deco,
				(s.clip || whole !== null) && styles.clip,
				s.kind === "sticky" && styles.sticky,
				s.componentSet && styles.componentSet,
				// a picture among the fills covers the box, as an image layer's does
				(s.kind === "image" || visiblePaints(s.fills).some((f) => f.image !== undefined)) &&
					styles.image,
				s.kind === "image" && s.uploading === true && styles.uploading,
				s.kind === "image" && s.src !== undefined && whole === null && dyn.image(pictureUrl(s.src)),
			),
		})
		.children(
			body,
			whole !== null &&
				h.div
					.key("whole")
					.attrs(
						sx(
							styles.whole,
							styles.image,
							dyn.place(px(whole.x - s.x), px(whole.y - s.y), px(whole.w), px(whole.h)),
							dyn.image(pictureUrl(s.src!)),
						),
					),
			kids.map((k) => ShapeView(h, index, k, s.x, s.y, preview, editing, sketch)),
		)
}

const pictureUrl = (src: string) => `url("${src.replaceAll('"', "%22")}")`

const decoOf = (font: {
	readonly italic?: boolean | undefined
	readonly decoration?: "none" | "underline" | "strike" | undefined
}) =>
	dyn.deco(
		font.italic === true ? "italic" : "normal",
		font.decoration === "underline"
			? "underline"
			: font.decoration === "strike"
				? "line-through"
				: "none",
	)

/** The four corners of a shape's box, turned with it, in screen units. */
const polygon = (points: ReadonlyArray<Point>) =>
	points.map((p) => `${round(p.x, 1)},${round(p.y, 1)}`).join(" ")

// a curved arrow for the rotate zones; StyleX types list cursor keywords only, so the url passes as one
const rotateCursor =
	"url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M7 15a6 6 0 1 0 2-8.5L7 8' fill='none' stroke='white' stroke-width='4' stroke-linecap='round'/%3E%3Cpath d='M7 15a6 6 0 1 0 2-8.5L7 8' fill='none' stroke='black' stroke-width='1.6' stroke-linecap='round'/%3E%3Cpath d='M6 4v4h4' fill='none' stroke='black' stroke-width='1.6' stroke-linecap='round'/%3E%3C/svg%3E\") 12 12, crosshair" as "alias"
const handleStyles = stylex.create({
	n: { cursor: "ns-resize" },
	s: { cursor: "ns-resize" },
	e: { cursor: "ew-resize" },
	w: { cursor: "ew-resize" },
	ne: { cursor: "nesw-resize" },
	sw: { cursor: "nesw-resize" },
	nw: { cursor: "nwse-resize" },
	se: { cursor: "nwse-resize" },
	rotate: { cursor: rotateCursor },
	link: { cursor: "crosshair" },
})

/** The selection's box, its eight handles, the round handle above it that turns it, and the rotate zones beyond the corners. */
const SelectionBox = (
	h: H,
	camera: Camera,
	b: Box,
	rotation: number,
	options: { readonly resizable: boolean; readonly rotatable: boolean; readonly link: boolean },
) => {
	const corners = cornersOnScreen(camera, b, rotation)
	const c = toScreen(camera, center(b))
	const at = handlePoints(camera, b, rotation)
	const edgeLine = (name: HandleName, a: Point, z: Point) =>
		h.line.key(`edge-${name}`).attrs({
			x1: String(a.x),
			y1: String(a.y),
			x2: String(z.x),
			y2: String(z.y),
			stroke: "transparent",
			"stroke-width": "8",
			"data-handle": name,
			...sx(styles.handle, handleStyles[name]),
		})
	return h.g.key("selection").children(
		h.polygon.attrs({
			points: polygon(corners),
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.5",
		}),
		options.resizable && [
			edgeLine("n", corners[0], corners[1]),
			edgeLine("e", corners[1], corners[2]),
			edgeLine("s", corners[2], corners[3]),
			edgeLine("w", corners[3], corners[0]),
		],
		options.rotatable &&
			(["nw", "ne", "se", "sw"] as const).map((name) => {
				const p = at[name]
				const dir = { x: p.x - c.x, y: p.y - c.y }
				const len = Math.hypot(dir.x, dir.y) || 1
				return h.circle.key(`rot-${name}`).attrs({
					cx: String(p.x + (dir.x / len) * 10),
					cy: String(p.y + (dir.y / len) * 10),
					r: "10",
					fill: "transparent",
					"data-handle": "rotate",
					...sx(styles.handle, handleStyles.rotate),
				})
			}),
		options.rotatable &&
			(() => {
				const p = turnPoint(camera, b, rotation)
				// the dot is small; what takes the press around it is wide enough for a finger to find
				return h.g
					.key("turn")
					.attrs({
						"data-handle": "rotate",
						"data-turn": "",
						...sx(styles.handle, handleStyles.rotate),
					})
					.children(
						h.circle.attrs({
							cx: String(round(p.x, 1)),
							cy: String(round(p.y, 1)),
							r: "11",
							fill: "transparent",
						}),
						h.circle.attrs({
							cx: String(round(p.x, 1)),
							cy: String(round(p.y, 1)),
							r: "4.5",
							fill: "white",
							stroke: "currentColor",
							"stroke-width": "1.5",
						}),
					)
			})(),
		options.resizable &&
			handles
				.filter((name) => name.length === 2)
				.map((name) => {
					const p = at[name]
					return h.rect.key(`handle-${name}`).attrs({
						x: String(p.x - 4),
						y: String(p.y - 4),
						width: "8",
						height: "8",
						rx: "1.5",
						fill: "white",
						stroke: "currentColor",
						"stroke-width": "1.5",
						"data-handle": name,
						...sx(styles.handle, handleStyles[name]),
					})
				}),
		options.link &&
			(() => {
				const p = at.e
				return h.g
					.key("link")
					.attrs({ "data-handle": "link", ...sx(styles.handle, handleStyles.link) })
					.children(
						h.circle.attrs({
							cx: String(p.x + 14),
							cy: String(p.y),
							r: "8",
							fill: "currentColor",
							stroke: "white",
							"stroke-width": "1.5",
						}),
						h.path.attrs({
							d: `M${p.x + 10} ${p.y} h8 M${p.x + 14} ${p.y - 4} v8`,
							stroke: "white",
							"stroke-width": "1.5",
							"stroke-linecap": "round",
						}),
					)
			})(),
	)
}

// geometry is whole pixels; the pill says so even for a layer imported with fractions
const formatAngle = (n: number) =>
	new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(n)

/**
 * The pen's path while it's drawn, in screen units: the curve so far, a line on to the pointer, each
 * node as a square, and the handles of the node being pulled.
 */
const PenPreview = (
	h: H,
	camera: Camera,
	nodes: ReadonlyArray<PathNode>,
	pointer: Point | null,
	dragging: boolean,
) => {
	const screen = nodes.map((n) => {
		const at = toScreen(camera, n)
		const scale = (v: { readonly x: number; readonly y: number } | undefined) =>
			v === undefined ? undefined : { x: v.x * camera.zoom, y: v.y * camera.zoom }
		return {
			x: at.x,
			y: at.y,
			...(n.in && { in: scale(n.in)! }),
			...(n.out && { out: scale(n.out)! }),
		}
	})
	const last = screen[screen.length - 1]
	const to = pointer === null ? null : toScreen(camera, pointer)
	const square = (key: string, x: number, y: number, size: number) =>
		h.rect.key(key).attrs({
			x: String(x - size / 2),
			y: String(y - size / 2),
			width: String(size),
			height: String(size),
			fill: "white",
			stroke: "currentColor",
			"stroke-width": "1.5",
		})
	return h.g
		.key("pen")
		.attrs(sx(overlayTone.selection))
		.children(
			h.path.key("curve").attrs({
				d: pathData({ nodes: screen, closed: false }),
				fill: "none",
				stroke: "currentColor",
				"stroke-width": "1.5",
			}),
			!dragging &&
				last !== undefined &&
				to !== null &&
				h.line.key("next").attrs({
					x1: String(last.x),
					y1: String(last.y),
					x2: String(to.x),
					y2: String(to.y),
					stroke: "currentColor",
					"stroke-width": "1",
					"stroke-dasharray": "4 3",
				}),
			...(dragging && last?.out !== undefined
				? [
						h.line.key("h-in").attrs({
							x1: String(last.x - last.out.x),
							y1: String(last.y - last.out.y),
							x2: String(last.x + last.out.x),
							y2: String(last.y + last.out.y),
							stroke: "currentColor",
							"stroke-width": "1",
						}),
						h.circle.key("h-a").attrs({
							cx: String(last.x - last.out.x),
							cy: String(last.y - last.out.y),
							r: "3",
							fill: "currentColor",
						}),
						h.circle.key("h-b").attrs({
							cx: String(last.x + last.out.x),
							cy: String(last.y + last.out.y),
							r: "3",
							fill: "currentColor",
						}),
					]
				: []),
			...screen.map((n, i) => square(`n${i}`, n.x, n.y, i === 0 && screen.length >= 2 ? 9 : 7)),
		)
}

/** A path open for editing: its curve, each node's handles, and the nodes, the last pressed filled. */
/** About the width of Keep and Discard side by side */
const REVIEW_MIN_PX = 120

const PathNodes = (
	h: H,
	camera: Camera,
	origin: Point,
	nodes: ReadonlyArray<PathNode>,
	closed: boolean,
	active: number | null,
) => {
	const screen = nodes.map((n) => {
		const at = toScreen(camera, { x: origin.x + n.x, y: origin.y + n.y })
		const scale = (v: { readonly x: number; readonly y: number } | undefined) =>
			v === undefined ? undefined : { x: v.x * camera.zoom, y: v.y * camera.zoom }
		return {
			x: at.x,
			y: at.y,
			...(n.in && { in: scale(n.in)! }),
			...(n.out && { out: scale(n.out)! }),
		}
	})
	const arm = (
		key: string,
		n: { readonly x: number; readonly y: number },
		v: { readonly x: number; readonly y: number } | undefined,
	) =>
		v === undefined
			? []
			: [
					h.line.key(`${key}-l`).attrs({
						x1: String(n.x),
						y1: String(n.y),
						x2: String(n.x + v.x),
						y2: String(n.y + v.y),
						stroke: "currentColor",
						"stroke-width": "1",
					}),
					h.circle.key(`${key}-c`).attrs({
						cx: String(n.x + v.x),
						cy: String(n.y + v.y),
						r: "3.5",
						fill: "white",
						stroke: "currentColor",
						"stroke-width": "1.5",
					}),
				]
	return h.g
		.key("path-nodes")
		.attrs(sx(overlayTone.selection))
		.children(
			h.path.key("curve").attrs({
				d: pathData({ nodes: screen, closed }),
				fill: "none",
				stroke: "currentColor",
				"stroke-width": "1.5",
			}),
			...screen.flatMap((n, i) => [...arm(`in${i}`, n, n.in), ...arm(`out${i}`, n, n.out)]),
			...screen.map((n, i) =>
				h.rect.key(`n${i}`).attrs({
					x: String(n.x - 4),
					y: String(n.y - 4),
					width: "8",
					height: "8",
					fill: i === active ? "currentColor" : "white",
					stroke: "currentColor",
					"stroke-width": "1.5",
				}),
			),
		)
}

const GuideLines = (
	h: H,
	camera: Camera,
	guides: ReadonlyArray<Guide>,
	gaps: ReadonlyArray<Gap>,
) => [
	...guides.map((g, i) => {
		const a = toScreen(camera, g.axis === "x" ? { x: g.at, y: g.from } : { x: g.from, y: g.at })
		const z = toScreen(camera, g.axis === "x" ? { x: g.at, y: g.to } : { x: g.to, y: g.at })
		return h.line.key(`guide-${i}`).attrs({
			x1: String(a.x),
			y1: String(a.y),
			x2: String(z.x),
			y2: String(z.y),
			stroke: "currentColor",
			"stroke-width": "1",
			"data-tone": "guide",
		})
	}),
	...gaps.map((g, i) => {
		const a = toScreen(camera, g.axis === "x" ? { x: g.from, y: g.at } : { x: g.at, y: g.from })
		const z = toScreen(camera, g.axis === "x" ? { x: g.to, y: g.at } : { x: g.at, y: g.to })
		const tick = (p: Point) => (g.axis === "x" ? `M${p.x} ${p.y - 4} v8` : `M${p.x - 4} ${p.y} h8`)
		return h.path.key(`gap-${i}`).attrs({
			d: `M${a.x} ${a.y} L${z.x} ${z.y} ${tick(a)} ${tick(z)}`,
			stroke: "currentColor",
			"stroke-width": "1",
			fill: "none",
		})
	}),
]

const MeasureLines = (h: H, camera: Camera, measures: ReadonlyArray<Measure>) =>
	measures.map((m, i) => {
		const a = toScreen(camera, m.axis === "x" ? { x: m.from, y: m.at } : { x: m.at, y: m.from })
		const z = toScreen(camera, m.axis === "x" ? { x: m.to, y: m.at } : { x: m.at, y: m.to })
		return h.line.key(`measure-${i}`).attrs({
			x1: String(a.x),
			y1: String(a.y),
			x2: String(z.x),
			y2: String(z.y),
			stroke: "currentColor",
			"stroke-width": "1",
		})
	})

/** Rulers along the top and left, marked in world units, with the dragged guide's place on its ruler. */
const Rulers = (
	h: H,
	camera: Camera,
	size: { readonly w: number; readonly h: number },
	guiding: { readonly axis: "x" | "y"; readonly at: number; readonly off: boolean } | null,
) => {
	const { major, minor } = rulerStep(camera.zoom)
	// `marked`: the world axis a ruler counts along. The top one counts x and makes horizontal guides.
	const ruler = (marked: "x" | "y") => {
		const top = marked === "x"
		const from = camera[marked] + RULER / camera.zoom,
			to = camera[marked] + (top ? size.w : size.h) / camera.zoom
		const on = (v: number) => round((v - camera[marked]) * camera.zoom, 1)
		const ticks = rulerMarks(from, to, minor)
			.map((v) => {
				const long = Math.abs(v / major - Math.round(v / major)) < 1e-6
				const p = on(v)
				return top ? `M${p} ${long ? 10 : 15}V20` : `M${long ? 10 : 15} ${p}H20`
			})
			.join("")
		// a left label reads upwards from its mark: one too near the corner would run under it
		const labels = rulerMarks(from, to, major)
			.filter((v) => top || on(v) - 3 - markLabel(v).length * 6 > RULER)
			.map((v) => {
				const p = on(v)
				return top
					? h.svgText
							.key(`m-${v}`)
							.attrs({ x: String(p + 3), y: "9" })
							.children(markLabel(v))
					: h.svgText
							.key(`m-${v}`)
							.attrs({ x: "0", y: "0", transform: `translate(9 ${p - 3}) rotate(-90)` })
							.children(markLabel(v))
			})
		const mark = guiding !== null && guiding.axis === marked && !guiding.off ? on(guiding.at) : null
		return h.div
			.key(`ruler-${marked}`)
			.attrs(sx(styles.ruler, top ? styles.rulerTop : styles.rulerLeft))
			.children(
				h.svg.attrs({ "aria-hidden": "true", ...sx(styles.rulerSvg) }).children(
					h.path.attrs({
						d: ticks,
						stroke: "currentColor",
						"stroke-width": "1",
						fill: "none",
						opacity: "0.5",
					}),
					labels,
					mark !== null &&
						h.path.attrs({
							d: top ? `M${mark} 0V20` : `M0 ${mark}H20`,
							stroke: "currentColor",
							"stroke-width": "1",
							...sx(overlayTone.guide),
						}),
				),
			)
	}
	return h.div
		.key("rulers")
		.children(
			ruler("x"),
			ruler("y"),
			h.div.key("ruler-corner").attrs(sx(styles.ruler, styles.rulerCorner)),
		)
}

/** What happened to a marked layer: new, changed or gone. */
const markTone = stylex.create({
	added: { color: color.success },
	changed: { color: color.caution },
	removed: { color: color.danger },
	found: { color: color.caution },
	here: { color: color.caution },
})

const overlayTone = stylex.create({
	agent: { color: canvasColor.agent },
	selection: { color: canvasColor.selection },
	guide: { color: canvasColor.guide },
	measure: { color: canvasColor.measure },
	component: { color: canvasColor.component },
})

/** Preview shapes while a gesture moves, resizes or rotates them, so the scene follows the pointer. */
const CanvasViewportAgent = Agent.contract({
	component: "CanvasViewport",
	message: CanvasViewportMessage,
	id: (props: CanvasViewportProps) => props.agentId ?? `canvas-viewport:${props.label}`,
	label: (_m: CanvasViewportModel, props: CanvasViewportProps) => props.label,
	snapshot: {
		schema: Schema.Struct({
			shapes: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					kind: Schema.String,
					name: Schema.String,
					parent: Schema.NullOr(Schema.String),
					box: Schema.String,
					text: Schema.optional(Schema.String),
				}),
			),
			more: Schema.Number,
			selection: Schema.Array(Schema.String),
			tool: Schema.String,
			mode: Schema.String,
			zoom: Schema.String,
		}),
		from: (m: CanvasViewportModel, p: CanvasViewportProps) => ({
			shapes: p.shapes.slice(0, 80).map((s) => ({
				id: s.id,
				kind: s.kind,
				name: s.name,
				parent: s.parent ?? null,
				box: `${round(s.x)},${round(s.y)} ${round(s.w)}×${round(s.h)}`,
				...(s.text !== undefined && { text: s.text.slice(0, 80) }),
			})),
			more: Math.max(0, p.shapes.length - 80),
			selection: p.selection,
			tool: p.tool,
			mode: p.mode ?? "design",
			zoom: zoomLabel(m.camera.zoom),
		}),
	},
	choices: (_m, p: CanvasViewportProps) =>
		p.shapes.slice(0, 200).map((s) => ({ value: s.id, label: s.name })),
	actions: {
		PickedShapes: { description: "Select shapes by id (an empty list clears the selection)" },
		PickedCommand: {
			description:
				"Run a command on the selection: delete, duplicate, group, ungroup, frame, forward, backward, front, back, hide, lock, flip-x, flip-y",
			enabled: (_m, p) => canEdit(p) && p.selection.length > 0,
			consequential: (_m, _p, message: { readonly command: string }) =>
				message.command === "delete",
		},
		AddedShape: {
			description:
				"Add a shape: kind is frame, rect, ellipse, text, sticky; x, y, w, h in canvas units; text for text and sticky notes; parent is a frame id",
			enabled: (_m, p) => canEdit(p),
		},
		NudgedSelection: {
			description: "Move the selection by dx, dy canvas units",
			enabled: (_m, p) => canEdit(p) && p.selection.length > 0,
		},
		PickedZoom: {
			description: "Zoom: in, out, fit (everything), selection, or a factor such as 1 for 100%",
		},
	},
})

/**
 * The infinite canvas. Put it in a container with a height; it fills it.
 *
 *   CanvasViewport(h, { props: { label: "Flows", shapes, selection, tool },
 *     onEmit: { RequestedSelect: ..., RequestedChange: ..., RequestedTool: ..., RequestedCommand: ... } })
 */
export const CanvasViewport = /* @__PURE__ */ Html.component(CanvasViewportLogic).make({
	// agents reach the canvas through the browser
	subscriptions: ($) => [CanvasViewportAgent($)],
	// the core decides; these run after it and put the caret in the text being edited
	update: {
		PressedPointer: ($) =>
			$.model.editing === null ? $.model : $.run(HtmlCommand.focus(DraftRef, silent)),
		ReleasedPointer: ($) =>
			$.model.editing === null ? $.model : $.run(HtmlCommand.focus(DraftRef, silent)),
		// a key reached the canvas while words are open: the field had not taken the caret yet. The
		// letter is in the words already (the core added it); the caret goes to the end of what the
		// field holds when it takes it, which on a slow page may be more than now: the position is
		// clamped to the field's length, so asking for the furthest end is always the end
		PressedKey: ($) =>
			$.model.editing === null
				? $.model
				: $.run(
						HtmlCommand.focus(DraftRef, silent),
						HtmlCommand.select(DraftRef, silent, { start: Number.MAX_SAFE_INTEGER }),
					),
		PickedTextFormat: ($) =>
			$.model.editing === null ? $.model : $.run(HtmlCommand.focus(DraftRef, silent)),
	},
	view: (h, model) => {
		const props = h.props
		const { camera, gesture } = model
		// the steps a flowchart is growing are on the board to look at before they are made
		const shapes =
			gesture._tag === "Growing"
				? [
						...props.shapes,
						...grownSteps(props, indexScene(props.shapes), gesture, (n) => `grown-${n}`),
					]
				: props.shapes
		const index = indexScene(shapes)
		const mode = props.mode ?? "design"
		const edit = canEdit(props)
		const moving = previewOf(props, index, gesture, model.dropped)
		// a note being typed into grows with its lines as they wrap
		const typing = model.editing === null ? undefined : index.byId.get(model.editing)
		// and so does a shape whose words are being typed
		const holder = typing === undefined ? undefined : heldBy(index, typing)
		const preview: ReadonlyMap<string, Shape> =
			typing?.kind === "sticky" && props.sketch !== undefined
				? new Map([
						...moving,
						[typing.id, { ...typing, h: Math.max(typing.h, stickyHeight(typing, model.draft)) }],
					])
				: typing !== undefined && holder !== undefined
					? new Map([
							...moving,
							...fitLabel(moving.get(holder.id) ?? holder, { ...typing, text: model.draft }).map(
								(each) => [each.id, each] as const,
							),
						])
					: // and a text of its own, as it is fitted to its words
						typing?.kind === "text" && typing.textBox !== undefined
						? new Map([...moving, [typing.id, fitText({ ...typing, text: model.draft })]])
						: moving
		const live: SceneIndex =
			preview.size === 0 ? index : indexScene(shapes.map((s) => preview.get(s.id) ?? s))
		const top = index.children.get(null) ?? []
		const view = visibleBounds(camera, model.size)
		const spacing = gridSpacing(camera.zoom, props.snapGrid, props.snapGrid)
		const dots = props.background !== "plain" && camera.zoom >= 0.05
		const pixelGrid = camera.zoom >= 8
		const bgImage = [
			dots ? `radial-gradient(circle, ${canvasColor.dot} 1px, transparent 1.2px)` : "",
			pixelGrid
				? `linear-gradient(to right, ${canvasColor.pixel} 1px, transparent 1px), linear-gradient(to bottom, ${canvasColor.pixel} 1px, transparent 1px)`
				: "",
		]
			.filter((x) => x !== "")
			.join(", ")
		const ox = -camera.x * camera.zoom,
			oy = -camera.y * camera.zoom
		const bgSize = [
			dots ? `${spacing}px ${spacing}px` : "",
			pixelGrid ? `${camera.zoom}px ${camera.zoom}px, ${camera.zoom}px ${camera.zoom}px` : "",
		]
			.filter((x) => x !== "")
			.join(", ")
		const bgPos = [
			dots ? `${ox}px ${oy}px` : "",
			pixelGrid ? `${ox}px ${oy}px, ${ox}px ${oy}px` : "",
		]
			.filter((x) => x !== "")
			.join(", ")

		// what the overlay outlines
		const selection = topmost(index, props.selection).filter((id) => index.byId.has(id))
		const selectionShape = selection.length === 1 ? live.byId.get(selection[0]!) : undefined
		const turned =
			selectionShape !== undefined &&
			(selectionShape.rotation ?? 0) !== 0 &&
			!isConnector(selectionShape)
		// several layers turning together keep the box they started in, turned with them
		const cropping = gesture._tag === "Cropping" ? live.byId.get(gesture.id) : undefined
		const turning = gesture._tag === "Rotating" && gesture.ids.length > 1 ? gesture : null
		const selBox =
			turning !== null
				? turning.bounds
				: turned
					? box(selectionShape.x, selectionShape.y, selectionShape.w, selectionShape.h)
					: selectionBounds(live, selection)
		const selRotation =
			turning !== null ? turning.angle - turning.from : turned ? (selectionShape.rotation ?? 0) : 0
		const hover =
			model.hover !== null && !props.selection.includes(model.hover) && gesture._tag === "Idle"
				? live.byId.get(model.hover)
				: undefined
		const marqueeArea =
			gesture._tag === "Marquee" ? boxFromPoints(gesture.start, gesture.current) : null
		const marqueeHits =
			marqueeArea === null
				? []
				: shapesIn(
						index,
						marqueeArea,
						gesture._tag === "Marquee" ? gesture.scope : null,
						props.marquee,
					)
		const measuring =
			(model.alt || mode === "inspect") &&
			selBox !== null &&
			gesture._tag === "Idle" &&
			model.hover !== null &&
			!props.selection.includes(model.hover)
		const measureTarget = measuring
			? live.byId.get(model.hover)
			: selBox !== null &&
				  gesture._tag === "Idle" &&
				  props.measureTo !== undefined &&
				  props.measureTo !== null &&
				  !props.selection.includes(props.measureTo)
				? live.byId.get(props.measureTo)
				: undefined
		const measures =
			measureTarget === undefined || selBox === null
				? []
				: measureBetween(selBox, boundsOf(live, measureTarget))
		const parentMeasure =
			(model.alt || mode === "inspect") &&
			selBox !== null &&
			gesture._tag === "Idle" &&
			measureTarget === undefined &&
			selection.length === 1
				? (() => {
						const parent = index.byId.get(index.byId.get(selection[0]!)?.parent ?? "")
						return parent === undefined
							? []
							: measureBetween(selBox, box(parent.x, parent.y, parent.w, parent.h))
					})()
				: []
		const resizing = gesture._tag === "Resizing" ? gesture : null
		// while a drag moves or resizes, the distances to what's nearest
		const hints =
			gesture._tag === "Moving" && gesture.started ? gesture.hints : (resizing?.hints ?? [])
		const allMeasures = [...measures, ...parentMeasure, ...hints]
		const showHandles =
			mode === "design" &&
			edit &&
			gesture._tag !== "Moving" &&
			gesture._tag !== "PathEditing" &&
			selection.every((id) => !isLocked(index, index.byId.get(id)!))
		/** The shapes a line's ends are on, or would be, lit up, with the middles of their sides an end goes to. */
		const HeldShapes = (...holds: ReadonlyArray<Hold | null>) =>
			holds.flatMap((hold) => {
				const s = hold === null ? undefined : live.byId.get(hold.shape)
				return s === undefined
					? []
					: [
							h.polygon.key(`bind-${s.id}`).attrs({
								points: polygon(cornersOnScreen(camera, box(s.x, s.y, s.w, s.h), s.rotation ?? 0)),
								fill: "none",
								stroke: "currentColor",
								"stroke-width": "2",
							}),
							...SideDots(s),
						]
			})
		const SideDots = (s: Shape) =>
			props.sketch === undefined
				? []
				: sideMiddles(s).map((p, i) => {
						const at = toScreen(camera, p)
						return h.circle.key(`dot-${s.id}-${i}`).attrs({
							cx: String(round(at.x, 1)),
							cy: String(round(at.y, 1)),
							r: "3",
							fill: "white",
							stroke: "currentColor",
							"stroke-width": "1.5",
						})
					})
		// the hold an end on the move would have on a shape
		const landing =
			gesture._tag === "Ending"
				? gesture.onto
				: gesture._tag === "LineEditing" && gesture.drag?.moved === true
					? gesture.drag.onto
					: null
		const singleConnector = selectionShape !== undefined && isConnector(selectionShape)
		const guides = gesture._tag === "Moving" ? gesture.guides : (resizing?.guides ?? [])
		const gaps = gesture._tag === "Moving" ? gesture.gaps : (resizing?.gaps ?? [])
		const guiding = gesture._tag === "Guiding" ? gesture : null
		// an auto-layout frame on its own shows its gaps and paddings to drag
		const spacingFrame = (() => {
			if (
				mode !== "design" ||
				!edit ||
				selection.length !== 1 ||
				(gesture._tag !== "Idle" && gesture._tag !== "Spacing")
			) {
				return undefined
			}
			const f = live.byId.get(selection[0]!)
			return f?.layout !== undefined && !isLocked(index, f) ? f : undefined
		})()
		const gridFrames =
			mode === "design" && props.layoutGrids !== false
				? [...live.byId.values()].filter(
						(s) =>
							s.grids !== undefined &&
							s.grids.length > 0 &&
							!isHidden(live, s) &&
							intersects(boundsOf(live, s), view),
					)
				: []
		const shownGuides =
			guiding === null ? (props.guides ?? []) : dropGuide(props.guides ?? [], guiding, guiding.off)
		const selScreen =
			selBox === null
				? null
				: boxToScreen(
						camera,
						turned
							? (() => {
									const c = cornersOnScreen(camera, selBox, selRotation).map((p) =>
										toWorld(camera, p),
									)
									return union(c.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))!
								})()
							: selBox,
					)
		// the selection's size, under it; distances' labels keep clear of it
		const sizePill =
			selScreen === null || gesture._tag === "Marquee" || singleConnector
				? null
				: (() => {
						const label =
							gesture._tag === "Rotating"
								? `${formatAngle(gesture.angle)}°`
								: `${formatSize(selBox!.w)} × ${formatSize(selBox!.h)}`
						const size = labelSize(label)
						return {
							label,
							box: {
								x: selScreen.x + selScreen.w / 2 - size.w / 2,
								y: selScreen.y + selScreen.h + 8,
								w: size.w,
								h: size.h,
							},
						}
					})()

		const framesInView = top.filter(
			(s) =>
				(s.kind === "frame" || s.kind === "component") &&
				s.hidden !== true &&
				intersects(boundsOf(live, s), view),
		)
		const roomy = namedFrames(
			framesInView.map((f) => ({ id: f.id, ...boundsOf(live, f) })),
			camera.zoom,
			12,
			props.selection,
		)
		const frameLabels = framesInView.filter((f) => roomy.has(f.id))
		// a locked shape just pressed, while it is still there and locked
		const pressed =
			model.unlocking === undefined || model.unlocking === null || !edit
				? undefined
				: index.byId.get(model.unlocking)
		const unlocking = pressed?.locked === true ? pressed : undefined
		// a whiteboard with something on it, and none of it in view
		const seen = top.filter((s) => s.hidden !== true)
		const away =
			props.sketch !== undefined &&
			model.size.w > 0 &&
			seen.length > 0 &&
			!seen.some((s) => intersects(boundsOf(live, s), view))
		const hint = props.hints === true && edit ? hintOf(props, model) : null
		const peers = props.peers ?? []
		const generating = new Set(props.generating ?? [])
		// what an agent proposed, waiting for Keep or Discard
		const proposals = canEdit(props)
			? (props.proposals ?? []).flatMap((id) => {
					const s = live.byId.get(id)
					return s === undefined ? [] : [s]
				})
			: []
		const pins = props.pins ?? []
		// a shape with a link wears its mark at its top right; a press of the mark, and only that, opens it
		const linked = props.shapes.flatMap((s) => {
			const address = s.link === undefined ? null : linkAddress(s.link)
			return address === null || isHidden(live, s) || !intersects(boundsOf(live, s), view)
				? []
				: [{ shape: s, address }]
		})
		const wires = mode === "prototype" ? (props.wires ?? []) : []
		const editingShape = model.editing === null ? undefined : index.byId.get(model.editing)
		const drop = gesture._tag === "Moving" && gesture.started ? gesture.drop : null
		const dropShape = drop === null ? undefined : index.byId.get(drop)

		// the minimap shows only once part of the board is out of view: with everything on screen it is chrome with nothing to say
		const content = props.minimap === true ? union(top.map((s) => boundsOf(index, s))) : null
		const allBounds =
			content !== null &&
			(content.x < view.x ||
				content.y < view.y ||
				content.x + content.w > view.x + view.w ||
				content.y + content.h > view.y + view.h)
				? content
				: null
		const mini = allBounds === null ? null : minimapFrame(allBounds)
		const miniScale = mini === null ? 1 : Math.min(176 / mini.w, 120 / mini.h)

		const announce =
			props.selection.length === 0
				? "Nothing selected"
				: props.selection.length === 1
					? `${index.byId.get(props.selection[0]!)?.name ?? ""} selected`
					: `${props.selection.length} layers selected`

		return h.div.attrs(sx(styles.host)).children(
			h.div
				.attrs({
					tabindex: "0",
					role: "application",
					"aria-roledescription": t(h, "viewport.canvas"),
					"aria-label": props.label,
					"data-canvas": "",
					"data-tool": props.tool,
					"data-selected": String(props.selection.length),
					// pictures dropped and pasted become local previews the app stores
					...(props.uploads === true && { "data-uploads": "" }),
					...(props.sketch !== undefined && { "data-files": "" }),
					...sx(
						styles.root,
						props.sketch === true && styles.sheet,
						props.sheet !== undefined && dyn.sheet(boardCss(props.sheet)),
						model.size.w === 0 && styles.unmeasured,
						cursorFor(props, model),
						dyn.dots(
							bgImage === "" ? "none" : bgImage,
							bgSize === "" ? "auto" : bgSize,
							bgPos === "" ? "0 0" : bgPos,
						),
					),
				})
				.onMount(Track())
				.children(
					h.div
						.key("plane")
						.attrs(
							sx(
								styles.plane,
								props.follow !== undefined &&
									props.follow !== null &&
									props.follow.w === undefined &&
									styles.following,
								dyn.plane(
									`translate(${round(ox, 2)}px, ${round(oy, 2)}px) scale(${camera.zoom})`,
									String(camera.zoom),
								),
							),
						)
						.children(
							top
								.filter(
									(s) =>
										intersects(boundsOf(live, s), {
											x: view.x - 200 / camera.zoom,
											y: view.y - 200 / camera.zoom,
											w: view.w + 400 / camera.zoom,
											h: view.h + 400 / camera.zoom,
										}) || preview.has(s.id),
								)
								.map((s) => ShapeView(h, index, s, 0, 0, preview, model.editing, props.sketch)),
							cropping !== undefined &&
								cropping.src !== undefined &&
								(() => {
									const all = wholeOf(cropping)
									return h.div.key("around").attrs({
										"data-crop-around": "",
										...sx(
											styles.around,
											styles.image,
											dyn.place(px(all.x), px(all.y), px(all.w), px(all.h)),
											dyn.image(pictureUrl(cropping.src)),
											dyn.origin(
												`${round(cropping.x + cropping.w / 2 - all.x)}px ${round(cropping.y + cropping.h / 2 - all.y)}px`,
											),
											dyn.turn(`${cropping.rotation ?? 0}deg`),
										),
									})
								})(),
							// a new stroke draws as the pointer moves
							gesture._tag === "Drawing" &&
								h.svg
									.key("ink")
									.attrs({
										...sx(styles.svg, dyn.place("0px", "0px", "1px", "1px")),
										width: "1",
										height: "1",
										...(props.drawStyle?.opacity !== undefined && {
											opacity: String(props.drawStyle.opacity),
										}),
									})
									.children(
										props.sketch !== undefined && props.tool === "pen"
											? h.path.attrs({
													d: inkOutline(
														gesture.points,
														inkSize(props.drawStyle?.strokeWidth ?? 2),
														gesture.pressures,
													),
													fill: boardCss(props.drawStyle?.stroke ?? defaultInk),
													stroke: "none",
												})
											: h.path.attrs({
													d: inkPath(gesture.points),
													fill: "none",
													"stroke-linecap": "round",
													"stroke-linejoin": "round",
													stroke: (props.sketch === undefined ? toCss : boardCss)(
														props.tool === "highlighter"
															? "#FFD43B"
															: (props.drawStyle?.stroke ?? defaultInk),
														props.tool === "highlighter" ? 0.5 : 1,
													),
													"stroke-width": String(
														(props.drawStyle?.strokeWidth ?? 2) *
															(props.tool === "highlighter" ? 6 : 1),
													),
												}),
									),
						),
					// the overlay, in screen units so its lines and handles keep their size at any zoom
					h.svg
						.key("overlay")
						.attrs({ "aria-hidden": "true", ...sx(styles.overlay) })
						.children(
							gridFrames.length > 0 &&
								h.g.key("layout-grids").children(
									gridFrames.map((f) => {
										const paths = gridPaths(camera, f, f.grids ?? [])
										return h.g
											.key(f.id)
											.attrs({ "data-grid": f.id })
											.children(
												paths.bands !== "" &&
													h.path.attrs({
														d: paths.bands,
														fill: GRID_COLOR,
														"fill-opacity": String(GRID_FILL_OPACITY),
													}),
												paths.lines !== "" &&
													h.path.attrs({
														d: paths.lines,
														fill: "none",
														stroke: GRID_COLOR,
														"stroke-opacity": String(GRID_LINE_OPACITY),
														"stroke-width": "1",
													}),
											)
									}),
								),
							wires.length > 0 &&
								h.g
									.key("wires")
									.attrs(sx(overlayTone.selection))
									.children(
										wires.map((w) => {
											const wire = wireOnScreen(live, camera, w)
											if (wire === null) {
												return null
											}
											// the selected layer's link stands out; the rest step back while one is picked
											const picked = props.selection.includes(w.from)
											const width = picked ? "2.5" : "1.5"
											return h.g
												.key(w.id)
												.attrs({
													"data-wire": w.id,
													opacity: props.selection.length > 0 && !picked ? "0.4" : "1",
												})
												.children(
													h.circle.attrs({
														cx: String(wire.start.x),
														cy: String(wire.start.y),
														r: "4",
														fill: "currentColor",
													}),
													h.path.attrs({
														d: wire.d,
														fill: "none",
														stroke: "currentColor",
														"stroke-width": width,
													}),
													h.path.attrs({
														d: wire.head,
														fill: "none",
														stroke: "currentColor",
														"stroke-width": width,
														"stroke-linecap": "round",
													}),
												)
										}),
									),
							spacingFrame !== undefined &&
								h.g
									.key("spacing")
									.attrs(sx(overlayTone.guide))
									.children(
										spacingZones(live, spacingFrame).map((z, i) => {
											const b = boxToScreen(camera, z.box)
											// the sides the drag sets, and the one whose value it snapped to
											const active =
												gesture._tag === "Spacing" &&
												spacingTargets(gesture.handle, gesture.sides).includes(z.handle)
											const matched =
												gesture._tag === "Spacing" &&
												!active &&
												gesture.hit !== null &&
												spacingValue(spacingFrame, z.handle) === gesture.hit
											// a zone too thin to aim at still gets a bar to grab
											const bar = spacingBar(spacingFrame, z.handle)
											const cx = b.x + b.w / 2,
												cy = b.y + b.h / 2
											return h.g.key(`${z.handle}-${i}`).children(
												(active || b.w * b.h > 0) &&
													h.rect.attrs({
														x: String(round(b.x, 1)),
														y: String(round(b.y, 1)),
														width: String(round(Math.max(0, b.w), 1)),
														height: String(round(Math.max(0, b.h), 1)),
														fill: "currentColor",
														opacity: active || matched ? "0.2" : "0.08",
													}),
												h.rect.attrs({
													x: String(round(bar === "v" ? cx - 3 : cx - 9, 1)),
													y: String(round(bar === "v" ? cy - 9 : cy - 3, 1)),
													width: bar === "v" ? "6" : "18",
													height: bar === "v" ? "18" : "6",
													rx: "3",
													fill: active || matched ? "currentColor" : "white",
													stroke: "currentColor",
													"stroke-width": "1.5",
													"data-handle": z.handle,
													...sx(styles.handle, bar === "v" ? handleStyles.e : handleStyles.n),
												}),
												h.rect.attrs({
													x: String(round(bar === "v" ? cx - 6 : cx - 12, 1)),
													y: String(round(bar === "v" ? cy - 12 : cy - 6, 1)),
													width: bar === "v" ? "12" : "24",
													height: bar === "v" ? "24" : "12",
													fill: "transparent",
													"data-handle": z.handle,
													...sx(styles.handle, bar === "v" ? handleStyles.e : handleStyles.n),
												}),
											)
										}),
									),
							gesture._tag === "Linking" &&
								h.g
									.key("linking")
									.attrs(sx(overlayTone.selection))
									.children(
										(() => {
											const from = live.byId.get(gesture.from)
											if (from === undefined) {
												return null
											}
											const a = toScreen(camera, { x: from.x + from.w, y: from.y + from.h / 2 })
											const target = gesture.to === null ? undefined : live.byId.get(gesture.to)
											const b =
												target === undefined
													? toScreen(camera, gesture.current)
													: toScreen(camera, {
															x: target.x,
															y: target.y + Math.min(target.h / 2, 80),
														})
											return [
												target !== undefined &&
													h.polygon.attrs({
														points: polygon(
															cornersOnScreen(
																camera,
																box(target.x, target.y, target.w, target.h),
																0,
															),
														),
														fill: "none",
														stroke: "currentColor",
														"stroke-width": "2",
													}),
												h.path.attrs({
													d: connectorPath(a, b, "curved").d,
													fill: "none",
													stroke: "currentColor",
													"stroke-width": "1.5",
													"stroke-dasharray": target === undefined ? "4 3" : "none",
												}),
											]
										})(),
									),
							peers.map((peer) =>
								h.g.key(`peer-sel-${peer.id}`).children(
									(peer.selection ?? []).map((id) => {
										const s = live.byId.get(id)
										if (s === undefined) {
											return null
										}
										return h.polygon.key(id).attrs({
											points: polygon(
												cornersOnScreen(camera, box(s.x, s.y, s.w, s.h), s.rotation ?? 0),
											),
											fill: "none",
											stroke: peer.color,
											"stroke-width": "1.5",
										})
									}),
								),
							),
							proposals.length > 0 &&
								h.g
									.key("proposals")
									.attrs(sx(overlayTone.agent))
									.children(
										proposals.map((s) =>
											h.polygon.key(s.id).attrs({
												points: polygon(cornersOnScreen(camera, box(s.x, s.y, s.w, s.h), 0)),
												fill: "none",
												stroke: "currentColor",
												"stroke-width": "1.5",
												"stroke-dasharray": "6 4",
											}),
										),
									),
							(props.marks ?? []).length > 0 &&
								h.g.key("marks").children(
									(props.marks ?? []).map((mark) => {
										const s = live.byId.get(mark.id)
										return s === undefined
											? null
											: h.polygon.key(mark.id).attrs({
													"data-mark": mark.tone,
													points: polygon(
														cornersOnScreen(
															camera,
															isConnector(s) ? boundsOf(live, s) : box(s.x, s.y, s.w, s.h),
															isConnector(s) ? 0 : (s.rotation ?? 0),
														),
													),
													fill: mark.tone === "here" ? "currentColor" : "none",
													"fill-opacity": "0.2",
													stroke: "currentColor",
													"stroke-width": mark.tone === "found" ? "1" : "2",
													...sx(markTone[mark.tone]),
												})
									}),
								),
							generating.size > 0 &&
								h.g
									.key("generating")
									.attrs(sx(overlayTone.agent))
									.children(
										[...generating].map((id) => {
											const s = live.byId.get(id)
											return s === undefined
												? null
												: h.polygon.key(id).attrs({
														points: polygon(cornersOnScreen(camera, box(s.x, s.y, s.w, s.h), 0)),
														fill: "none",
														stroke: "currentColor",
														"stroke-width": "2",
														...sx(styles.generating),
													})
										}),
									),
							dropShape !== undefined &&
								h.polygon.key("drop").attrs({
									points: polygon(
										cornersOnScreen(
											camera,
											box(dropShape.x, dropShape.y, dropShape.w, dropShape.h),
											0,
										),
									),
									fill: "none",
									stroke: "currentColor",
									"stroke-width": "1",
									...sx(overlayTone.selection),
								}),
							h.g
								.key("hover")
								.attrs(sx(overlayTone.selection))
								.children(
									hover !== undefined &&
										h.polygon.attrs({
											points: polygon(
												cornersOnScreen(
													camera,
													isConnector(hover)
														? boundsOf(live, hover)
														: box(hover.x, hover.y, hover.w, hover.h),
													isConnector(hover) ? 0 : (hover.rotation ?? 0),
												),
											),
											fill: "none",
											stroke: "currentColor",
											"stroke-width": "1.5",
										}),
									hover !== undefined &&
										(props.tool === "arrow" || props.tool === "line") &&
										SideDots(hover),
									marqueeHits.map((s) =>
										h.polygon.key(`mq-${s.id}`).attrs({
											points: polygon(
												cornersOnScreen(camera, box(s.x, s.y, s.w, s.h), s.rotation ?? 0),
											),
											fill: "none",
											stroke: "currentColor",
											"stroke-width": "1",
										}),
									),
									selection.length > 1 &&
										selection.map((id) => {
											const s = live.byId.get(id)
											return s === undefined
												? null
												: h.polygon.key(`each-${id}`).attrs({
														points: polygon(cornersOnScreen(camera, boundsOf(live, s), 0)),
														fill: "none",
														stroke: "currentColor",
														"stroke-width": "1",
													})
										}),
								),
							selBox !== null &&
								gesture._tag !== "Marquee" &&
								h.g
									.key("sel")
									.attrs(
										sx(
											selectionShape?.kind === "component" || selectionShape?.kind === "instance"
												? overlayTone.component
												: overlayTone.selection,
										),
									)
									.children(
										singleConnector
											? (() => {
													const [a, b] = connectorEnds(live, selectionShape)
													const able = edit && !isLocked(index, selectionShape)
													const shown = pointsShown(live, selectionShape)
													const open = gesture._tag === "LineEditing" ? gesture : null
													const dragging =
														(open ?? (gesture._tag === "Bending" ? gesture : null))?.drag?.moved ===
														true
													// the middle of a run is pulled to bend it there: not a run too short to tell it from its
													// ends, nor one whose middle has the line's words on it
													const bends =
														!able ||
														props.sketch === undefined ||
														!hasPoints(selectionShape) ||
														dragging
															? []
															: middles(live, selectionShape).flatMap((p, i) => {
																	const from = toScreen(camera, shown[i]!),
																		to = toScreen(camera, shown[(i + 1) % shown.length]!)
																	const s = toScreen(camera, p)
																	return Math.hypot(to.x - from.x, to.y - from.y) < 32 ||
																		(open === null &&
																			(selectionShape.text ?? "") !== "" &&
																			shown.length === 2)
																		? []
																		: [
																				h.g
																					.key(`mid-${i}`)
																					.attrs({
																						"data-handle": `mid-${i}`,
																						...sx(styles.handle, styles.endHandle),
																					})
																					.children(
																						h.circle.attrs({
																							cx: String(s.x),
																							cy: String(s.y),
																							r: "9",
																							fill: "transparent",
																						}),
																						h.circle.attrs({
																							cx: String(s.x),
																							cy: String(s.y),
																							r: "3.5",
																							fill: "currentColor",
																							"fill-opacity": "0.5",
																							stroke: "white",
																							"stroke-width": "1",
																						}),
																					),
																			]
																})
													if (open !== null) {
														return [
															...bends,
															...shown.map((p, i) => {
																const s = toScreen(camera, p)
																return h.circle.key(`point-${i}`).attrs({
																	cx: String(s.x),
																	cy: String(s.y),
																	r: "5",
																	fill: open.picked.includes(i) ? "currentColor" : "white",
																	stroke: "currentColor",
																	"stroke-width": "1.5",
																	"data-handle": `point-${i}`,
																	...sx(styles.handle, styles.endHandle),
																})
															}),
														]
													}
													// each end is a handle when the connector can be changed: dragged, it moves alone
													return [
														...bends,
														...[a, b].map((p, i) => {
															const s = toScreen(camera, p)
															return h.circle.key(`end-${i}`).attrs({
																cx: String(s.x),
																cy: String(s.y),
																r: "4.5",
																fill: "white",
																stroke: "currentColor",
																"stroke-width": "1.5",
																...(able && {
																	"data-handle": i === 0 ? "end-from" : "end-to",
																	...sx(styles.handle, styles.endHandle),
																}),
															})
														}),
													]
												})()
											: SelectionBox(h, camera, selBox, selRotation, {
													resizable: showHandles,
													rotatable:
														showHandles &&
														cropping === undefined &&
														selection.some((id) => {
															const s = live.byId.get(id)
															return s !== undefined && !isConnector(s)
														}),
													link:
														mode === "prototype" &&
														selection.length === 1 &&
														gesture._tag === "Idle",
												}),
									),
							marqueeArea !== null &&
								h.rect.key("marquee").attrs({
									...(() => {
										const b = boxToScreen(camera, marqueeArea)
										return {
											x: String(b.x),
											y: String(b.y),
											width: String(b.w),
											height: String(b.h),
										}
									})(),
									fill: "rgb(11 132 243 / 0.08)",
									stroke: "currentColor",
									"stroke-width": "1",
									...sx(overlayTone.selection),
								}),
							// the shape a dragged end will attach to lights up, as it does for a new arrow
							landing !== null &&
								h.g.key("ending").attrs(sx(overlayTone.selection)).children(HeldShapes(landing)),
							gesture._tag === "Pointing" &&
								(() => {
									const placed = [gesture.start, ...gesture.points].map((p) => toScreen(camera, p))
									const next = toScreen(camera, gesture.current)
									return h.g
										.key("pointing")
										.attrs(sx(overlayTone.selection))
										.children(
											HeldShapes(gesture.from, gesture.to),
											h.path.attrs({
												d: routePath(
													placed[0]!,
													next,
													props.drawStyle?.route === "curved" ? "curved" : "straight",
													placed.slice(1),
												).d,
												fill: "none",
												stroke: "currentColor",
												"stroke-width": "1.5",
												"stroke-linejoin": "round",
											}),
											placed.map((p, i) =>
												h.circle.key(`p-${i}`).attrs({
													cx: String(p.x),
													cy: String(p.y),
													r:
														i === 0 &&
														gesture.current === gesture.start &&
														gesture.points.length > 0
															? "6"
															: "4",
													fill: "white",
													stroke: "currentColor",
													"stroke-width": "1.5",
												}),
											),
										)
								})(),
							gesture._tag === "Creating" &&
								(() => {
									const b = boxToScreen(camera, creatingBox(gesture))
									// a line shows from where its ends will be on their shapes, which light up as it reaches them
									const [a, z] = creatingEnds(live, gesture).map((p) => toScreen(camera, p)) as [
										Point,
										Point,
									]
									return h.g
										.key("creating")
										.attrs(sx(overlayTone.selection))
										.children(
											HeldShapes(gesture.from, gesture.to),
											gesture.kind === "line" || gesture.kind === "arrow"
												? h.line.attrs({
														x1: String(a.x),
														y1: String(a.y),
														x2: String(z.x),
														y2: String(z.y),
														stroke: "currentColor",
														"stroke-width": "1.5",
													})
												: gesture.kind === "diamond"
													? h.polygon.attrs({
															points: polygon([
																{ x: b.x + b.w / 2, y: b.y },
																{ x: b.x + b.w, y: b.y + b.h / 2 },
																{ x: b.x + b.w / 2, y: b.y + b.h },
																{ x: b.x, y: b.y + b.h / 2 },
															]),
															fill: "none",
															stroke: "currentColor",
															"stroke-width": "1.5",
														})
													: gesture.kind === "ellipse"
														? h.ellipse.attrs({
																cx: String(b.x + b.w / 2),
																cy: String(b.y + b.h / 2),
																rx: String(b.w / 2),
																ry: String(b.h / 2),
																fill: "none",
																stroke: "currentColor",
																"stroke-width": "1.5",
															})
														: h.rect.attrs({
																x: String(b.x),
																y: String(b.y),
																width: String(b.w),
																height: String(b.h),
																fill: "none",
																stroke: "currentColor",
																"stroke-width": "1.5",
															}),
										)
								})(),
							h.g
								.key("guides")
								.attrs(sx(overlayTone.guide))
								.children(GuideLines(h, camera, guides, gaps)),
							gesture._tag === "Moving" &&
								gesture.started &&
								gesture.slot !== null &&
								(() => {
									const a = toScreen(camera, gesture.slot.from),
										z = toScreen(camera, gesture.slot.to)
									return h.line.key("slot").attrs({
										x1: String(a.x),
										y1: String(a.y),
										x2: String(z.x),
										y2: String(z.y),
										stroke: "currentColor",
										"stroke-width": "2",
										"stroke-linecap": "round",
										"data-tone": "slot",
										...sx(overlayTone.selection),
									})
								})(),
							h.g
								.key("measures")
								.attrs(sx(overlayTone.measure))
								.children(MeasureLines(h, camera, allMeasures)),
							gesture._tag === "Penning" &&
								PenPreview(h, camera, gesture.nodes, model.pointer, gesture.dragging),
							gesture._tag === "PathEditing" &&
								(() => {
									const s = live.byId.get(gesture.id)
									return s?.path === undefined
										? null
										: PathNodes(
												h,
												camera,
												s,
												gesture.drag?.nodes ?? s.path.nodes,
												s.path.closed,
												gesture.active,
											)
								})(),
							peers.map((peer) => {
								const laser = peer.laser
								return (
									laser !== undefined &&
									h.path.key(`laser-${peer.id}`).attrs({
										d: inkPath(
											laser.points.map(([x, y]) => {
												const s = toScreen(camera, { x, y })
												return [s.x, s.y] as const
											}),
										),
										fill: "none",
										stroke: peer.color,
										"stroke-width": "4",
										"stroke-linecap": "round",
										"stroke-linejoin": "round",
										opacity: laser.held ? "0.9" : "0",
										"data-laser": peer.id,
										...sx(styles.laser),
									})
								)
							}),
							(gesture._tag === "Lasering" || model.trail.length > 0) &&
								h.path.key("laser").attrs({
									d: inkPath(
										(gesture._tag === "Lasering" ? gesture.points : model.trail).map(([x, y]) => {
											const s = toScreen(camera, { x, y })
											return [s.x, s.y] as const
										}),
									),
									fill: "none",
									stroke: canvasColor.laser,
									"stroke-width": "4",
									"stroke-linecap": "round",
									"stroke-linejoin": "round",
									opacity: gesture._tag === "Lasering" ? "0.9" : "0",
									...sx(styles.laser),
								}),
						),
					// labels: frame names, the size pill, gap and distance values
					(props.guides !== undefined || guiding !== null) &&
						h.svg
							.key("guides")
							.attrs({ "aria-hidden": "true", ...sx(styles.overlay, overlayTone.guide) })
							.children(
								shownGuides.map((g, i) => {
									const at = round(guideOnScreen(camera, g), 1)
									const line =
										g.axis === "x"
											? { x1: String(at), y1: "0", x2: String(at), y2: "100%" }
											: { x1: "0", y1: String(at), x2: "100%", y2: String(at) }
									return h.g.key(`g-${i}`).children(
										h.line.attrs({ ...line, stroke: "currentColor", "stroke-width": "1" }),
										edit &&
											props.tool === "select" &&
											h.line.attrs({
												...line,
												stroke: "transparent",
												"stroke-width": "7",
												...sx(g.axis === "x" ? styles.guideX : styles.guideY),
											}),
									)
								}),
							),
					props.rulers === true && Rulers(h, camera, model.size, guiding),
					h.div
						.key("labels")
						.attrs(sx(styles.layer))
						.children(
							frameLabels.map((f) => {
								const at = toScreen(camera, { x: f.x, y: f.y })
								const width = f.w * camera.zoom
								// its name being typed stands in the title's place
								if (width < 24 || (model.editing === f.id && f.kind === "frame")) {
									return null
								}
								const selected = props.selection.includes(f.id)
								const busy = generating.has(f.id)
								return h.div
									.key(`label-${f.id}`)
									.attrs({
										"data-shape": f.id,
										"data-label": "",
										...sx(
											styles.label,
											props.sketch !== undefined && styles.labelBoard,
											selected && styles.labelSelected,
											(f.kind === "component" || f.componentSet === true) && styles.labelComponent,
											busy && styles.labelAgent,
											dyn.at(`translate(${round(at.x, 1)}px, ${round(at.y - 20, 1)}px)`),
											dyn.max(px(width)),
										),
									})
									.children(
										busy
											? t(h, "viewport.generatingName", { name: f.name })
											: f.componentSet === true
												? `❖ ${f.name}`
												: f.kind === "component"
													? `◇ ${f.name}`
													: f.name,
									)
							}),
							sizePill !== null &&
								h.div
									.key("pill")
									.attrs({
										...sx(
											styles.pill,
											(selectionShape?.kind === "component" ||
												selectionShape?.kind === "instance") &&
												styles.pillComponent,
											dyn.at(
												`translate(${round(sizePill.box.x + sizePill.box.w / 2, 1)}px, ${round(sizePill.box.y, 1)}px)`,
											),
										),
									})
									.children(sizePill.label),
							gesture._tag === "Spacing" &&
								(() => {
									const zone =
										spacingFrame === undefined
											? undefined
											: spacingZones(live, spacingFrame).find((z) => z.handle === gesture.handle)
									if (zone === undefined) {
										return null
									}
									const mid = boxToScreen(camera, zone.box)
									return h.div
										.key("spacing-value")
										.attrs(
											sx(
												styles.pill,
												styles.pillGuide,
												styles.pillCenter,
												dyn.at(
													`translate(${round(mid.x + mid.w / 2, 1)}px, ${round(mid.y + mid.h / 2, 1)}px)`,
												),
											),
										)
										.children(
											t(h, spacingLabel(gesture.handle, gesture.sides), {
												value: formatSize(gesture.value),
											}),
										)
								})(),
							gaps.map((g, i) => {
								const mid = toScreen(
									camera,
									g.axis === "x"
										? { x: (g.from + g.to) / 2, y: g.at }
										: { x: g.at, y: (g.from + g.to) / 2 },
								)
								return h.div
									.key(`gap-${i}`)
									.attrs(
										sx(
											styles.pill,
											styles.pillGuide,
											styles.pillCenter,
											dyn.at(`translate(${round(mid.x, 1)}px, ${round(mid.y, 1)}px)`),
										),
									)
									.children(formatSize(g.size))
							}),
							allMeasures.map((m, i) => {
								const mid = measureLabelAt(
									m,
									toScreen(
										camera,
										m.axis === "x"
											? { x: (m.from + m.to) / 2, y: m.at }
											: { x: m.at, y: (m.from + m.to) / 2 },
									),
									labelSize(formatSize(m.size)),
									sizePill?.box ?? null,
								)
								return h.div
									.key(`measure-${i}`)
									.attrs(
										sx(
											styles.pill,
											styles.pillMeasure,
											styles.pillCenter,
											dyn.at(`translate(${round(mid.x, 1)}px, ${round(mid.y, 1)}px)`),
										),
									)
									.children(formatSize(m.size))
							}),
							peers
								.filter((peer) => peer.cursor !== undefined && peer.cursor !== null)
								.map((peer) => {
									const at = peer.cursor!
									return h.div
										.key(`cursor-${peer.id}`)
										.attrs(sx(styles.cursor))
										.onMount(
											GlideCursor({
												x: at.x,
												y: at.y,
												cx: camera.x,
												cy: camera.y,
												zoom: camera.zoom,
											}),
										)
										.children(
											h.svg
												.attrs({
													width: "18",
													height: "20",
													viewBox: "0 0 18 20",
													"aria-hidden": "true",
												})
												.children(
													h.path.attrs({
														d: "M1.5 1.5 L1.5 16 L5.6 12.2 L8.4 18.4 L11 17.2 L8.3 11.2 L14 11 Z",
														fill: peer.color,
														stroke: "white",
														"stroke-width": "1.4",
														"stroke-linejoin": "round",
													}),
												),
											h.span
												.attrs(sx(styles.cursorTag, dyn.tint(deepen(peer.color))))
												.children(peer.name),
										)
								}),
						),
					// pins and the text editor take the pointer themselves
					h.div
						.key("pins")
						.attrs(sx(styles.layer))
						.children(
							// a frame narrower on screen than Keep and Discard leaves them to the host's own bar
							...proposals
								.filter((s) => s.w * camera.zoom >= REVIEW_MIN_PX)
								.map((s) => {
									const at = toScreen(camera, { x: s.x + s.w, y: s.y + s.h })
									return h.div
										.key(`review-${s.id}`)
										.attrs({
											role: "group",
											"data-canvas-ui": "",
											"aria-label": t(h, "viewport.reviewName", { name: s.name }),
											...sx(
												styles.review,
												dyn.at(`translate(${round(at.x, 1)}px, ${round(at.y, 1)}px)`),
											),
										})
										.children(
											h.button
												.key("discard")
												.attrs({
													type: "button",
													"aria-label": t(h, "viewport.discardName", { name: s.name }),
													...sx(styles.reviewButton),
												})
												.on(
													"click",
													CanvasViewportMessage.ReviewedProposal({ id: s.id, keep: false }),
												)
												.children(t(h, "viewport.discard")),
											h.button
												.key("keep")
												.attrs({
													type: "button",
													"aria-label": t(h, "viewport.keepName", { name: s.name }),
													...sx(styles.reviewButton, styles.reviewKeep),
												})
												.on(
													"click",
													CanvasViewportMessage.ReviewedProposal({ id: s.id, keep: true }),
												)
												.children(t(h, "viewport.keep")),
										)
								}),
							unlocking !== undefined &&
								(() => {
									const b = boundsOf(live, unlocking)
									const at = toScreen(camera, { x: b.x + b.w / 2, y: b.y + b.h })
									return h.div
										.key("unlock")
										.attrs({
											"data-canvas-ui": "",
											...sx(
												styles.review,
												styles.unlock,
												dyn.at(`translate(${round(at.x, 1)}px, ${round(at.y, 1)}px)`),
											),
										})
										.children(
											h.button
												.attrs({
													type: "button",
													"aria-label": t(h, "viewport.unlockName", { name: unlocking.name }),
													...sx(styles.reviewButton),
												})
												.on("click", CanvasViewportMessage.ClickedUnlock({ id: unlocking.id }))
												.children(t(h, "viewport.unlock")),
										)
								})(),
							...linked.map(({ shape, address }) => {
								const bounds = boundsOf(live, shape)
								const at = toScreen(camera, { x: bounds.x + bounds.w, y: bounds.y })
								return h.a
									.key(`link-${shape.id}`)
									.attrs({
										href: address,
										target: "_blank",
										rel: "noopener noreferrer",
										"data-canvas-ui": "",
										"aria-label": t(h, "viewport.openLink", { name: shape.name }),
										title: address,
										...sx(
											styles.linkMark,
											dyn.at(`translate(${round(at.x, 1)}px, ${round(at.y, 1)}px)`),
										),
									})
									.children(
										h.svg
											.attrs({
												viewBox: "0 0 16 16",
												width: "12",
												height: "12",
												"aria-hidden": "true",
												fill: "none",
												stroke: "currentColor",
												"stroke-width": "1.6",
												"stroke-linecap": "round",
												"stroke-linejoin": "round",
											})
											.children(
												h.path.attrs({
													d: "M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.9-.9",
												}),
											),
									)
							}),
							...pins.map((pin) => {
								const at = toScreen(camera, pin)
								const initials = pin.author
									.split(/\s+/u)
									.map((w) => w[0] ?? "")
									.join("")
									.slice(0, 2)
									.toUpperCase()
								const count = countLabel(h, pin.count, "comment")
								return h.button
									.key(`pin-${pin.id}`)
									.attrs({
										type: "button",
										"data-canvas-ui": "",
										"aria-label": withNotes(
											h,
											t(h, "viewport.pinLabel", {
												author: pin.author,
												preview: pin.preview ?? t(h, "viewport.comment"),
												count,
											}),
											[pin.resolved === true && t(h, "viewport.resolved")],
										),
										"aria-pressed": props.activePin === pin.id ? "true" : "false",
										// the initials are drawn: the pin is named by its comment
										"data-initials": initials,
										// content color: a pin without a person's color takes the default blue
										...sx(
											styles.pin,
											styles.pinInitials,
											dyn.tint(deepen(pin.color ?? "#3d7eff")),
											props.activePin === pin.id && styles.pinActive,
											pin.resolved && styles.pinResolved,
											dyn.at(`translate(${round(at.x, 1)}px, ${round(at.y, 1)}px)`),
										),
									})
									.on("click", CanvasViewportMessage.ClickedPin({ id: pin.id }))
							}),
							editingShape !== undefined &&
								(() => {
									const found = live.byId.get(editingShape.id) ?? editingShape
									const s = isConnector(found) ? withWordsFont(props, found) : found
									// a frame's name is typed where its title stands: one line, at the title's own size
									if (s.kind === "frame") {
										const title = toScreen(camera, { x: s.x, y: s.y })
										return h.textarea
											.key(`editor-${s.id}`)
											.ref(DraftRef)
											.attrs({
												"data-canvas-ui": "",
												"aria-label": t(h, "viewport.frameName"),
												spellcheck: "false",
												rows: "1",
												...sx(
													styles.editor,
													styles.editorTitle,
													props.sketch !== undefined && styles.editorTitleBoard,
													dyn.place("0px", "0px", px(Math.max(120, s.w * camera.zoom)), "18px"),
													dyn.at(`translate(${round(title.x, 1)}px, ${round(title.y - 20, 1)}px)`),
												),
											})
											.value(model.draft)
											.on("input", ({ value }) =>
												CanvasViewportMessage.UpdatedDraft({ text: value }),
											)
											.on("blur", () => CanvasViewportMessage.FinishedDraft())
											.on(
												"keydown",
												({ key }) =>
													key === "Escape" || key === "Enter"
														? CanvasViewportMessage.PressedDraftKey({ key, mod: false })
														: undefined,
												{ preventDefault: true },
											)
									}
									const conn = isConnector(s)
									const font = s.font ?? (conn ? { ...defaultFont, lineHeight: 1.25 } : defaultFont)
									// a label types at its connector's middle, over the line
									const label = conn
										? (() => {
												const way = connectorRoute(live, s)
												return arrowLabel(
													s,
													way,
													routePath(way.a, way.b, s.route, way.via).mid,
													model.draft,
												)
											})()
										: null
									// a whiteboard's text is as large as what is typed so far (`live`); the caret takes a little more
									const fitted =
										holder === undefined && s.kind === "text" && s.textBox !== undefined
									const box0 = fitted
										? {
												x:
													s.x -
													CARET_W *
														(font.align === "center" ? 0.5 : font.align === "right" ? 1 : 0),
												y: s.y,
												w: s.w + CARET_W,
												h: s.h,
											}
										: label === null
											? {
													x: s.x,
													y: s.y,
													w: holder === undefined ? Math.max(s.w, 40) : s.w,
													h: Math.max(s.h, font.size * font.lineHeight),
												}
											: // as wide as its words, and never too narrow for the caret to be seen in
												(() => {
													const w = Math.max(label.wide + CARET_W, font.size * 2)
													return {
														x: label.x + (label.w - w) / 2,
														y: label.y + (label.h - label.lines.length * label.leading) / 2,
														w,
														h: label.lines.length * label.leading,
													}
												})()
									const at = toScreen(camera, { x: box0.x, y: box0.y })
									// SEEN on the live board in dark: words being typed were the stored ink, near black on a
									// dark sheet, and turned readable only once the caret left. A board's ink follows the
									// theme while typed as it does once drawn
									const css: Css = props.sketch !== undefined ? boardCss : toCss
									const textColor =
										s.kind === "sticky"
											? css(inkOn(s.fills?.[0]?.color ?? defaultSticky))
											: conn
												? css(s.strokes?.[0]?.color ?? defaultInk)
												: css(s.fills?.[0]?.color ?? defaultInk)
									return h.textarea
										.key(`editor-${s.id}`)
										.ref(DraftRef)
										.attrs({
											"data-canvas-ui": "",
											"aria-label":
												s.kind === "sticky"
													? t(h, "viewport.noteText")
													: conn
														? t(h, "viewport.label")
														: t(h, "viewport.text"),
											spellcheck: "false",
											rows: "1",
											...sx(
												styles.editor,
												s.kind === "sticky" && styles.editorSticky,
												fitted && s.textBox === "hug" && styles.editorHug,
												conn && styles.editorLabel,
												conn && props.sketch !== undefined && styles.editorLabelSheet,
												conn && props.sheet !== undefined && dyn.sheet(boardCss(props.sheet)),
												dyn.place("0px", "0px", px(box0.w), px(box0.h)),
												dyn.at(
													`translate(${round(at.x, 1)}px, ${round(at.y, 1)}px) scale(${camera.zoom})`,
												),
												dyn.type(
													`${font.family}, Inter, ui-sans-serif, system-ui, sans-serif`,
													px(font.size),
													String(font.weight),
													String(font.lineHeight),
													px(font.letterSpacing),
													s.kind === "sticky" || conn ? "center" : font.align,
													textColor,
												),
												s.kind === "text" && decoOf(font),
												// a note's text sits in its middle, as it does once typed: the caret starts where the words will be
												s.kind === "sticky" &&
													dyn.padTop(
														px(Math.max(16, (box0.h - stickyTextHeight(s, model.draft)) / 2)),
													),
											),
										})
										.value(model.draft)
										.on("input", ({ value }) => CanvasViewportMessage.UpdatedDraft({ text: value }))
										.on("blur", () => CanvasViewportMessage.FinishedDraft())
										.on(
											"keydown",
											({ key, meta, ctrl }) =>
												key === "Escape" ||
												(key === "Enter" && (meta || ctrl)) ||
												((meta || ctrl) &&
													textBarKeys.has(key.toLowerCase()) &&
													showsTextBar(props, s))
													? CanvasViewportMessage.PressedDraftKey({ key, mod: meta || ctrl })
													: undefined,
											{ preventDefault: true },
										)
								})(),
						),
					// the text bar, over the text being typed
					h.div
						.key("type")
						.attrs(sx(styles.layer))
						.children(
							showsTextBar(props, editingShape) &&
								(() => {
									const s = live.byId.get(editingShape.id) ?? editingShape
									const top = toScreen(camera, { x: s.x, y: s.y })
									const bottom = toScreen(camera, {
										x: s.x,
										y:
											s.y +
											Math.max(
												s.h,
												(s.font ?? defaultFont).size * (s.font ?? defaultFont).lineHeight,
											),
									})
									// above the text, or under it when the top of the view is too close; kept inside the view
									const y = top.y - TEXT_BAR_H - 8 >= 8 ? top.y - TEXT_BAR_H - 8 : bottom.y + 8
									const x = Math.max(8, Math.min(top.x, model.size.w - TEXT_BAR_W - 8))
									return h.div
										.key(`text-bar-${s.id}`)
										.attrs({
											"data-canvas-ui": "",
											...sx(
												styles.textBar,
												dyn.at(`translate(${round(x, 1)}px, ${round(y, 1)}px)`),
											),
										})
										.children(
											TextBar(h, {
												shape: s,
												onPress: CanvasViewportMessage.PressedTextBar(),
												onFormat: (action) => CanvasViewportMessage.PickedTextFormat({ action }),
											}),
										)
								})(),
						),
					hint !== null && h.p.key("hint").attrs(sx(styles.hint)).children(hint),
					away &&
						h.div
							.key("back")
							.attrs({ "data-canvas-ui": "", ...sx(styles.back) })
							.children(
								h.button
									.attrs({ type: "button", ...sx(styles.reviewButton) })
									.on("click", CanvasViewportMessage.PickedZoom({ value: "fit" }))
									.children(t(h, "viewport.back")),
							),
					props.zoomSide !== "none" &&
						h.div
							.key("chrome")
							.attrs({
								"data-canvas-ui": "",
								...sx(
									styles.chrome,
									props.zoomSide === "start" && styles.chromeStart,
									props.narrowZoom !== undefined &&
										(props.zoomSide === "start" ? styles.chromeLowStart : styles.chromeLow),
									props.narrowZoom !== undefined && dyn.low(props.narrowZoom.above),
								),
							})
							.children(
								mini !== null &&
									h.svg
										.key("minimap")
										.attrs({
											role: "img",
											"aria-label": t(h, "viewport.minimap"),
											"data-minimap": "",
											viewBox: `0 0 176 120`,
											...sx(styles.minimap),
										})
										.children(
											top
												.filter((s) => s.hidden !== true)
												.map((s) => {
													const b = boundsOf(index, s)
													return h.rect.key(s.id).attrs({
														x: String((b.x - mini.x) * miniScale),
														y: String((b.y - mini.y) * miniScale),
														width: String(Math.max(1, b.w * miniScale)),
														height: String(Math.max(1, b.h * miniScale)),
														rx: "1",
														fill: "currentColor",
														opacity: "0.18",
													})
												}),
											h.rect.key("view").attrs({
												x: String((view.x - mini.x) * miniScale),
												y: String((view.y - mini.y) * miniScale),
												width: String(view.w * miniScale),
												height: String(view.h * miniScale),
												fill: "none",
												stroke: "currentColor",
												"stroke-width": "1.5",
												...sx(overlayTone.selection),
											}),
										),
								ZoomControl(h, {
									zoom: camera.zoom,
									selection: props.selection.length > 0,
									grid:
										props.gridChoice === true ? { shown: props.background !== "plain" } : undefined,
									onZoomOut: CanvasViewportMessage.ClickedZoomOut(),
									onZoomIn: CanvasViewportMessage.ClickedZoomIn(),
									onPick: (value) => CanvasViewportMessage.PickedZoom({ value }),
									levelResets: props.zoomSide === "start",
								}),
							),
					h.div
						.key("status")
						.attrs({ role: "status", ...sx(visuallyHidden) })
						.children(announce),
				),
		)
	},
})

/** The size presets frames offer, by device. */
export const framePresets = [
	{ value: "phone", label: "Phone", w: 390, h: 844 },
	{ value: "phone-small", label: "Phone small", w: 360, h: 640 },
	{ value: "tablet", label: "Tablet", w: 834, h: 1194 },
	{ value: "laptop", label: "Laptop", w: 1280, h: 832 },
	{ value: "desktop", label: "Desktop", w: 1440, h: 1024 },
	{ value: "slide", label: "Slide 16:9", w: 1920, h: 1080 },
] as const

/** A size preset's name in the reader's language: "Phone", or "Telefon" under German labels. */
export const framePresetLabel = (from: object, preset: (typeof framePresets)[number]) =>
	t(from, `viewport.device.${preset.value}`)

export {
	CanvasMode,
	CanvasPeer,
	CanvasPin,
	CanvasTool,
	CanvasViewportEvents,
	CanvasViewportProps,
	CanvasWire,
	DrawStyle,
} from "./Viewport.core.ts"
export { round as roundCanvas }
export { pickTarget } from "./Hit.ts"
export { inkSize, stickyHeight } from "./Sketch.ts"
export type { Box, Point }
