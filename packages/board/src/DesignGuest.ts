import type { Canvas, Layer } from "./Canvas.ts"
import { guestFaces, guestHtml, sharedDesign } from "./DesignShared.ts"
import { GUEST_MARK_HEADER } from "./PublicLinks.ts"
import { keysHidden } from "./GuestKeys.ts"
import type { Hidden } from "./GuestKeys.ts"
import { DRAWN_RULES, DRAWN_WORDS } from "./LookDocument.ts"

/**
 * The page a guest looks at a design on: its pages, to move about and zoom in, and its frames to
 * present. It is one page written whole, with one script of kira's own; nothing of the editor is in
 * it and it calls nothing of the workspace's. Each top layer stands in a tree of its own, so neither
 * its rules nor the page's reach the other.
 */

const escaped = (words: string): string =>
	words
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

const STYLE = `
:root { color-scheme: light dark; font: 13px/1.4 ui-sans-serif, system-ui, sans-serif; }
html, body { margin: 0; height: 100%; overflow: hidden; background: light-dark(#f4f4f5, #111113); color: light-dark(#18181b, #fafafa); }
body { display: flex; flex-direction: column; }
header { display: flex; align-items: center; gap: 4px; padding: 6px 12px; background: light-dark(#ffffff, #18181b); border-bottom: 1px solid light-dark(#e4e4e7, #27272a); }
h1 { font-size: 13px; font-weight: 600; margin: 0 8px 0 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 60px; flex: 0 1 auto; }
nav { display: flex; gap: 2px; overflow-x: auto; flex: 1 1 0; min-width: 0; }
button { font: inherit; color: inherit; background: none; border: 0; border-radius: 6px; padding: 6px 10px; white-space: nowrap; cursor: pointer; }
button:hover { background: light-dark(#f4f4f5, #27272a); }
button:focus-visible, main:focus-visible { outline: 2px solid light-dark(#4f46e5, #818cf8); outline-offset: -2px; }
button[aria-current=page] { background: light-dark(#e4e4e7, #3f3f46); }
button:disabled { opacity: .4; cursor: default; }
output { min-width: 44px; text-align: center; font-variant-numeric: tabular-nums; }
main { flex: 1; min-height: 0; position: relative; }
[hidden] { display: none !important; }
.page { position: absolute; inset: 0; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; }
.page.held { cursor: grabbing; }
.stage { position: absolute; left: 0; top: 0; display: flex; align-items: flex-start; gap: 80px; transform-origin: 0 0; }
.top { position: relative; flex-shrink: 0;  pointer-events: none; ${DRAWN_WORDS}; color-scheme: light; }
.empty { position: absolute; inset: 0; display: grid; place-items: center; color: light-dark(#71717a, #a1a1aa); }
.presenting .browse, body:not(.presenting) .present { display: none; }
#at { margin-inline-start: auto; }
.presenting .page { overflow: auto; touch-action: auto; user-select: auto; -webkit-user-select: auto; cursor: default; }
.presenting .stage { position: static; width: max-content; min-width: 100%; min-height: 100%; box-sizing: border-box; padding: 40px 16px; justify-content: center; transform: none !important; }
.presenting .top { display: none; }
.presenting .top.on { display: block; position: static !important; pointer-events: auto; }
@media (max-width: 600px) {
	header { flex-wrap: wrap; padding: 4px 8px; }
	header button { padding: 10px; }
	h1 { flex: 1 1 100%; margin: 4px; }
}
`

/** In each layer's own tree: at rest until it is presented, as the canvas shows it. */
const TOP_STYLE = `${DRAWN_RULES} :host { display: block; } :host(:not(.on)) * { animation: none !important; transition: none !important; } [data-link] { cursor: pointer; }`

/** How often an open page asks whether the design has changed, in milliseconds. */
const ASKS_EVERY = 60_000

/**
 * What the page runs. Where it stands is kept in the address's own fragment when it loads itself
 * again, which the server is never sent.
 */
const SCRIPT = `{
const all = (what, from = document) => [...from.querySelectorAll(what)]
const by = (id) => document.getElementById(id)
const pages = all(".page")
const buttons = all("nav button")
const cameras = pages.map(() => undefined)
let page = 0
let shown
const framesOf = (at) => all(".top", pages[at])
const clamp = (zoom) => Math.min(8, Math.max(0.02, zoom))

const place = () => {
	const camera = cameras[page]
	if (camera === undefined || shown !== undefined) return
	pages[page].firstElementChild.style.transform = "translate(" + camera.x + "px, " + camera.y + "px) scale(" + camera.zoom + ")"
	by("zoom").textContent = Math.round(camera.zoom * 100) + "%"
}
const bounds = () => framesOf(page)
	.map((top) => (top.shadowRoot?.querySelector("[data-layer]") ?? top).getBoundingClientRect())
	.filter((box) => box.width > 0 || box.height > 0)
/** All of the page's layers in sight, no larger than they are. */
const fit = () => {
	const room = pages[page].getBoundingClientRect()
	const stage = pages[page].firstElementChild
	stage.style.transform = "none"
	const origin = stage.getBoundingClientRect()
	const boxes = bounds()
	const left = Math.min(...boxes.map((box) => box.left)) - origin.left
	const top = Math.min(...boxes.map((box) => box.top)) - origin.top
	const width = Math.max(...boxes.map((box) => box.right)) - origin.left - left
	const height = Math.max(...boxes.map((box) => box.bottom)) - origin.top - top
	const zoom = boxes.length === 0 ? 1 : clamp(Math.min(1, (room.width - 48) / Math.max(1, width), (room.height - 48) / Math.max(1, height)))
	cameras[page] = boxes.length === 0 ? { x: 0, y: 0, zoom } : { x: (room.width - width * zoom) / 2 - left * zoom, y: (room.height - height * zoom) / 2 - top * zoom, zoom }
	place()
}
/** Nearer or further, the point at x and y staying where it is. */
const zoomAt = (by, x, y) => {
	const camera = cameras[page]
	const zoom = clamp(camera.zoom * by)
	const ratio = zoom / camera.zoom
	cameras[page] = { x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio, zoom }
	place()
}
const zoomMiddle = (by) => {
	const room = pages[page].getBoundingClientRect()
	zoomAt(by, room.width / 2, room.height / 2)
}
const pan = (x, y) => {
	const camera = cameras[page]
	cameras[page] = { ...camera, x: camera.x + x, y: camera.y + y }
	place()
}
const turnTo = (to) => {
	page = to
	pages.forEach((each, at) => { each.hidden = at !== to })
	buttons.forEach((each, at) => at === to ? each.setAttribute("aria-current", "page") : each.removeAttribute("aria-current"))
	by("present").disabled = framesOf(to).length === 0
}
const go = (to) => {
	turnTo(to)
	if (cameras[page] === undefined) fit()
	else place()
}

/** The frame presented, as large as the window has room for. */
const scale = () => {
	const top = framesOf(page)[shown]
	if (top === undefined) return
	top.style.zoom = ""
	const box = top.getBoundingClientRect()
	const room = pages[page].getBoundingClientRect()
	const across = (room.width - 32) / box.width
	const down = (room.height - 80) / box.height
	const zoom = across >= 1 && down >= 1 ? Math.min(4, across, down) : Math.min(1, across)
	top.style.zoom = zoom > 0 && Number.isFinite(zoom) ? String(zoom) : ""
}
const show = (at) => {
	const frames = framesOf(page)
	if (frames.length === 0) return
	all(".top.on").forEach((each) => { each.classList.remove("on"); each.style.zoom = "" })
	shown = (at + frames.length) % frames.length
	document.body.classList.add("presenting")
	pages[page].firstElementChild.style.transform = ""
	frames[shown].classList.add("on")
	by("at").textContent = shown + 1 + " of " + frames.length
	pages[page].scrollTo(0, 0)
	scale()
}
const close = () => {
	all(".top.on").forEach((each) => { each.classList.remove("on"); each.style.zoom = "" })
	shown = undefined
	document.body.classList.remove("presenting")
	go(page)
	by("present").focus()
}
const follow = (id) => {
	const top = all(".top").find((each) => each.dataset.top === id)
	if (top === undefined) return
	turnTo(pages.indexOf(top.closest(".page")))
	show(framesOf(page).indexOf(top))
}

buttons.forEach((each, at) => each.addEventListener("click", () => go(at)))
by("fit").addEventListener("click", fit)
by("out").addEventListener("click", () => zoomMiddle(1 / 1.25))
by("in").addEventListener("click", () => zoomMiddle(1.25))
by("present").addEventListener("click", () => { show(0); by("next").focus() })
by("back").addEventListener("click", () => show(shown - 1))
by("next").addEventListener("click", () => show(shown + 1))
by("close").addEventListener("click", close)
const CONTROLS = "input, textarea, select, option"
document.addEventListener("keydown", (event) => {
	const [on] = event.composedPath()
	if (event.metaKey || event.ctrlKey || event.altKey) return
	if (shown !== undefined) {
		if (event.key === "Escape") close()
		else if (on.matches?.(CONTROLS) || (event.key === " " && on.matches?.("button"))) return
		else if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(event.key)) show(shown + 1)
		else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) show(shown - 1)
		else return
		event.preventDefault()
		return
	}
	const step = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[event.key]
	if (step !== undefined) pan(...step)
	else if (event.key === "+" || event.key === "=") zoomMiddle(1.25)
	else if (event.key === "-") zoomMiddle(1 / 1.25)
	else if (event.key === "0") fit()
	else return
	event.preventDefault()
})

const held = new Map()
/** Where the fingers are between them, and how far apart. */
const grip = () => {
	const at = [...held.values()]
	const x = at.reduce((sum, each) => sum + each.x, 0) / at.length
	const y = at.reduce((sum, each) => sum + each.y, 0) / at.length
	return { x, y, apart: at.length < 2 ? 0 : Math.hypot(at[0].x - at[1].x, at[0].y - at[1].y) }
}
pages.forEach((each) => {
	const point = (event) => {
		const room = each.getBoundingClientRect()
		return { x: event.clientX - room.left, y: event.clientY - room.top }
	}
	each.addEventListener("wheel", (event) => {
		if (shown !== undefined) return
		event.preventDefault()
		const { x, y } = point(event)
		if (event.ctrlKey || event.metaKey) zoomAt(Math.exp(-event.deltaY / 200), x, y)
		else pan(-event.deltaX, -event.deltaY)
	}, { passive: false })
	each.addEventListener("pointerdown", (event) => {
		if (shown !== undefined || event.button > 1) return
		held.set(event.pointerId, point(event))
		each.setPointerCapture(event.pointerId)
		each.classList.add("held")
	})
	each.addEventListener("pointermove", (event) => {
		if (!held.has(event.pointerId)) return
		const before = grip()
		held.set(event.pointerId, point(event))
		const now = grip()
		pan(now.x - before.x, now.y - before.y)
		if (before.apart > 0 && now.apart > 0) zoomAt(now.apart / before.apart, now.x, now.y)
	})
	const letGo = (event) => {
		held.delete(event.pointerId)
		if (held.size === 0) each.classList.remove("held")
	}
	each.addEventListener("pointerup", letGo)
	each.addEventListener("pointercancel", letGo)
	each.addEventListener("click", (event) => {
		if (shown === undefined) return
		for (const on of event.composedPath()) {
			if (on === each) break
			const link = on.dataset?.link
			if (link) return follow(link)
			if (on.matches?.(CONTROLS + ", button")) return
		}
		show(shown + 1)
	})
})
addEventListener("resize", () => shown === undefined ? place() : scale())

const from = new URLSearchParams(location.hash.slice(1))
// Earlier viewers kept the page and frame numbers in the fragment.
const index = (items, key) => items.findIndex((each, at) => each.dataset.position === key || String(at) === key)
if (pages.length > 0) {
	const first = index(pages, from.get("page"))
	const target = from.get("show")
	const top = target === null ? undefined : all(".top").find((each) => each.dataset.position === target)
	const start = top === undefined ? Math.max(0, first) : pages.indexOf(top.closest(".page"))
	const frame = index(framesOf(start), target)
	const kept = ["x", "y", "zoom"].map((name) => Number.parseFloat(from.get(name) ?? ""))
	const resume = start === first && (target === null || frame >= 0) && kept.every(Number.isFinite)
	if (resume) cameras[start] = { x: kept[0], y: kept[1], zoom: clamp(kept[2]) }
	go(start)
	if (resume) {
		const room = pages[start].getBoundingClientRect()
		const visible = bounds().some((box) => box.left < room.right && box.right > room.left && box.top < room.bottom && box.bottom > room.top)
		if (!visible) fit()
	}
	if (frame >= 0) show(frame)
}

/** Loads the page again when the design has changed or the link has been turned off. */
const ask = async () => {
	if (document.visibilityState !== "visible" || held.size > 0) return
	const answer = await fetch(location.href.split("#")[0], { method: "HEAD", cache: "no-store" }).catch(() => undefined)
	if (answer === undefined || answer.status >= 500 || answer.headers.get("${GUEST_MARK_HEADER}") === document.documentElement.dataset.mark) return
	if (pages.length > 0) {
		const kept = new URLSearchParams({ page: pages[page].dataset.position, ...cameras[page] })
		if (shown !== undefined) kept.set("show", framesOf(page)[shown].dataset.position)
		location.hash = kept.toString()
	}
	location.reload()
}
setInterval(ask, ${ASKS_EVERY})
}`

const LENGTH = /^-?[\d.]+(?:px)?$/u
/** A top frame where it was put on its page; one never moved waits in the row, as on the canvas. */
const placed = (layer: Layer, position: string, html: string): string => {
	const [left = "", top = ""] = [layer.styles.get("left"), layer.styles.get("top")]
	const put = LENGTH.test(left) && LENGTH.test(top)
	return `<div class="top" data-position="${position}" data-top="${layer.id}"${put ? ` style="position: absolute; left: ${left}; top: ${top}"` : ""}><template shadowrootmode="open"><style>${TOP_STYLE}</style>${html}</template></div>`
}

/**
 * What a guest is given of a design. `at` is a file's address in the page, and `lets` what the link
 * keeps of the lines with a key in them that a member let be seen (GuestKeys.ts).
 */
export const guestPage = (
	title: string,
	canvas: Canvas,
	at: (file: string) => string,
	lets: string | null = null,
	link = "",
) => {
	const { said } = keysHidden(lets)
	const shared = sharedDesign(canvas, said, link)
	const name = title.trim() === "" ? "Design" : said(title)
	const { pages } = shared
	return {
		title: name,
		style: `${STYLE}${guestFaces(shared, at)}`,
		script: SCRIPT,
		body:
			`<header><h1>${escaped(name)}</h1>` +
			`<nav class="browse" aria-label="Pages">${pages.map((page) => `<button type="button">${escaped(page.name)}</button>`).join("")}</nav>` +
			`<button class="browse" id="out" type="button" aria-label="Zoom out">−</button><output class="browse" id="zoom" aria-label="Zoom">100%</output><button class="browse" id="in" type="button" aria-label="Zoom in">+</button>` +
			`<button class="browse" id="fit" type="button">Fit</button><button class="browse" id="present" type="button">Present</button>` +
			`<output class="present" id="at" aria-label="Frame"></output><button class="present" id="back" type="button">Back</button><button class="present" id="next" type="button">Next</button><button class="present" id="close" type="button">Close</button></header>` +
			`<main>${pages
				.map(
					({ name: called, position, background, tops }) =>
						`<section class="page" data-position="${position}" tabindex="0" aria-label="${escaped(called)}" hidden=""${background === undefined || background === "" ? "" : ` style="background: ${escaped(background)}"`}><div class="stage">${tops.map((top) => placed(top.layer, top.position, guestHtml(shared, top.layer, at))).join("")}</div>${tops.length === 0 ? '<p class="empty">Nothing is drawn on this page.</p>' : ""}</section>`,
				)
				.join("")}</main>`,
	}
}

/** What a guest of a design is not shown of it unless a member lets them: what looks like a key. */
export const hiddenIn = (title: string, canvas: Canvas): Hidden => {
	const { said, hidden } = keysHidden(null)
	said(title)
	sharedDesign(canvas, said)
	return hidden()
}

/** The files a guest may read of a design, by id: those its page draws. */
export const guestFiles = (canvas: Canvas): ReadonlyArray<string> => sharedDesign(canvas).files
