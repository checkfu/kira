import { Effect, Queue, Stream } from "effect"
import { Mount } from "effect/ui"
import { textKeyOf } from "./Keys.ts"
import { pinchBetween } from "../ui/uicontext/components/canvas/Viewport.core.ts"
import { carriedTo } from "./Gaps.ts"
import type { Targets } from "./Gaps.ts"
import {
	frameUnder,
	freedAt,
	holdingOf,
	intoOf,
	isFreeform,
	slotIn,
	slotMark,
	spotOf,
} from "./Flow.ts"
import type { Slot } from "./Flow.ts"
import { encloses, holdsLayers, sweepable, sweepHome } from "./Sweep.ts"
import type { SweepHome } from "./Sweep.ts"
import { computedOf } from "./Computed.ts"
import { heldKeys } from "./HeldKeys.ts"
import { keepAhead } from "./WordsAhead.ts"
import { distances } from "./Measure.ts"
import { boxAround } from "./Resize.ts"
import { isHtml, lieOf } from "./LieOf.ts"
import { isMac } from "../ui/uicontext/components/Kbd.ts"
import { heldPictures, pastedHtml, pastesPictures } from "./Pictures.ts"
import { holdsPage } from "./StyledPage.ts"
import { doublePressed, layersAt, layersUnder, pickedOn, pressed } from "./Reach.ts"
import type { Measure } from "./Measure.ts"
import type { Guide } from "./Snap.ts"
import { StageMessage, aimedWhere } from "./StageTypes.ts"
import type { Box } from "./StageTypes.ts"
import {
	isElement,
	EDGES,
	touched,
	frameInView,
	onNothing,
	onCanvasAt,
	placedAt,
	snapsIn,
	MODIFIERS,
	withKeys,
	DRAG_START,
	middleOf,
	homesOf,
	spotOnPage,
	POINT_GAP,
	COMPONENT_DRAG,
	ICON_DRAG,
	onFilesOver,
	onGesture,
	onScrolled,
} from "./StageReads.ts"
import type { Pulled } from "./StageReads.ts"

/**
 * A press on a layer, until it is let go. What it carries is the page's to say: it picks on the
 * press, and the mount reads that back once the carry begins.
 */
interface Press {
	readonly x: number
	readonly y: number
	far: boolean
	/** the layer pressed, as drawn */
	readonly hit: Element | null
	/** what the page picked on the press: undefined until it is read, null for nothing drawn */
	carried?: Carry | null
}

/** What a press carries, and where that one was as pressed. */
interface Carry {
	readonly id: string
	/** where it was placed by its offsets; null for one its frame lays out, which follows the pointer */
	readonly from: { x: number; y: number } | null
	/** what it may snap to as pressed: its own box, and the lines and layers about it */
	readonly snap: (Targets & { readonly box: Box }) | null
	/** the frame under it as it was pressed */
	readonly over: HTMLElement | null
}

/** What the canvas is in the middle of while a double click opens nothing in it. */
const WAITS = ["data-panning", "data-commenting", "data-playing"]

const isMarquee = (node: Node) => isElement(node) && node.hasAttribute("data-marquee")

export const Track = Mount.makeStream("DesignStage.Track", {}, (node: HTMLElement) =>
	Stream.callback<StageMessage>((queue) => {
		const offer = (message: StageMessage) => Queue.offerUnsafe(queue, message)
		// words typed for a text before it opens: from the click that puts it down, or opens it
		const ahead = keepAhead(node, (key) => offer(StageMessage.HeldKey({ key })))
		/** Whether a press goes straight to the deepest layer: with ⌘, or always for who wants that. */
		// On a Mac, Ctrl with a press is a right click
		const mac = isMac()
		const deepKey = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }) =>
			event.metaKey || (event.ctrlKey && !mac)
		const deeply = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }) =>
			deepKey(event) || node.hasAttribute("data-deep")
		// a pointer press carries no count of presses: the double click does
		const onDouble = (event: MouseEvent) => {
			// with the hand or the comment tool, or beside a frame being played, two quick clicks are
			// two, and open nothing
			if (WAITS.some((attribute) => node.hasAttribute(attribute))) {
				return
			}
			// what is drawn at that point, through the picked layer's resize handles: they cover a few
			// pixels of its edge, and a double-click on the last letter of a text opened nothing there
			// (SEEN, KIR-246). A layer drawn over it still hides it.
			const under =
				document
					.elementsFromPoint(event.clientX, event.clientY)
					.find((each) => each.closest("[data-handle]") === null) ?? null
			// a handle: its axis fits, or fills. Not over the words of the text picked, whose side it
			// covers a little of: there they open
			const handle = isElement(event.target) ? event.target.closest("[data-handle]") : null
			const edge = EDGES.find((each) => each === handle?.getAttribute("data-handle"))
			const own = under?.closest('[data-kind="text"]')?.getAttribute("data-layer") ?? null
			if (edge !== undefined && (own === null || own !== node.getAttribute("data-selected"))) {
				offer(StageMessage.FittedHandle({ edge, fill: event.altKey }))
				return
			}
			const layers = layersUnder(under)
			const reached = doublePressed(
				layers,
				node.getAttribute("data-selected"),
				event.shiftKey || deepKey(event),
			)
			if (reached === null) {
				return
			}
			// a level in, until it is on the layer itself: then it is opened
			if (!reached.opens) {
				offer(StageMessage.PressedLayer({ layer: reached.layer, shift: false }))
				return
			}
			const target = layers.find((each) => each.layer === reached.layer)?.element
			if (target?.getAttribute("data-kind") === "text") {
				// an archived design opens none, and one that is open has its keys already
				if (!node.hasAttribute("data-archived") && !target.hasAttribute("contenteditable")) {
					ahead.asked(reached.layer)
				}
				offer(
					StageMessage.OpenedText({
						layer: reached.layer,
						at: { x: event.clientX, y: event.clientY },
					}),
				)
			} else if (target?.getAttribute("data-kind") === "vector") {
				offer(StageMessage.OpenedPath({ layer: reached.layer }))
			}
		}
		// A right click opens the menu for the layer there, picked first unless it is among those
		// picked; with ⌘ it lists every layer there instead. In words being typed it is the browser's:
		// it stops here, before the area around the stage that opens the menu
		const onContext = (event: MouseEvent) => {
			const target = isElement(event.target) ? event.target : null
			if (node.hasAttribute("data-playing")) {
				event.preventDefault()
				event.stopPropagation()
				return
			}
			if (target !== null && target.closest("[contenteditable]") !== null) {
				event.stopPropagation()
				return
			}
			// asked for by the Menu key, it is for what is picked, not for what the pointer is over
			if (event.button !== 2 && !event.ctrlKey && !touched(event)) {
				return
			}
			if (deepKey(event)) {
				offer(StageMessage.Listed({ layers: layersAt(event.clientX, event.clientY) }))
				return
			}
			// the bars over the stage are not the canvas
			if (target !== node && (target?.closest("[data-plane], [data-handle]") ?? null) === null) {
				return
			}
			const under = document
				.elementsFromPoint(event.clientX, event.clientY)
				.find((each) => each.closest("[data-handle]") === null)
			offer(
				StageMessage.AskedMenu({
					layer: pressed(
						layersUnder(under ?? null),
						pickedOn(node),
						node.hasAttribute("data-deep"),
					),
				}),
			)
		}
		const onPaste = (event: ClipboardEvent) => {
			const target = event.target
			const held = event.clipboardData
			if (
				held === null ||
				node.hasAttribute("data-playing") ||
				(isElement(target) && target.closest("[contenteditable]") !== null)
			) {
				return
			}
			const plain = held.getData("text/plain")
			const rich = held.getData("text/html")
			const pictures = pastesPictures({ plain, rich }) ? heldPictures(held.files) : []
			if (pictures.length > 0) {
				event.preventDefault()
				offer(StageMessage.PastedPictures({ pictures }))
				return
			}
			const html = pastedHtml({ plain, rich })
			if (html !== "") {
				event.preventDefault()
				const stage = node.getBoundingClientRect()
				const near = frameInView(
					stage,
					[
						...node.querySelectorAll<HTMLElement>(
							'[data-plane] [data-kind="frame"][data-layer]:not([data-locked])',
						),
					]
						// the outermost frames: one drawn in another is not where a page's words go
						.filter((frame) => frame.parentElement?.closest("[data-layer]") === null)
						.flatMap((frame) => {
							const id = frame.getAttribute("data-layer")
							return id === null ? [] : [{ id, box: frame.getBoundingClientRect() }]
						}),
				)
				offer(StageMessage.Pasted({ html, near }))
			}
		}
		const onFilesDropped = (event: DragEvent) => {
			if (node.hasAttribute("data-playing")) {
				event.preventDefault()
				return
			}
			const carried = event.dataTransfer
			const component = carried?.getData(COMPONENT_DRAG) ?? ""
			const icon = carried?.getData(ICON_DRAG) ?? ""
			const under = document
				.elementFromPoint(event.clientX, event.clientY)
				?.closest('[data-plane] [data-kind="frame"][data-layer]:not([data-locked])')
			if (icon !== "") {
				event.preventDefault()
				offer(
					StageMessage.DroppedIcon({
						html: icon,
						frame: under?.getAttribute("data-layer") ?? null,
					}),
				)
				return
			}
			if (carried !== null && component !== "") {
				event.preventDefault()
				const stage = node.getBoundingClientRect()
				offer(
					StageMessage.DroppedComponent({
						component,
						x: Math.round(event.clientX - stage.left),
						y: Math.round(event.clientY - stage.top),
						frame: under?.getAttribute("data-layer") ?? null,
					}),
				)
				return
			}
			if (carried === null || !carried.types.includes("Files")) {
				return
			}
			event.preventDefault()
			const stage = node.getBoundingClientRect()
			if (holdsPage(carried.files)) {
				offer(
					StageMessage.DroppedHtml({
						files: [...carried.files],
						x: Math.round(event.clientX - stage.left),
						y: Math.round(event.clientY - stage.top),
					}),
				)
				return
			}
			const id = under?.getAttribute("data-layer") ?? null
			const box = under?.getBoundingClientRect()
			offer(
				StageMessage.DroppedPictures({
					pictures: heldPictures(carried.files),
					x: Math.round(event.clientX - stage.left),
					y: Math.round(event.clientY - stage.top),
					frame:
						id === null || box === undefined
							? null
							: {
									id,
									x: Math.round(box.left - stage.left),
									y: Math.round(box.top - stage.top),
									width: Math.round(box.width),
								},
				}),
			)
		}
		// A copy or a cut of the layers picked puts their HTML on the clipboard as text: what a
		// paste here, or in any editor, takes. Words selected while typing are left to the browser.
		const onCopy = (event: ClipboardEvent) => {
			const target = event.target
			const html = node.getAttribute("data-html")
			if (
				event.clipboardData === null ||
				html === null ||
				html === "" ||
				(isElement(target) && target.closest("[contenteditable]") !== null)
			) {
				return
			}
			event.preventDefault()
			event.clipboardData.setData("text/plain", html)
			if (event.type === "cut") {
				offer(StageMessage.CutLayer())
			}
		}
		// the browser's own meaning of the key (a bookmark) is not wanted on the canvas
		const onKey = (event: KeyboardEvent) => {
			const mod = event.metaKey || event.ctrlKey
			const typing = isElement(event.target) && event.target.closest("[contenteditable]") !== null
			if ((event.key === "Enter" || event.key === "Tab") && event.target === node) {
				// on a button over the canvas they are the button's; here they go through the layers,
				// and with none picked Tab leaves the canvas as it leaves any control
				if (event.key === "Enter" || node.hasAttribute("data-selected")) {
					event.preventDefault()
					// Enter held down is one press: what it added must not be gone into by the next
					if (event.key === "Tab" || !event.repeat) {
						offer(
							StageMessage.PressedStageKey({
								key: event.key,
								code: event.code,
								mod,
								shift: event.shiftKey,
								alt: event.altKey,
							}),
						)
					}
				}
			} else if (mod && event.key.toLowerCase() === "d") {
				event.preventDefault()
				offer(StageMessage.PressedDuplicate())
			} else if (
				// mod+A picks the layers (PressedStageKey), not every word on the page; in words being
				// typed it is the browser's own
				(mod && event.code === "KeyA" && !event.altKey && !typing) ||
				((event.key === "PageDown" || event.key === "PageUp") && !typing) ||
				// mod+R names the selected layer; with none it is the browser's, which loads the page again
				(mod &&
					event.code === "KeyR" &&
					!event.altKey &&
					!event.shiftKey &&
					!typing &&
					node.hasAttribute("data-selected")) ||
				// a tool is put down here: the page's own Escape, for a focus elsewhere, has nothing to do
				(event.key === "Escape" &&
					(node.hasAttribute("data-armed") ||
						node.hasAttribute("data-playing") ||
						node.hasAttribute("data-panning") ||
						node.hasAttribute("data-commenting"))) ||
				// an arrow moves the selected layer, or the view with none; never the page around it
				(event.key.startsWith("Arrow") && !typing) ||
				// the browser's own for these is back and forward, its plain paste, and loading again
				(mod && !event.altKey && !typing && (event.key === "[" || event.key === "]")) ||
				(mod &&
					event.shiftKey &&
					!event.altKey &&
					!typing &&
					(event.code === "KeyV" ||
						(event.code === "KeyR" && node.hasAttribute("data-selected")))) ||
				(mod && ["=", "+", "-", "0"].includes(event.key)) ||
				(event.shiftKey && (event.code === "Digit1" || event.code === "Digit2")) ||
				// the browser's own for some of these is its source or its console; in words being typed
				// alt with a mark is a letter
				(!typing &&
					textKeyOf({
						key: event.key,
						code: event.code,
						mod,
						shift: event.shiftKey,
						alt: event.altKey,
					}) !== undefined)
			) {
				// the browser's own zoom would scale the whole page, not the canvas: the key
				// itself is said by the stage's keydown (PressedStageKey)
				event.preventDefault()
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
				// Held space, the hand or the middle button carries the view instead of a layer.
				const held = heldKeys(node)
				/** where the comment tool was pressed, until the press is over */
				let commented: { x: number; y: number; layer: string | null } | null = null
				let panning: { x: number; y: number } | null = null
				// Two fingers on a touch screen pinch and move the canvas. Each finger's place is kept
				// from its press; the second one down gives up whatever the first had begun.
				const fingers = new Map<number, { x: number; y: number }>()
				const placeOf = (event: PointerEvent) => {
					const rect = node.getBoundingClientRect()
					return { x: event.clientX - rect.left, y: event.clientY - rect.top }
				}
				const pair = (): readonly [{ x: number; y: number }, { x: number; y: number }] | null => {
					const [first, second] = [...fingers.values()]
					return first === undefined || second === undefined ? null : [first, second]
				}
				const onLift = (event: PointerEvent) => {
					fingers.delete(event.pointerId)
				}
				const onDown = (event: PointerEvent) => {
					if (event.pointerType === "touch") {
						fingers.set(event.pointerId, placeOf(event))
						if (fingers.size >= 2) {
							event.preventDefault()
							if (fingers.size === 2) {
								onTaken()
							}
							return
						}
					}
					if (event.button === 0 && held.now() === "zoom") {
						event.preventDefault()
						offer(StageMessage.ZoomedAt({ ...placeOf(event), out: event.altKey }))
						return
					}
					if (
						event.button === 1 ||
						(event.button === 0 && (held.now() === "carry" || node.hasAttribute("data-panning")))
					) {
						event.preventDefault()
						panning = { x: event.clientX, y: event.clientY }
						node.style.cursor = "grabbing"
						return
					}
					if (event.button !== 0 || (mac && event.ctrlKey)) {
						return
					}
					const under = document.elementFromPoint(event.clientX, event.clientY)
					// what floats over the canvas (the zoom buttons, a notice) is not the canvas
					if (
						under === null ||
						under.closest("[data-handle]") !== null ||
						!(under === node || under.closest("[data-plane]") !== null)
					) {
						return
					}
					if (node.hasAttribute("data-playing")) {
						offer(StageMessage.PressedOffPlay())
						return
					}
					// a locked layer is not picked here: what holds it is, or nothing
					const reached = layersUnder(under)
					const wanted = pressed(reached, pickedOn(node), deeply(event))
					const layer = reached.find((each) => each.layer === wanted)?.element ?? null
					// with the comment tool a press says where, and what is deepest there; it picks nothing
					if (node.hasAttribute("data-commenting")) {
						commented = { ...placeOf(event), layer: reached.at(-1)?.layer ?? null }
						return
					}
					// with a shape's tool in hand every press starts its box, on a layer or on nothing
					if (node.hasAttribute("data-armed")) {
						sweep = { x: event.clientX, y: event.clientY, far: false, home: { frame: null } }
						return
					}
					const start = { x: event.clientX, y: event.clientY, far: false }
					const typed = under.closest("[contenteditable]") !== null
					// a drag from a frame's empty part, or with ⌘ from anywhere, draws a box in it: what is
					// pressed is picked when let go in place, so a box leaves what was picked alone till then
					const home =
						wanted === null || typed || onNothing(event.pointerType) === "pan"
							? null
							: sweepHome(
									reached.map(({ layer: each, top, element }) => ({
										layer: each,
										top,
										holds: holdsLayers(element),
									})),
									{ always: deepKey(event), adds: event.shiftKey, picked: pickedOn(node).layers },
								)
					if (home !== null) {
						sweep = { ...start, home, tap: { layer: wanted } }
						return
					}
					// with shift a box on the page adds to what is picked, so that stays until it is let go
					if (wanted === null && event.shiftKey && onNothing(event.pointerType) === "sweep") {
						sweep = { ...start, home: { frame: null }, tap: { layer: null } }
						return
					}
					offer(StageMessage.PressedLayer({ layer: wanted, shift: event.shiftKey }))
					// a press on nothing may become a box drawn around frames, to pick them all; a
					// finger's moves the canvas instead, as a finger does everywhere else
					if (wanted === null && onNothing(event.pointerType) === "pan") {
						panning = { x: event.clientX, y: event.clientY }
						return
					}
					sweep = wanted === null ? { ...start, home: { frame: null } } : null
					// a press on a layer may become a drag of what the page picks on it; words being typed
					// are not dragged. What is carried is read back once the carry begins
					if (wanted !== null && !event.shiftKey && !typed) {
						press = { hit: layer, x: event.clientX, y: event.clientY, far: false }
					}
				}
				// A drag of a layer: once the pointer has gone DRAG_START from the press, the place
				// under it is marked, and letting go there moves the layer. Over the middle of a
				// frame it goes inside; over the start or end of any layer, before or after it,
				// along the way its frame lays things out.
				// a layer placed by its offsets is carried to a new place, not moved among the others
				let press: Press | null = null
				const snapsOf = (layer: Element) => snapsIn(node, layer)
				/**
				 * What a press carries: the element of the stage's `data-selected`, the page having picked
				 * on the press (it draws what its update picked in a microtask, before any later pointer
				 * event), and where that one was placed as pressed. Read once for a press.
				 */
				const carrying = (held: Press): Carry | null => {
					if (held.carried === undefined) {
						// a design that is only looked at gives nothing to carry
						const id = node.hasAttribute("data-archived")
							? null
							: node.getAttribute("data-selected")
						const drawn =
							id === null
								? null
								: node.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(id)}"]`)
						const from = onCanvasAt(drawn) ?? placedAt(drawn)
						held.carried =
							drawn === null || id === null
								? null
								: {
										id,
										// a frame on the canvas itself is carried too: the canvas stacks nothing
										from,
										// (a frame on the canvas meets only the guides dragged out of the rulers)
										snap: from === null ? null : snapsOf(drawn),
										over: frameUnder({ clientX: held.x, clientY: held.y }, drawn),
									}
					}
					return held.carried ?? null
				}
				let guided = "[]"
				const guide = (lines: ReadonlyArray<Guide>) => {
					const said = JSON.stringify(lines)
					if (said !== guided) {
						guided = said
						offer(StageMessage.Guided({ lines }))
					}
				}
				// the gaps as wide as one beside the layer carried, shown as distances are
				let spacing = "[]"
				const spaced = (lines: ReadonlyArray<Measure>) => {
					const said = JSON.stringify(lines)
					if (said !== spacing) {
						spacing = said
						offer(StageMessage.Measuring({ lines }))
					}
				}
				const moved = (
					event: Pulled,
					phase: "start" | "move" | "end",
					carry: Carry,
					pressed: { readonly x: number; readonly y: number },
				) => {
					if (carry.from === null) {
						return
					}
					const dx = event.clientX - pressed.x
					const dy = event.clientY - pressed.y
					carried = event
					// ⌘ carries it freely, without snapping; alt carries a copy of it
					const snap =
						carry.snap === null || event.metaKey || event.ctrlKey
							? null
							: carriedTo(
									{ ...carry.snap.box, x: carry.snap.box.x + dx, y: carry.snap.box.y + dy },
									carry.snap,
									Number(node.getAttribute("data-zoom") ?? "1") || 1,
								)
					guide(phase === "end" || snap === null ? [] : snap.guides)
					spaced(phase === "end" || snap === null ? [] : snap.gaps)
					const into = event.altKey ? null : entered(event, carry)
					showMark(phase === "end" ? null : (into?.mark ?? null))
					offer(
						StageMessage.MovedLayer({
							layer: carry.id,
							phase,
							dx: dx + (snap?.dx ?? 0),
							dy: dy + (snap?.dy ?? 0),
							from: carry.from,
							copy: event.altKey,
							into: into?.into ?? null,
						}),
					)
				}
				const drawnAs = (layer: string) => {
					const found = node.querySelector(
						`[data-plane] [data-kind][data-layer="${CSS.escape(layer)}"]`,
					)
					return found !== null && isHtml(found) ? found : null
				}
				// The other frame a layer is carried over, and the mark of where it goes in it. The frame
				// that was under it when it was pressed is not another: a badge over a card, moved a
				// little, stays over it
				const entered = (event: Pulled, carry: Carry) => {
					const layer = drawnAs(carry.id)
					const home = layer?.parentElement?.closest<HTMLElement>("[data-kind][data-layer]") ?? null
					const frame = home === null ? null : frameUnder(event, layer)
					if (home === null || frame === null || frame === home || frame === carry.over) {
						return null
					}
					const slot = deepKey(event) ? null : slotIn(frame, { x: event.clientX, y: event.clientY })
					return { into: intoOf(home, frame, slot), mark: markOf(frame, slot) }
				}
				const markOf = (frame: Element, slot: Slot | null) =>
					slotMark(frame, slot ?? { beside: null, where: "after" }, node.getBoundingClientRect())
				// The frame a layer in a flow is put in at an absolute position, let go here
				const freeing = (event: Pulled, carry: Carry) => {
					if (event.altKey) {
						return null
					}
					const layer = drawnAs(carry.id)
					const frame = frameUnder(event, layer)
					return layer === null ||
						frame === null ||
						layer.parentElement?.closest("[data-layer]") === null ||
						!(deepKey(event) || isFreeform(frame))
						? null
						: { layer, frame }
				}
				/** where a layer is carried to now, for a key pressed or let go with the pointer still */
				let carried: Pulled | null = null
				const onHeldKey = (event: KeyboardEvent) => {
					if (press?.far === true && carried !== null && MODIFIERS.has(event.key)) {
						const carry = carrying(press)
						if (carry !== null) {
							moved(withKeys(carried, event), "move", carry, press)
						}
					}
				}
				let marked = "null"
				const showMark = (box: Box | null) => {
					const said = JSON.stringify(box)
					if (said !== marked) {
						marked = said
						offer(StageMessage.DraggedOver({ mark: box }))
					}
				}
				let sweep: {
					x: number
					y: number
					far: boolean
					home: SweepHome
					/** what was pressed, picked if the pointer is let go in place; none when it already is */
					tap?: { readonly layer: string | null }
				} | null = null
				const swept = (
					event: PointerEvent,
					held: { readonly x: number; readonly y: number; readonly home: SweepHome },
				) => {
					const stage = node.getBoundingClientRect()
					const left = Math.min(held.x, event.clientX)
					const top = Math.min(held.y, event.clientY)
					const right = Math.max(held.x, event.clientX)
					const bottom = Math.max(held.y, event.clientY)
					const layers = sweepable(node, held.home).flatMap((each) =>
						encloses({ left, top, right, bottom }, each.getBoundingClientRect())
							? (each.getAttribute("data-layer") ?? [])
							: [],
					)
					return {
						box: {
							x: Math.round(left - stage.left),
							y: Math.round(top - stage.top),
							width: Math.round(right - left),
							height: Math.round(bottom - top),
						},
						layers,
					}
				}
				const aim = (event: PointerEvent, carried: string) => {
					const hit = document
						.elementFromPoint(event.clientX, event.clientY)
						?.closest("[data-plane] [data-kind][data-layer]:not([data-locked])")
					const over = hit?.getAttribute("data-layer")
					if (hit === null || hit === undefined || over === null || over === undefined) {
						return null
					}
					const rect = hit.getBoundingClientRect()
					const holder = hit.parentElement
					const flow = holder === null ? "" : getComputedStyle(holder)
					const across =
						flow !== "" && flow.display.includes("flex") && flow.flexDirection.startsWith("row")
					const part = across
						? (event.clientX - rect.left) / Math.max(1, rect.width)
						: (event.clientY - rect.top) / Math.max(1, rect.height)
					const frame = hit.getAttribute("data-kind") === "frame"
					const where = aimedWhere({
						frame,
						part,
						holds: hit.querySelector(`[data-layer="${CSS.escape(carried)}"]`) !== null,
					})
					const stage = node.getBoundingClientRect()
					const x = Math.round(rect.left - stage.left)
					const y = Math.round(rect.top - stage.top)
					const mark =
						where === "inside"
							? { x, y, width: Math.round(rect.width), height: Math.round(rect.height) }
							: across
								? {
										x: where === "before" ? x - 1 : x + Math.round(rect.width) - 1,
										y,
										width: 2,
										height: Math.round(rect.height),
									}
								: {
										x,
										y: where === "before" ? y - 1 : y + Math.round(rect.height) - 1,
										width: Math.round(rect.width),
										height: 2,
									}
					return { over, where, mark }
				}
				const onDrag = (event: PointerEvent) => {
					if (fingers.size >= 2) {
						const was = pair()
						if (fingers.has(event.pointerId)) {
							fingers.set(event.pointerId, placeOf(event))
						}
						const now = pair()
						if (was !== null && now !== null) {
							offer(StageMessage.Pinched(pinchBetween(was, now)))
						}
						return
					}
					if (panning !== null) {
						// carried as the wheel would scroll it, folded into one move a frame
						wheel.zoom = false
						wheel.dx -= event.clientX - panning.x
						wheel.dy -= event.clientY - panning.y
						panning = { x: event.clientX, y: event.clientY }
						if (frame === 0) {
							frame = requestAnimationFrame(flush)
						}
						return
					}
					if (sweep !== null) {
						if (
							!sweep.far &&
							Math.hypot(event.clientX - sweep.x, event.clientY - sweep.y) < DRAG_START
						) {
							return
						}
						sweep.far = true
						offer(StageMessage.Marquee({ box: swept(event, sweep).box }))
						// a shape dragged out in a frame that lays its layers out: where it will go
						if (node.hasAttribute("data-armed")) {
							const frame =
								document
									.elementFromPoint(sweep.x, sweep.y)
									?.closest('[data-plane] [data-kind="frame"][data-layer]:not([data-locked])') ??
								null
							const slot = frame === null ? null : slotIn(frame, middleOf(event, sweep))
							showMark(
								frame === null || slot === null
									? null
									: slotMark(frame, slot, node.getBoundingClientRect()),
							)
						}
						return
					}
					if (press === null) {
						return
					}
					if (
						!press.far &&
						Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START
					) {
						return
					}
					const starting = !press.far
					const carry = carrying(press)
					// the page picked nothing on the press that is drawn: nothing is carried
					if (carry === null) {
						return
					}
					press.far = true
					if (carry.from !== null) {
						moved(event, starting ? "start" : "move", carry, press)
						return
					}
					const free = freeing(event, carry)
					if (free !== null) {
						showMark(markOf(free.frame, null))
						return
					}
					// to where it lands when it is let go: nothing of the following is kept.
					offer(
						StageMessage.MovedLayer({
							layer: carry.id,
							phase: starting ? "start" : "move",
							dx: event.clientX - press.x,
							dy: event.clientY - press.y,
						}),
					)
					const aimed = aim(event, carry.id)
					if (aimed === null || aimed.over === carry.id) {
						// over itself: where it would land among its own frame's layers
						const drawn = drawnAs(carry.id)
						const home =
							drawn?.parentElement?.closest<HTMLElement>("[data-kind='frame'][data-layer]") ?? null
						const slot =
							drawn === null || home === null
								? null
								: slotIn(home, { x: event.clientX, y: event.clientY }, drawn)
						showMark(drawn === null || home === null || slot === null ? null : markOf(home, slot))
						return
					}
					showMark(aimed.mark)
				}
				const onUp = (event: PointerEvent) => {
					// said once the press is over: the press itself takes the caret to the canvas, and the
					// box that opens for the comment needs it
					if (commented !== null) {
						offer(StageMessage.CommentedAt(commented))
						commented = null
						return
					}
					if (panning !== null) {
						panning = null
						held.shown()
						return
					}
					const sweeping = sweep
					sweep = null
					if (sweeping !== null && node.hasAttribute("data-armed")) {
						if (node.getAttribute("data-armed") === "text") {
							ahead.putDown()
						}
						const stage = node.getBoundingClientRect()
						showMark(null)
						if (sweeping.far) {
							offer(StageMessage.Marquee({ box: null }))
						}
						offer(
							StageMessage.Drew({
								box: sweeping.far
									? swept(event, sweeping).box
									: {
											x: Math.round(sweeping.x - stage.left),
											y: Math.round(sweeping.y - stage.top),
											width: 0,
											height: 0,
										},
								over:
									document
										.elementFromPoint(sweeping.x, sweeping.y)
										?.closest("[data-plane] [data-layer]:not([data-locked])")
										?.getAttribute("data-layer") ?? null,
								homes: homesOf(
									document
										.elementFromPoint(sweeping.x, sweeping.y)
										?.closest("[data-plane] [data-kind][data-layer]:not([data-locked])"),
									stage,
									sweeping.far ? middleOf(event, sweeping) : sweeping,
								),
							}),
						)
						return
					}
					if (sweeping?.far === true) {
						offer(StageMessage.Marquee({ box: null }))
						offer(
							StageMessage.Marqueed({
								layers: [...swept(event, sweeping).layers],
								adds: event.shiftKey,
							}),
						)
						return
					}
					if (sweeping?.tap !== undefined) {
						const { layer } = sweeping.tap
						offer(StageMessage.PressedLayer({ layer, shift: event.shiftKey }))
						if (layer !== null && !event.shiftKey) {
							offer(StageMessage.TappedLayer({ layer }))
						}
						return
					}
					const was = press
					press = null
					carried = null
					// nothing was pressed
					if (was === null) {
						return
					}
					const carry = carrying(was)
					// pressed and let go in place: that layer alone, if it was one of several
					if (!was.far || carry === null) {
						offer(
							StageMessage.TappedLayer({
								layer: carry?.id ?? was.hit?.getAttribute("data-layer") ?? "",
							}),
						)
						return
					}
					if (carry.from !== null) {
						moved(event, "end", carry, was)
						carried = null
						return
					}
					showMark(null)
					// the following comes home before anything is kept of where it landed
					offer(StageMessage.MovedLayer({ layer: carry.id, phase: "end", dx: 0, dy: 0 }))
					const free = freeing(event, carry)
					const spot =
						free === null
							? null
							: freedAt(free.layer, free.frame, {
									x: event.clientX - was.x,
									y: event.clientY - was.y,
								})
					if (free !== null && spot !== null) {
						offer(StageMessage.Freed({ frame: free.frame.getAttribute("data-layer") ?? "", spot }))
						return
					}
					const aimed = aim(event, carry.id)
					// over another layer it goes where the pointer says; over itself, where its mark
					// said it would land among its own frame's layers
					const drawn = drawnAs(carry.id)
					const home =
						drawn?.parentElement?.closest<HTMLElement>("[data-kind='frame'][data-layer]") ?? null
					let landed: Slot | null = null
					if (aimed === null || aimed.over === carry.id) {
						if (drawn !== null && home !== null) {
							landed = slotIn(home, { x: event.clientX, y: event.clientY }, drawn)
						}
					}
					const over = landed !== null ? landed.beside : (aimed?.over ?? null)
					const where = landed !== null ? landed.where : (aimed?.where ?? "inside")
					const copy = event.altKey
					if (!copy) {
						offer(StageMessage.LetGo({ layer: carry.id, over, where }))
					}
					// let go over itself, a layer stays and a copy of it goes after it
					if (over !== null && (copy || over !== carry.id)) {
						offer(StageMessage.DroppedLayer({ layer: carry.id, over, where, copy }))
					}
				}
				// A carry given up: Escape, or the browser took the pointer. Nothing is dropped and
				// nothing is said of where it was let go, so nothing is kept.
				const onTaken = () => {
					commented = null
					if (panning !== null) {
						panning = null
						held.shown()
						return
					}
					if (sweep?.far === true) {
						showMark(null)
						offer(StageMessage.Marquee({ box: null }))
					}
					sweep = null
					const was = press
					press = null
					carried = null
					if (was?.far === true) {
						showMark(null)
						guide([])
						spaced([])
						offer(StageMessage.GaveUp())
					}
				}
				const onEscape = (event: KeyboardEvent) => {
					if (event.key === "Escape" && (press?.far === true || sweep?.far === true)) {
						// this Escape ends the carry, or the box being dragged out, and nothing else
						event.stopPropagation()
						onTaken()
					}
				}
				window.addEventListener("pointermove", onDrag)
				window.addEventListener("keydown", onHeldKey)
				window.addEventListener("keyup", onHeldKey)
				window.addEventListener("pointerup", onUp)
				window.addEventListener("pointercancel", onTaken)
				window.addEventListener("pointerup", onLift)
				window.addEventListener("pointercancel", onLift)
				window.addEventListener("keydown", onEscape, true)
				// Where the selected layer is: read again whenever the plane is drawn again, the
				// stage changes size or a picture or font arrives, and said only when it moved.
				let last = ""
				let lastComputed = "{}"
				let lastView = ""
				let lastPins = ""
				let lastAlso = ""
				let lastSpots = "[[],null]"
				let lastLone = ""
				let lastGuided = ""
				let lastLed = ""
				let measuring = 0
				const measure = () => {
					measuring = 0
					const id = node.getAttribute("data-selected")
					const element =
						id === null ? null : node.querySelector(`[data-kind][data-layer="${CSS.escape(id)}"]`)
					const stage = node.getBoundingClientRect()
					const rect = element?.getBoundingClientRect()
					const box =
						rect === undefined
							? null
							: {
									x: Math.round(rect.left - stage.left),
									y: Math.round(rect.top - stage.top),
									width: rect.width,
									height: rect.height,
								}
					const lie = element === null || element === undefined ? null : lieOf(node, element)
					const said = JSON.stringify([box, lie])
					if (said !== last) {
						last = said
						offer(StageMessage.Measured({ box, lie }))
					}
					const values =
						element === null || element === undefined ? {} : computedOf(getComputedStyle(element))
					const computed = JSON.stringify(values)
					if (computed !== lastComputed) {
						lastComputed = computed
						offer(StageMessage.Computed({ values }))
					}
					const boxes = (node.getAttribute("data-also") ?? "")
						.split(" ")
						.filter((each) => each !== "")
						.flatMap((each) => {
							const held = node
								.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(each)}"]`)
								?.getBoundingClientRect()
							return held === undefined
								? []
								: [
										{
											layer: each,
											box: {
												x: Math.round(held.left - stage.left),
												y: Math.round(held.top - stage.top),
												width: Math.round(held.width),
												height: Math.round(held.height),
											},
										},
									]
						})
					/** Where the layer an attribute of the stage names is drawn, in the stage's own pixels. */
					const boxNamed = (attribute: string) => {
						const named = node.getAttribute(attribute)
						const rect =
							named === null
								? undefined
								: node
										.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(named)}"]`)
										?.getBoundingClientRect()
						return rect === undefined
							? null
							: {
									x: Math.round(rect.left - stage.left),
									y: Math.round(rect.top - stage.top),
									width: Math.round(rect.width),
									height: Math.round(rect.height),
								}
					}
					// the page's only frame, read where it is drawn while nothing is picked: what a save
					// of the page is sized by (KIR-252)
					const lone = boxNamed("data-lone")
					const loneSaid = JSON.stringify(lone)
					if (loneSaid !== lastLone) {
						lastLone = loneSaid
						offer(StageMessage.MeasuredLone({ box: lone }))
					}
					const guideBox = boxNamed("data-guided")
					const guidedSaid = JSON.stringify(guideBox)
					if (guidedSaid !== lastGuided) {
						lastGuided = guidedSaid
						offer(StageMessage.MeasuredGuided({ box: guideBox }))
					}
					// the frame a followed bot is in, each time it is another or is drawn elsewhere
					const ledFrame = node.getAttribute("data-led")
					const ledBox = boxNamed("data-led")
					const ledSaid = JSON.stringify([ledFrame, ledBox])
					if (ledSaid !== lastLed) {
						lastLed = ledSaid
						if (ledFrame !== null && ledBox !== null) {
							offer(StageMessage.MeasuredLed({ frame: ledFrame, box: ledBox }))
						}
					}
					const spots = [id, ...boxes.map((each) => each.layer)].flatMap((each) => {
						const held =
							each === null
								? null
								: node.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(each)}"]`)
						const spot = held !== null && isHtml(held) ? (spotOf(held) ?? spotOnPage(held)) : null
						return spot === null ? [] : [spot]
					})
					const picked = element ?? null
					const inFrame =
						picked !== null && isHtml(picked) && picked.getAttribute("data-kind") === "frame"
							? holdingOf(picked)
							: null
					const spotsSaid = JSON.stringify([spots, inFrame])
					if (spotsSaid !== lastSpots) {
						lastSpots = spotsSaid
						offer(StageMessage.MeasuredSpots({ spots, held: inFrame }))
					}
					const alsoSaid = JSON.stringify(boxes)
					if (alsoSaid !== lastAlso) {
						lastAlso = alsoSaid
						offer(StageMessage.MeasuredAlso({ boxes }))
					}
					const pins = (node.getAttribute("data-talked") ?? "")
						.split(" ")
						.filter((each) => each !== "")
						.flatMap((each) => {
							const held = node
								.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(each)}"]`)
								?.getBoundingClientRect()
							return held === undefined
								? []
								: [
										{
											layer: each,
											x: Math.round(held.right - stage.left),
											y: Math.round(held.top - stage.top),
										},
									]
						})
					const pinned = JSON.stringify(pins)
					if (pinned !== lastPins) {
						lastPins = pinned
						offer(StageMessage.Pinned({ pins }))
					}
					// a frame put somewhere is out of the plane's own box, so each is measured by itself
					const boards = [
						...node.querySelectorAll("[data-plane] > * > [data-kind][data-layer]"),
					].flatMap((each) => {
						const { left, top, width, height } = each.getBoundingClientRect()
						return width === 0
							? []
							: [
									{
										x: Math.round(left - stage.left),
										y: Math.round(top - stage.top),
										width: Math.round(width),
										height: Math.round(height),
									},
								]
					})
					const viewed = {
						width: Math.round(stage.width),
						height: Math.round(stage.height),
						all: boards.length === 0 ? null : boxAround(boards),
						first: boards[0] ?? null,
					}
					const seen = JSON.stringify(viewed)
					if (seen !== lastView) {
						lastView = seen
						offer(StageMessage.Viewed(viewed))
					}
				}
				const soon = () => {
					if (measuring === 0) {
						measuring = requestAnimationFrame(measure)
					}
				}
				// the canvas hears its keys from the start, unless a field or a button has them
				if (document.activeElement === null || document.activeElement === document.body) {
					node.focus({ preventScroll: true })
				}
				// The marquee floats above the plane. Moving it cannot change the bounds of a layer.
				const marqueeOnly = ({ type, target, addedNodes, removedNodes }: MutationRecord) =>
					type === "childList" && target === node
						? [...addedNodes, ...removedNodes].every(isMarquee)
						: type === "attributes" && target.parentElement === node && isMarquee(target)
				const drawn = new MutationObserver((changes) => {
					if (!changes.every(marqueeOnly)) {
						soon()
					}
				})
				drawn.observe(node, {
					attributes: true,
					childList: true,
					characterData: true,
					subtree: true,
				})
				const sized = new ResizeObserver(soon)
				sized.observe(node)
				// Where the pointer is, said at most every POINT_GAP: the last place always gets said.
				let at: { readonly x: number; readonly y: number } | null = null
				let over: string | null = null
				let saying = 0
				const say = () => {
					saying = 0
					offer(StageMessage.MovedPointer({ at, over }))
				}
				// With alt held, the distances from the selected layer to the one under the pointer.
				let gauged = "[]"
				const gauge = (lines: ReadonlyArray<Measure>) => {
					const said = JSON.stringify(lines)
					if (said !== gauged) {
						gauged = said
						offer(StageMessage.Measuring({ lines }))
					}
				}
				/** where the pointer was last, for alt pressed with it held still */
				let rested: PointerEvent | null = null
				const gauging = (event: PointerEvent, alt = event.altKey) => {
					const picked = node.getAttribute("data-selected")
					const from =
						picked === null
							? null
							: node.querySelector(`[data-plane] [data-layer="${CSS.escape(picked)}"]`)
					const under = document
						.elementFromPoint(event.clientX, event.clientY)
						?.closest("[data-plane] [data-kind][data-layer]")
					// over nothing, or over itself: how far it is from each edge of its frame
					const over =
						under === null || under === undefined || under === from
							? from?.parentElement?.closest("[data-plane] [data-kind][data-layer]")
							: under
					if (
						!alt ||
						// with the button down, alt carries a copy instead
						event.buttons !== 0 ||
						from === null ||
						over === null ||
						over === undefined
					) {
						return gauge([])
					}
					const stage = node.getBoundingClientRect()
					const boxOf = (element: Element) => {
						const rect = element.getBoundingClientRect()
						return {
							x: rect.left - stage.left,
							y: rect.top - stage.top,
							width: rect.width,
							height: rect.height,
						}
					}
					const zoom = Number(node.getAttribute("data-zoom") ?? "1") || 1
					gauge(distances(boxOf(from), boxOf(over), zoom))
				}
				// alt pressed or let go: the distances come and go with it, the pointer moved or not
				const onAltDown = (event: KeyboardEvent) => {
					if (event.key === "Alt" && rested !== null) {
						gauging(rested, true)
					}
				}
				const onAltUp = (event: KeyboardEvent) => {
					if (event.key === "Alt") {
						gauge([])
					}
				}
				// the layer a press would pick, said as it changes: while nothing is carried, and no
				// tool or pen is in hand. A finger points at nothing until it presses
				let hovered: string | null = null
				const hover = (layer: string | null) => {
					if (layer !== hovered) {
						hovered = layer
						offer(StageMessage.Hovered({ layer }))
					}
				}
				const hovering = (event: PointerEvent) => {
					const under = document.elementFromPoint(event.clientX, event.clientY)
					hover(
						event.buttons !== 0 ||
							event.pointerType === "touch" ||
							node.hasAttribute("data-armed") ||
							node.hasAttribute("data-panning") ||
							(under?.closest("[contenteditable]") ?? null) !== null
							? null
							: pressed(
									layersUnder(under),
									pickedOn(node),
									deeply(event) || node.hasAttribute("data-commenting"),
								),
					)
				}
				const onMove = (event: PointerEvent) => {
					const rect = node.getBoundingClientRect()
					rested = event
					gauging(event)
					hovering(event)
					at = { x: Math.round(event.clientX - rect.left), y: Math.round(event.clientY - rect.top) }
					over =
						document
							.elementFromPoint(event.clientX, event.clientY)
							?.closest("[data-plane] [data-kind='frame'][data-layer]")
							?.getAttribute("data-layer") ?? null
					if (saying === 0) {
						saying = window.setTimeout(say, POINT_GAP)
					}
				}
				const onLeave = () => {
					rested = null
					gauge([])
					hover(null)
					at = null
					over = null
					if (saying === 0) {
						saying = window.setTimeout(say, POINT_GAP)
					}
				}
				node.addEventListener("pointermove", onMove)
				window.addEventListener("keydown", onAltDown)
				window.addEventListener("keyup", onAltUp)
				node.addEventListener("pointerleave", onLeave)
				node.addEventListener("load", soon, true)
				const fonts = node.ownerDocument.fonts
				fonts.addEventListener("loadingdone", soon)
				node.addEventListener("wheel", onWheel, { passive: false })
				node.addEventListener("paste", onPaste)
				node.addEventListener("contextmenu", onContext)
				node.addEventListener("dragover", onFilesOver)
				node.addEventListener("drop", onFilesDropped)
				node.addEventListener("copy", onCopy)
				node.addEventListener("cut", onCopy)
				node.addEventListener("keydown", onKey)
				const letGo = held.listen()
				node.addEventListener("pointerdown", onDown)
				node.addEventListener("dblclick", onDouble)
				node.addEventListener("gesturestart", onGesture)
				// told of on the box scrolled alone: heard here on its way down to it
				node.addEventListener("scroll", onScrolled, true)
				return () => {
					cancelAnimationFrame(frame)
					cancelAnimationFrame(measuring)
					drawn.disconnect()
					sized.disconnect()
					window.clearTimeout(saying)
					window.removeEventListener("pointermove", onDrag)
					window.removeEventListener("keydown", onHeldKey)
					window.removeEventListener("keyup", onHeldKey)
					window.removeEventListener("pointerup", onUp)
					window.removeEventListener("pointercancel", onTaken)
					window.removeEventListener("pointerup", onLift)
					window.removeEventListener("pointercancel", onLift)
					window.removeEventListener("keydown", onEscape, true)
					node.removeEventListener("pointermove", onMove)
					window.removeEventListener("keydown", onAltDown)
					window.removeEventListener("keyup", onAltUp)
					node.removeEventListener("pointerleave", onLeave)
					node.removeEventListener("load", soon, true)
					fonts.removeEventListener("loadingdone", soon)
					node.removeEventListener("wheel", onWheel)
					node.removeEventListener("paste", onPaste)
					node.removeEventListener("contextmenu", onContext)
					node.removeEventListener("dragover", onFilesOver)
					node.removeEventListener("drop", onFilesDropped)
					node.removeEventListener("copy", onCopy)
					node.removeEventListener("cut", onCopy)
					node.removeEventListener("keydown", onKey)
					letGo()
					ahead.stop()
					node.removeEventListener("pointerdown", onDown)
					node.removeEventListener("dblclick", onDouble)
					node.removeEventListener("gesturestart", onGesture)
					node.removeEventListener("scroll", onScrolled, true)
				}
			}),
			(stop) => Effect.sync(stop),
		).pipe(Effect.andThen(Effect.never))
	}),
)
