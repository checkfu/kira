import { Mount } from "effect/ui"
import { Effect, Queue, Stream } from "effect"
import { color, elevation, motion } from "./tokens.stylex.ts"
import { isElement, isHtmlElement } from "./Nodes.ts"

// Drag items within and between lists, by pointer. The item lifts into a copy that follows the
// pointer 1:1, its neighbours slide apart to show where it will land, and on release the copy settles
// into the item's new place once the owner has drawn it there. A mouse drags after a few pixels; a
// finger rests on the item for a moment first, so a swipe still scrolls. Escape puts it back.
//
// Mark the markup and the mount does the rest; the component only hears `start`, `drop` and
// `cancel`, and stays the source of truth for order:
// - `data-drag-zone="<id>"` on each place an item can land (a column, a section)
// - `data-drag-list` on the element inside a zone that holds its items, when it scrolls
// - `data-drag-item="<id>"` on each item; add `data-drag-fixed` to one that can't be picked up
// - `data-drag-unordered` on a zone whose order the owner decides, so nothing makes room in it
// - `data-drag-sorted` on a zone that sorts what comes in from another zone (a board sorted by
//   priority): nothing makes room and the drop says `sorted`. With `data-drag-sorted="hold"`, holding
//   mod (⌘ or Ctrl) lets the person place it after all. The owner hears `sorted` as the pointer
//   enters or leaves such a zone, or the key changes, to draw its own hint.
// - `data-drag-scope="<id>"` on items that move only among themselves (rows of one group)
// - `data-drag-into="<id>"` on something an item drops onto rather than among, like a tree's row
//   (before it, inside it or after it, by where on it the pointer is). The owner hears `over`, `leave`
//   and `dropOn` with the pointer's height on it, and draws its own mark; nothing makes room.
// A zone with the pointer over it carries `data-drag-over` for its own highlight.
// - `data-drag-outer-scroll` on the element the mount is on, when its lists scroll with something
//   around it (a sidebar in the app's scrolling pane): holding at that scroller's edge scrolls it too

export type DragSortEvent =
	| { readonly phase: "start"; readonly item: string }
	/** `sorted` when the zone put it in its own order (`data-drag-sorted`), not where it was let go */
	| {
			readonly phase: "drop"
			readonly item: string
			readonly zone: string
			readonly before: string | null
			readonly sorted?: boolean
	  }
	/** the zone now under the item that will sort it (null when none will) */
	| { readonly phase: "sorted"; readonly item: string; readonly zone: string | null }
	| { readonly phase: "cancel"; readonly item: string }
	/** the pointer is `y` down a drop target `height` tall */
	| {
			readonly phase: "over"
			readonly item: string
			readonly into: string
			readonly y: number
			readonly height: number
	  }
	| { readonly phase: "leave"; readonly item: string; readonly into: string }
	| {
			readonly phase: "dropOn"
			readonly item: string
			readonly into: string
			readonly y: number
			readonly height: number
	  }

/** The attributes that mark an item and a zone. */
export const dragSortAttrs = {
	item: (id: string, fixed = false, scope?: string) => ({
		"data-drag-item": id,
		"data-drag-fixed": fixed ? "" : undefined,
		"data-drag-scope": scope,
	}),
	zone: (id: string, ordered = true, sorted?: "fixed" | "hold") => ({
		"data-drag-zone": id,
		"data-drag-unordered": ordered ? undefined : "",
		"data-drag-sorted": sorted === undefined ? undefined : sorted === "hold" ? "hold" : "",
	}),
	list: { "data-drag-list": "" },
	into: (id: string) => ({ "data-drag-into": id }),
	outerScroll: { "data-drag-outer-scroll": "" },
} as const

/** how long a finger rests before it picks an item up, and how far it may wander meanwhile */
const HOLD_MS = 250
const HOLD_SLOP = 8
/** how far a mouse moves before a press becomes a drag */
const THRESHOLD = 4
/** the band at a scroller's edge that scrolls it, and the fastest it goes per frame */
const EDGE = 48
const SPEED = 18
/** how far under the pointer the copy of an item that drops onto targets hangs */
const HANG = 10
/** how far the copy follows the pointer past the edge of the area */
const ELASTIC = 0.2

const IGNORE =
	"button, input, textarea, select, [contenteditable=''], [contenteditable='true'], [data-drag-ignore]"

interface Measure {
	readonly offset: number
	readonly height: number
}

interface Target {
	readonly zone: HTMLElement
	readonly index: number | null
	/** the zone sorts the item itself */
	readonly sorted: boolean
}

/** a drop target under the pointer, and the pointer's height on it */
interface Into {
	readonly el: HTMLElement
	readonly id: string
	readonly y: number
	readonly height: number
}

const zoneOf = (el: Element) => el.closest<HTMLElement>("[data-drag-zone]")
const listOf = (zone: HTMLElement) => zone.querySelector<HTMLElement>("[data-drag-list]") ?? zone

const scrollerOf = (from: HTMLElement, stop: HTMLElement, axis: "x" | "y"): HTMLElement | null => {
	for (let el: HTMLElement | null = from; el !== null; el = el.parentElement) {
		const style = getComputedStyle(el)
		const overflow = axis === "y" ? style.overflowY : style.overflowX
		const room = axis === "y" ? el.scrollHeight > el.clientHeight : el.scrollWidth > el.clientWidth
		if (room && (overflow === "auto" || overflow === "scroll")) {
			return el
		}
		if (el === stop && axis === "y" && !stop.hasAttribute("data-drag-outer-scroll")) {
			return null
		}
	}
	return null
}

/** Runs `done` once `el`'s transition ends, at once when it has none (reduced motion). */
const afterTransition = (el: HTMLElement, done: () => void) => {
	const ms = Math.max(
		0,
		...getComputedStyle(el)
			.transitionDuration.split(",")
			.map((s) => Number.parseFloat(s) * 1000),
	)
	if (!(ms > 0)) {
		return done()
	}
	let finished = false
	const finish = (event?: Event) => {
		if (finished || (event !== undefined && event.target !== el)) {
			return
		}
		finished = true
		el.removeEventListener("transitionend", finish)
		clearTimeout(timer)
		done()
	}
	el.addEventListener("transitionend", finish)
	const timer = setTimeout(finish, ms + 60)
}

const slide = `translate ${motion.move} ${motion.easeOut}`
const glide = `transform ${motion.move} ${motion.easeOut}`

const nativeDrag = (event: DragEvent) => {
	const target = isElement(event.target) ? event.target : null
	if (target?.closest("[data-drag-item]") !== null) {
		event.preventDefault()
	}
}

// the click that ends a drag isn't a click on what's under it
const swallowClick = (click: MouseEvent) => {
	click.stopPropagation()
	click.preventDefault()
}

const scrollSpeed = (pos: number, lo: number, hi: number) =>
	pos < lo + EDGE
		? -SPEED * Math.min(1, (lo + EDGE - pos) / EDGE)
		: pos > hi - EDGE
			? SPEED * Math.min(1, (pos - hi + EDGE) / EDGE)
			: 0

const pastEdge = (v: number, lo: number, hi: number) =>
	v < lo ? lo - (lo - v) * ELASTIC : v > hi ? hi + (v - hi) * ELASTIC : v

const gapOf = (zone: HTMLElement) => {
	const gap = Number.parseFloat(getComputedStyle(listOf(zone)).rowGap)
	return Number.isFinite(gap) ? gap : 0
}

/**
 * The drag mount: put it on the element around every zone, and map its events to the component's
 * messages.
 */
export const dragSort = <M>(name: string, toMessage: (event: DragSortEvent) => M | undefined) =>
	Mount.makeStream(name, {}, (node: HTMLElement) =>
		Stream.callback<M>((queue) => {
			const emit = (event: DragSortEvent) => {
				const message = toMessage(event)
				if (message !== undefined) {
					Queue.offerUnsafe(queue, message)
				}
			}

			return Effect.acquireRelease(
				Effect.sync(() => {
					const doc = node.ownerDocument
					const view = doc.defaultView ?? window

					type Press = {
						id: number
						touch: boolean
						x: number
						y: number
						item: HTMLElement
						timer: number
					}
					let press: Press | null = null

					interface Drag {
						readonly pointer: number
						readonly id: string
						readonly source: HTMLElement
						readonly from: HTMLElement
						readonly clone: HTMLElement
						readonly box: DOMRect
						/** where the copy sits with no transform */
						readonly origin: { x: number; y: number }
						readonly grab: { x: number; y: number }
						x: number
						y: number
						target: Target | null
						into: Into | null
						/** mod is down: a sorted zone that allows it lets the item be placed */
						hold: boolean
						/** the sorted zone the owner last heard about */
						hinted: string | null
						/** what the pointer was last over, whose scroller the edges scroll */
						near: HTMLElement | null
						/** the scroller the edges last scrolled: a virtual list may drop the row that found it */
						down: HTMLElement | null
						/** whether the edges scrolled in the last frame */
						scrolled: boolean
						frame: number
						readonly measured: Map<HTMLElement, Measure>
						readonly shifted: Set<HTMLElement>
						readonly snapped: Array<[HTMLElement, string]>
					}
					let drag: Drag | null = null
					let settling: (() => void) | null = null

					/** the scope of the item being dragged: only items in it make room */
					let scope: string | null = null
					const itemsIn = (zone: HTMLElement) =>
						[...zone.querySelectorAll<HTMLElement>("[data-drag-item]")].filter(
							(el) =>
								zoneOf(el) === zone &&
								(scope === null || el.getAttribute("data-drag-scope") === scope),
						)

					/** an item's place in its list, measured before anything moved it */
					const measure = (d: Drag, el: HTMLElement, list: HTMLElement): Measure => {
						const known = d.measured.get(el)
						if (known !== undefined) {
							return known
						}
						const box = el.getBoundingClientRect()
						const m = { offset: box.top - list.getBoundingClientRect().top, height: box.height }
						d.measured.set(el, m)
						return m
					}

					const place = (d: Drag) => {
						// past the area's edge the copy follows the pointer only part of the way
						const area = node.getBoundingClientRect()
						const x = pastEdge(d.x, area.left, area.right) - d.grab.x
						const y = pastEdge(d.y, area.top, area.bottom) - d.grab.y
						d.clone.style.transform = `translate3d(${x - d.origin.x}px, ${y - d.origin.y}px, 0)`
						return y + d.box.height / 2
					}

					const shiftAll = (d: Drag, target: Target | null) => {
						const sourceGap = gapOf(d.from)
						const lift = d.box.height + sourceGap
						const next = new Map<HTMLElement, number>()
						const zones =
							target === null || target.zone === d.from ? [d.from] : [d.from, target.zone]
						for (const zone of zones) {
							const list = listOf(zone)
							const others = itemsIn(zone).filter((el) => el !== d.source)
							const after = zone === d.from ? itemsIn(zone).indexOf(d.source) : -1
							const room =
								target?.zone === zone && target.index !== null ? d.box.height + gapOf(zone) : 0
							others.forEach((el, k) => {
								measure(d, el, list)
								const shift =
									(after !== -1 && k >= after ? -lift : 0) +
									(room > 0 && k >= (target?.index ?? 0) ? room : 0)
								if (shift !== 0) {
									next.set(el, shift)
								}
							})
						}
						for (const el of d.shifted) {
							if (!next.has(el)) {
								el.style.translate = ""
							}
						}
						d.shifted.clear()
						for (const [el, shift] of next) {
							el.style.transition = slide
							el.style.translate = `0 ${shift}px`
							d.shifted.add(el)
						}
					}

					const targetAt = (d: Drag, middle: number): Target | null => {
						const zones = [...node.querySelectorAll<HTMLElement>("[data-drag-zone]")]
						const under = (z: HTMLElement) => {
							const r = z.getBoundingClientRect()
							return d.x >= r.left && d.x <= r.right && d.y >= r.top && d.y <= r.bottom
						}
						// zones may nest (a path inside a path): over both, the item's own is meant
						const over = zones.filter(under)
						const zone = over.find((z) => z === d.from) ?? over[0] ?? d.target?.zone
						if (zone === undefined) {
							return null
						}
						const sorting = zone !== d.from ? zone.getAttribute("data-drag-sorted") : null
						const sorted = sorting !== null && !(sorting === "hold" && d.hold)
						if (sorted || zone.hasAttribute("data-drag-unordered")) {
							return { zone, index: null, sorted }
						}
						const list = listOf(zone)
						const top = list.getBoundingClientRect().top
						const others = itemsIn(zone).filter((el) => el !== d.source)
						const after = zone === d.from ? itemsIn(zone).indexOf(d.source) : -1
						const lift = d.box.height + gapOf(d.from)
						// against the list as it would be without the dragged item
						let index = 0
						others.forEach((el, k) => {
							const m = measure(d, el, list)
							const at = top + m.offset - (after !== -1 && k >= after ? lift : 0)
							if (at + m.height / 2 < middle) {
								index = k + 1
							}
						})
						return { zone, index, sorted: false }
					}

					const edgeScroll = (d: Drag) => {
						let moved = false
						const zone = d.target?.zone ?? d.near ?? undefined
						const down =
							zone === undefined
								? null
								: zone.isConnected
									? scrollerOf(listOf(zone), node, "y")
									: d.down
						d.down = down
						if (down !== null) {
							const r = down.getBoundingClientRect()
							const by = scrollSpeed(d.y, r.top, r.bottom)
							if (by !== 0) {
								const before = down.scrollTop
								down.scrollTop += by
								moved ||= down.scrollTop !== before
							}
						}
						const across = scrollerOf(zone ?? d.from, node.parentElement ?? node, "x")
						if (across !== null) {
							const r = across.getBoundingClientRect()
							const by = scrollSpeed(d.x, r.left, r.right)
							if (by !== 0) {
								if (!d.snapped.some(([el]) => el === across)) {
									d.snapped.push([across, across.style.scrollSnapType])
									across.style.scrollSnapType = "none"
								}
								const before = across.scrollLeft
								across.scrollLeft += by
								moved ||= across.scrollLeft !== before
							}
						}
						return moved
					}

					const frame = () => {
						const d = drag
						if (d === null) {
							return
						}
						d.frame = view.requestAnimationFrame(frame)
						aim(d)
						// after looking: a virtual list draws the rows it scrolls to once it hears the scroll,
						// so a look right after scrolling finds nothing where those rows will be
						d.scrolled = edgeScroll(d)
					}

					/** Finds what the pointer is over in the frame the user sees. */
					const aim = (d: Drag) => {
						const middle = place(d)
						if (overInto(d)) {
							return
						}
						const target = targetAt(d, middle)
						hint(d, target)
						if (target?.zone === d.target?.zone && target?.index === d.target?.index) {
							return
						}
						d.target?.zone.removeAttribute("data-drag-over")
						target?.zone.setAttribute("data-drag-over", "")
						d.target = target
						if (target !== null) {
							d.near = target.zone
						}
						shiftAll(d, target)
					}

					/** Tells the owner which zone, if any, will sort the item, as that changes. */
					const hint = (d: Drag, target: Target | null) => {
						const zone =
							target?.sorted === true ? (target.zone.getAttribute("data-drag-zone") ?? "") : null
						if (zone === d.hinted) {
							return
						}
						d.hinted = zone
						emit({ phase: "sorted", item: d.id, zone })
					}

					/** Tracks the drop target under the pointer; true while there is one. */
					const overInto = (d: Drag) => {
						const under = doc.elementFromPoint(d.x, d.y)
						const hit = under?.closest<HTMLElement>("[data-drag-into]") ?? null
						const el = hit !== null && node.contains(hit) ? hit : null
						const was = d.into
						// rows just scrolled into view may not be drawn yet: until they are, the last row holds
						if (
							el === null &&
							was !== null &&
							d.scrolled &&
							under !== null &&
							node.contains(under)
						) {
							return true
						}
						if (el === null) {
							if (was !== null) {
								d.into = null
								emit({ phase: "leave", item: d.id, into: was.id })
							}
							return false
						}
						const box = el.getBoundingClientRect()
						const into: Into = {
							el,
							id: el.getAttribute("data-drag-into") ?? "",
							y: Math.round(d.y - box.top),
							height: Math.round(box.height),
						}
						if (was !== null && was.el === el && was.y === into.y && was.height === into.height) {
							return true
						}
						if (was !== null && was.el !== el) {
							emit({ phase: "leave", item: d.id, into: was.id })
						}
						d.into = into
						d.near = el
						if (d.target !== null) {
							d.target.zone.removeAttribute("data-drag-over")
							d.target = null
							shiftAll(d, null)
						}
						emit({ phase: "over", item: d.id, into: into.id, y: into.y, height: into.height })
						return true
					}

					const start = (p: Press, x: number, y: number) => {
						const source = p.item
						// an item outside every zone (a tree's row) drops only onto targets
						const from = zoneOf(source) ?? node
						const id = source.getAttribute("data-drag-item")
						if (id === null) {
							return
						}
						scope = source.getAttribute("data-drag-scope")
						view.getSelection()?.removeAllRanges()
						const box = source.getBoundingClientRect()
						const clone = source.cloneNode(true)
						if (!isHtmlElement(clone)) {
							return
						}
						clone.removeAttribute("data-drag-item")
						for (const el of [clone, ...clone.querySelectorAll("[id]")]) {
							el.removeAttribute("id")
						}
						clone.setAttribute("aria-hidden", "true")
						clone.inert = true
						const look = getComputedStyle(source)
						const radius = look.borderRadius
						// a see-through row lifts on the page's own surface
						const clear =
							look.backgroundColor === "transparent" || look.backgroundColor === "rgba(0, 0, 0, 0)"
						Object.assign(clone.style, {
							position: "fixed",
							left: "0px",
							top: "0px",
							margin: "0px",
							boxSizing: "border-box",
							width: `${box.width}px`,
							height: `${box.height}px`,
							zIndex: "1000",
							pointerEvents: "none",
							willChange: "transform",
							transition: "none",
							translate: "",
							opacity: "1",
							borderRadius: radius,
							boxShadow: elevation.menu,
							...(clear ? { backgroundColor: color.overlay } : {}),
							cursor: "grabbing",
						})
						node.append(clone)
						const at = clone.getBoundingClientRect()
						source.style.transition = "none"
						source.style.opacity = "0"
						try {
							node.setPointerCapture(p.id)
						} catch {
							// the pointer already went away; the next event ends the drag
						}
						node.style.cursor = "grabbing"
						drag = {
							pointer: p.id,
							id,
							source,
							from,
							clone,
							box,
							origin: { x: at.left, y: at.top },
							// one that drops onto targets hangs under the pointer, so the target's mark is seen
							grab: { x: p.x - box.left, y: zoneOf(source) === null ? -HANG : p.y - box.top },
							x,
							y,
							target: null,
							into: null,
							hold: false,
							hinted: null,
							near: null,
							down: null,
							scrolled: false,
							frame: 0,
							measured: new Map(),
							shifted: new Set(),
							snapped: [],
						}
						emit({ phase: "start", item: id })
						frame()
					}

					/** Puts everything back, the copy landing on the item where it now is. */
					const finish = (d: Drag, animate: boolean) => {
						view.cancelAnimationFrame(d.frame)
						d.target?.zone.removeAttribute("data-drag-over")
						for (const [el, value] of d.snapped) {
							el.style.scrollSnapType = value
						}
						node.style.cursor = ""
						for (const el of d.shifted) {
							if (!animate) {
								el.style.transition = "none"
							}
							el.style.translate = ""
						}
						if (!animate) {
							void node.offsetHeight
						}
						const landed =
							node.querySelector<HTMLElement>(`[data-drag-item="${CSS.escape(d.id)}"]`) ?? null
						if (landed !== d.source) {
							d.source.style.opacity = ""
							d.source.style.transition = ""
						}
						const done = () => {
							d.clone.remove()
							if (landed !== null) {
								landed.style.opacity = ""
								landed.style.transition = ""
							}
							for (const el of d.shifted) {
								el.style.transition = ""
							}
							d.shifted.clear()
							settling = null
						}
						settling = done
						if (landed === null) {
							d.clone.style.transition = `opacity ${motion.exit} ${motion.easeOut}`
							d.clone.style.opacity = "0"
							return afterTransition(d.clone, done)
						}
						landed.style.transition = "none"
						landed.style.opacity = "0"
						// its list may have kept its scroll on the card that was first; bring the dropped one into view
						landed.scrollIntoView({ block: "nearest", inline: "nearest" })
						const to = landed.getBoundingClientRect()
						d.clone.style.transition = glide
						d.clone.style.transform = `translate3d(${to.left - d.origin.x}px, ${to.top - d.origin.y}px, 0)`
						afterTransition(d.clone, done)
					}

					const end = (cancelled: boolean) => {
						const d = drag
						if (d === null) {
							return
						}
						drag = null
						view.cancelAnimationFrame(d.frame)
						if (node.hasPointerCapture(d.pointer)) {
							node.releasePointerCapture(d.pointer)
						}
						node.addEventListener("click", swallowClick, { capture: true, once: true })
						view.setTimeout(
							() => node.removeEventListener("click", swallowClick, { capture: true }),
							0,
						)
						const into = d.into
						if (into !== null && !cancelled) {
							emit({ phase: "dropOn", item: d.id, into: into.id, y: into.y, height: into.height })
							return settleAfter(d)
						}
						const target = d.target
						const others =
							target === null ? [] : itemsIn(target.zone).filter((el) => el !== d.source)
						const sourceAt = itemsIn(d.from).indexOf(d.source)
						const stays =
							target === null ||
							(target.zone === d.from && (target.index === null || target.index === sourceAt))
						if (cancelled || stays) {
							emit({ phase: "cancel", item: d.id })
							return finish(d, true)
						}
						const before =
							target.index === null
								? null
								: (others[target.index]?.getAttribute("data-drag-item") ?? null)
						emit({
							phase: "drop",
							item: d.id,
							zone: target.zone.getAttribute("data-drag-zone") ?? "",
							before,
							...(target.sorted ? { sorted: true } : {}),
						})
						settleAfter(d)
					}

					/** Waits for the owner to draw the new order, then lands the copy there. */
					const settleAfter = (d: Drag) => {
						let waited = false
						const observer = new MutationObserver((records) => {
							if (records.every((r) => d.clone.contains(r.target))) {
								return
							}
							land()
						})
						const land = () => {
							if (waited) {
								return
							}
							waited = true
							observer.disconnect()
							view.clearTimeout(timer)
							finish(d, false)
						}
						observer.observe(node, {
							childList: true,
							subtree: true,
							attributes: true,
							attributeFilter: ["class"],
						})
						const timer = view.setTimeout(land, 300)
					}

					const clearPress = () => {
						if (press !== null) {
							view.clearTimeout(press.timer)
						}
						press = null
					}

					const down = (event: PointerEvent) => {
						if (drag !== null || settling !== null) {
							return
						}
						// a second finger is a pinch, not a drag
						if (press !== null) {
							return clearPress()
						}
						if (event.button !== 0 || !event.isPrimary) {
							return
						}
						const target = isElement(event.target) ? event.target : null
						const item = target?.closest<HTMLElement>("[data-drag-item]")
						if (
							item === null ||
							item === undefined ||
							!node.contains(item) ||
							item.hasAttribute("data-drag-fixed")
						) {
							return
						}
						const ignored = target?.closest(IGNORE)
						// a control inside the item keeps its press; an item that is itself a button drags, and so
						// does a control marked as a grip (`data-drag-grip`: a title that opens the item when pressed)
						if (
							ignored !== null &&
							ignored !== undefined &&
							ignored !== item &&
							item.contains(ignored) &&
							!ignored.hasAttribute("data-drag-grip")
						) {
							return
						}
						const touch = event.pointerType === "touch"
						const p: Press = {
							id: event.pointerId,
							touch,
							x: event.clientX,
							y: event.clientY,
							item,
							timer: 0,
						}
						if (touch) {
							p.timer = view.setTimeout(() => {
								if (press !== p) {
									return
								}
								press = null
								start(p, p.x, p.y)
							}, HOLD_MS)
						}
						press = p
					}

					const move = (event: PointerEvent) => {
						if (drag !== null) {
							if (event.pointerId !== drag.pointer) {
								return
							}
							drag.x = event.clientX
							drag.y = event.clientY
							drag.hold = event.metaKey || event.ctrlKey
							return
						}
						const p = press
						if (p === null || event.pointerId !== p.id) {
							return
						}
						const far = Math.hypot(event.clientX - p.x, event.clientY - p.y)
						if (p.touch) {
							// moving before the hold is a scroll
							if (far > HOLD_SLOP) {
								clearPress()
							}
							return
						}
						if (far < THRESHOLD) {
							return
						}
						press = null
						start(p, event.clientX, event.clientY)
					}

					const up = (event: PointerEvent) => {
						if (press?.id === event.pointerId) {
							clearPress()
						}
						if (drag !== null && event.pointerId === drag.pointer) {
							end(event.type === "pointercancel")
						}
					}

					const key = (event: KeyboardEvent) => {
						if (drag === null) {
							return
						}
						// the next frame looks again, with or without mod
						if (event.key === "Meta" || event.key === "Control") {
							drag.hold = event.type === "keydown"
						}
						if (event.key !== "Escape" || event.type !== "keydown") {
							return
						}
						event.preventDefault()
						event.stopPropagation()
						end(true)
					}

					// a finger that picked an item up moves it instead of the page; the listener has to
					// be there before the touch starts for the browser to let it hold the scroll back
					const touchMove = (event: TouchEvent) => {
						if (drag !== null && event.cancelable) {
							event.preventDefault()
						}
					}
					const menu = (event: Event) => {
						if (drag !== null || press?.touch === true) {
							event.preventDefault()
						}
					}
					const select = (event: Event) => {
						if (drag !== null || press !== null) {
							event.preventDefault()
						}
					}

					node.addEventListener("pointerdown", down)
					node.addEventListener("pointermove", move)
					node.addEventListener("pointerup", up)
					node.addEventListener("pointercancel", up)
					// a held item decides mid-touch to stop the scroll, which touch-action can't
					node.addEventListener("touchmove", touchMove, { passive: false })
					node.addEventListener("contextmenu", menu)
					node.addEventListener("dragstart", nativeDrag)
					doc.addEventListener("selectstart", select)
					doc.addEventListener("keydown", key, { capture: true })
					doc.addEventListener("keyup", key, { capture: true })
					return () => {
						clearPress()
						if (drag !== null) {
							view.cancelAnimationFrame(drag.frame)
							drag.clone.remove()
							drag.source.style.opacity = ""
							for (const el of drag.shifted) {
								el.style.translate = ""
							}
							drag = null
						}
						settling?.()
						node.removeEventListener("pointerdown", down)
						node.removeEventListener("pointermove", move)
						node.removeEventListener("pointerup", up)
						node.removeEventListener("pointercancel", up)
						node.removeEventListener("touchmove", touchMove)
						node.removeEventListener("contextmenu", menu)
						node.removeEventListener("dragstart", nativeDrag)
						doc.removeEventListener("selectstart", select)
						doc.removeEventListener("keydown", key, { capture: true })
						doc.removeEventListener("keyup", key, { capture: true })
					}
				}),
				(cleanup) => Effect.sync(cleanup),
			)
		}),
	)
