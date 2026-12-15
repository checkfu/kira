// A link to one design that anyone with the address may open, to look: what the door serves for
// it, outside the sign-in. The page is a view-only one of its own, with no code of the app in it:
// it reads the design from the share address alone (no RPC, no sockets, no sign-in) and draws each
// page in a frame that runs no script. Every answer is the same for an address that is wrong, ended
// or archived: a 404 with the same words.

/** The paths of a link, as the door serves them. */
export const SHARE_PREFIX = "/share/"
const SECRET = /^[0-9a-f]{64}$/u
const FILE_ID = /^[A-Za-z0-9_-]{1,64}$/u

/** What a request to the door is, as far as links go. */
export type Shared =
	| { readonly _tag: "Elsewhere" }
	| { readonly _tag: "Refused" }
	| { readonly _tag: "Page" }
	| { readonly _tag: "Script" }
	| { readonly _tag: "Style" }
	/** a read of the record, or of one picture, which the workspace answers */
	| { readonly _tag: "Forward"; readonly path: string }

/** Where a request goes: not a link's at all, refused in the link's words, or what it asks. */
export const sharedAt = (method: string, path: string): Shared => {
	if (!path.startsWith(SHARE_PREFIX)) {
		return { _tag: "Elsewhere" }
	}
	if (method !== "GET") {
		return { _tag: "Refused" }
	}
	const rest = path.slice(SHARE_PREFIX.length)
	if (rest === "viewer.js") {
		return { _tag: "Script" }
	}
	if (rest === "viewer.css") {
		return { _tag: "Style" }
	}
	const [secret, what, id, ...more] = rest.split("/")
	if (secret === undefined || !SECRET.test(secret) || more.length > 0) {
		return { _tag: "Refused" }
	}
	if (what === undefined && id === undefined) {
		return { _tag: "Page" }
	}
	if (what === "data" && id === undefined) {
		return { _tag: "Forward", path: `/api/share/${secret}` }
	}
	if (what === "file" && id !== undefined && FILE_ID.test(id)) {
		return { _tag: "Forward", path: `/api/share/${secret}/file/${id}` }
	}
	return { _tag: "Refused" }
}

/** What a visitor is told whatever is wrong: no word says which. */
export const NOT_ON = "This link is not on."

const COMMON = {
	"x-robots-tag": "noindex, nofollow",
	"referrer-policy": "no-referrer",
	"x-content-type-options": "nosniff",
	"cache-control": "no-store",
} as const

/**
 * What the page may do: its own script and style, pictures and fonts only from its own address, a
 * design's inline styles (in frames that run no script), and a read of its own address. It is
 * framed by no one.
 */
export const PAGE_POLICY = [
	"default-src 'none'",
	"script-src 'self'",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data:",
	"font-src 'self' data:",
	"connect-src 'self'",
	"frame-src 'self'",
	"base-uri 'none'",
	"form-action 'none'",
	"frame-ancestors 'none'",
].join("; ")

export const notOn = () =>
	new Response(NOT_ON, {
		status: 404,
		headers: { ...COMMON, "content-type": "text/plain; charset=utf-8" },
	})

export const pageHtml = () =>
	new Response(PAGE, {
		headers: {
			...COMMON,
			"content-type": "text/html; charset=utf-8",
			"content-security-policy": PAGE_POLICY,
			"x-frame-options": "DENY",
			"cross-origin-opener-policy": "same-origin",
		},
	})

export const scriptFile = () =>
	new Response(VIEWER_SCRIPT, {
		headers: {
			...COMMON,
			"content-type": "text/javascript; charset=utf-8",
			"cache-control": "public, max-age=300",
		},
	})

export const styleFile = () =>
	new Response(VIEWER_STYLE, {
		headers: {
			...COMMON,
			"content-type": "text/css; charset=utf-8",
			"cache-control": "public, max-age=300",
		},
	})

/** What the workspace answered, passed on as the visitor may read it: anything but a 200 is the same refusal. */
export const passedOn = (answer: Response) =>
	answer.status === 200
		? new Response(answer.body, {
				headers: {
					...COMMON,
					"content-type": answer.headers.get("content-type") ?? "application/octet-stream",
					...(answer.headers.has("content-length")
						? { "content-length": answer.headers.get("content-length") ?? "0" }
						: {}),
					"content-security-policy": "default-src 'none'; sandbox",
					// a page's frame has no origin of its own, so a font it loads is read across origins
					"access-control-allow-origin": "*",
				},
			})
		: notOn()

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>A shared design</title>
<link rel="stylesheet" href="/share/viewer.css">
</head>
<body>
<main id="stage" aria-label="A shared design, to look at"></main>
<p id="note" role="status" hidden></p>
<div id="bar" role="toolbar" aria-label="View" hidden>
<button type="button" id="out" aria-label="Zoom out">−</button>
<button type="button" id="fit" aria-label="Back to the start">Reset</button>
<button type="button" id="in" aria-label="Zoom in">+</button>
</div>
<script src="/share/viewer.js"></script>
</body>
</html>
`

const VIEWER_STYLE = `
html, body { margin: 0; height: 100%; overflow: hidden; background: #f4f4f5; color: #18181b; font: 14px/1.4 system-ui, sans-serif; }
#stage { position: fixed; inset: 0; overflow: hidden; touch-action: none; cursor: grab; }
#stage.grabbing { cursor: grabbing; }
#world { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.page { position: absolute; }
.page figcaption { position: absolute; top: -28px; left: 0; font-weight: 600; white-space: nowrap; }
.page iframe { display: block; border: 0; background: #fff; pointer-events: none; box-shadow: 0 1px 4px rgb(0 0 0 / 0.2); }
#note { position: fixed; inset: 40% 1rem auto; margin: 0; text-align: center; font-size: 1rem; }
#bar { position: fixed; right: 12px; bottom: 12px; display: flex; gap: 4px; }
#bar button { min-width: 40px; height: 36px; border: 1px solid #d4d4d8; border-radius: 8px; background: #fff; color: inherit; font: inherit; cursor: pointer; }
#bar button:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
`

/** The page's own script: reads the one address, draws the pages in frames, pans and zooms. No other code runs. */
const VIEWER_SCRIPT = `
(() => {
	"use strict"
	const secret = location.pathname.split("/")[2] || ""
	const stage = document.getElementById("stage")
	const note = document.getElementById("note")
	const bar = document.getElementById("bar")
	const say = (words) => {
		note.textContent = words
		note.hidden = false
	}
	const world = document.createElement("div")
	world.id = "world"
	stage.append(world)
	const view = { x: 48, y: 56, scale: 0.4 }
	const MOST = 4
	const LEAST = 0.05
	const apply = () => {
		world.style.transform = "translate(" + view.x + "px, " + view.y + "px) scale(" + view.scale + ")"
	}
	const zoomAt = (px, py, factor) => {
		const next = Math.min(MOST, Math.max(LEAST, view.scale * factor))
		const ratio = next / view.scale
		view.x = px - (px - view.x) * ratio
		view.y = py - (py - view.y) * ratio
		view.scale = next
		apply()
	}
	const centre = () => [stage.clientWidth / 2, stage.clientHeight / 2]
	// what a page is drawn on, by the colors a design may name
	const colorOf = (value) => (typeof value === "string" && /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/.test(value) ? value : "#ffffff")
	const PAGE_W = 3200
	const PAGE_H = 2400
	const show = (data) => {
		document.title = data.title ? data.title + " · shared" : "A shared design"
		if (data.kind !== "design") {
			say("This board can't be shown on this page yet.")
			return
		}
		data.pages.forEach((page, at) => {
			const figure = document.createElement("figure")
			figure.className = "page"
			figure.style.margin = "0"
			figure.style.left = at * (PAGE_W + 240) + "px"
			figure.style.top = "0px"
			const caption = document.createElement("figcaption")
			caption.textContent = page.name
			const frame = document.createElement("iframe")
			// no script runs in a page, and it reads nothing of this one
			frame.setAttribute("sandbox", "")
			frame.setAttribute("referrerpolicy", "no-referrer")
			frame.setAttribute("loading", "lazy")
			frame.setAttribute("title", page.name)
			frame.width = String(PAGE_W)
			frame.height = String(PAGE_H)
			frame.srcdoc =
				'<!doctype html><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;min-height:100%}body{position:relative;background:' +
				colorOf(page.background) +
				"}</style>" +
				page.html
			figure.append(caption, frame)
			world.append(figure)
		})
		bar.hidden = false
		apply()
	}
	fetch("/share/" + secret + "/data", { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" })
		.then((answer) => (answer.ok ? answer.json() : Promise.reject(new Error("not on"))))
		.then(show)
		.catch(() => say("This link is not on."))
	// the pointer pans, and two of them zoom
	const held = new Map()
	let before = 0
	stage.addEventListener("pointerdown", (event) => {
		stage.setPointerCapture(event.pointerId)
		held.set(event.pointerId, { x: event.clientX, y: event.clientY })
		stage.classList.add("grabbing")
		before = 0
	})
	stage.addEventListener("pointermove", (event) => {
		const last = held.get(event.pointerId)
		if (last === undefined) {
			return
		}
		held.set(event.pointerId, { x: event.clientX, y: event.clientY })
		if (held.size === 2) {
			const [one, two] = [...held.values()]
			const apart = Math.hypot(one.x - two.x, one.y - two.y)
			if (before > 0) {
				zoomAt((one.x + two.x) / 2, (one.y + two.y) / 2, apart / before)
			}
			before = apart
			return
		}
		view.x += event.clientX - last.x
		view.y += event.clientY - last.y
		apply()
	})
	const let_go = (event) => {
		held.delete(event.pointerId)
		before = 0
		if (held.size === 0) {
			stage.classList.remove("grabbing")
		}
	}
	stage.addEventListener("pointerup", let_go)
	stage.addEventListener("pointercancel", let_go)
	stage.addEventListener(
		"wheel",
		(event) => {
			event.preventDefault()
			zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.002))
		},
		{ passive: false },
	)
	document.getElementById("in").addEventListener("click", () => zoomAt(...centre(), 1.25))
	document.getElementById("out").addEventListener("click", () => zoomAt(...centre(), 0.8))
	document.getElementById("fit").addEventListener("click", () => {
		view.x = 48
		view.y = 56
		view.scale = 0.4
		apply()
	})
	document.addEventListener("keydown", (event) => {
		const step = 60
		const keys = {
			ArrowLeft: () => (view.x += step),
			ArrowRight: () => (view.x -= step),
			ArrowUp: () => (view.y += step),
			ArrowDown: () => (view.y -= step),
		}
		if (event.key === "+" || event.key === "=") {
			zoomAt(...centre(), 1.25)
		} else if (event.key === "-") {
			zoomAt(...centre(), 0.8)
		} else if (keys[event.key] !== undefined) {
			keys[event.key]()
			apply()
		}
	})
})()
`
