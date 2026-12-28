import type { ZOOM_STEPS } from "../../src/ui/uicontext/components/canvas/Camera.ts"
import type { Box } from "@kira/board/SketchGeometry"
import type { Shape } from "../../src/ui/uicontext/components/canvas/Scene.ts"

// The gesture contract: what a press, a click or a drag does on the whiteboard and on the design
// stage, written once. The browser runner (tools/gestures.ts) replays each scenario with a real
// pointer at real coordinates; the reducer runner (test/GestureContract.test.ts) replays it through
// `reduce` alone. When the two disagree, the DOM and the geometry disagree, which is a bug either
// way. A scenario's places are said from a shape's box on screen, so both runners find them the
// same way whatever the zoom is.

/** Where of a shape's box on screen a gesture lands, in screen pixels from its edges. */
export type Part =
	| "middle"
	/** the middle of each edge, two pixels in from it: on the line, and not on a handle's band */
	| "top"
	| "bottom"
	| "left"
	| "right"
	/** two pixels in from each corner */
	| "corner-nw"
	| "corner-ne"
	| "corner-se"
	| "corner-sw"
	/** the middle of each edge, as `top` and the others are: two pixels in */
	| "inside-top"
	| "inside-bottom"
	| "inside-left"
	| "inside-right"
	/** four pixels outside the middle of each edge */
	| "beside-left"
	| "beside-right"
	| "beside-top"
	| "beside-bottom"
	/** five pixels outside the middle of each edge: one short of a press's reach, `HIT - 1` */
	| "reach-left"
	| "reach-right"
	| "reach-top"
	| "reach-bottom"
	/** eight pixels outside it: two past a press's reach, `HIT + 2` */
	| "past-left"
	| "past-right"
	| "past-top"
	| "past-bottom"
	/** a quarter of the way in from the left edge, at the middle height */
	| "quarter-left"
	/** The name above the top left of a Design frame, at a fixed screen size. */
	| "frame-name"

/** A place on a shape's box on screen. */
export interface Anchor {
	readonly shape: string
	readonly part: Part
}

/** A place on the stage itself, in the stage's own pixels. */
export interface Spot {
	readonly x: number
	readonly y: number
}

/** A control of the page that floats over the canvas, by its accessible name. */
export interface Button {
	readonly button: string
}

export type Place = Anchor | Spot | Button

/** Whether a place is named by a shape's box. */
export const isAnchor = (place: Place): place is Anchor => "shape" in place

/** What a scenario does, in the order it does it. */
export type Act =
	/** take a tool up, by its `data-tool` */
	| { readonly act: "tool"; readonly tool: string }
	/** set the zoom by stepping the zoom buttons from 100% */
	| { readonly act: "zoom"; readonly zoom: (typeof ZOOM_STEPS)[number] }
	/** drag one place out as the tool in hand draws; names what it makes */
	| { readonly act: "draw"; readonly from: Place; readonly to: Place; readonly name: string }
	/** the pen's way: a click for each point, then Enter keeps the path; names the layer it makes */
	| { readonly act: "pen"; readonly points: ReadonlyArray<Place>; readonly name: string }
	/** let a picture go at a place on the stage; names the layer it makes */
	| { readonly act: "dropPicture"; readonly at: Place; readonly name: string }
	| { readonly act: "press"; readonly at: Place }
	/** carry the pressed pointer by so much, in screen pixels */
	| { readonly act: "moveBy"; readonly by: readonly [number, number] }
	| { readonly act: "release" }
	/** a second finger lands by so much from where the carried pointer is; `release` lifts both */
	| { readonly act: "second"; readonly by: readonly [number, number] }
	/**
	 * a click is a gesture on its own: what follows it is another gesture, never the second press
	 * of a double, so a runner lets the double-click window pass before the next act
	 */
	| { readonly act: "click"; readonly at: Place }
	/** two presses in one place within the double-click window, with Mod held when `mod` */
	| { readonly act: "double"; readonly at: Place; readonly mod?: boolean }
	/** a right click: the menu */
	| { readonly act: "menu"; readonly at: Place }
	/** press and carry and let go, in one go */
	| { readonly act: "drag"; readonly from: Place; readonly by: readonly [number, number] }
	| { readonly act: "hover"; readonly at: Place }

/** Where of a shape's box on the page a part names, in page pixels. */
export const atPart = (b: Box, part: Part): Spot => {
	const cx = b.x + b.w / 2
	const cy = b.y + b.h / 2
	switch (part) {
		case "middle":
			return { x: cx, y: cy }
		case "top":
		case "inside-top":
			// two pixels in: the bands a picked shape draws reach a pixel inside its edge, and the
			// press just inside the edge is the box's own, not a band's
			return { x: cx, y: b.y + 2 }
		case "bottom":
		case "inside-bottom":
			return { x: cx, y: b.y + b.h - 2 }
		case "left":
		case "inside-left":
			return { x: b.x + 2, y: cy }
		case "right":
		case "inside-right":
			return { x: b.x + b.w - 2, y: cy }
		case "corner-nw":
			return { x: b.x + 2, y: b.y + 2 }
		case "corner-ne":
			return { x: b.x + b.w - 2, y: b.y + 2 }
		case "corner-se":
			return { x: b.x + b.w - 2, y: b.y + b.h - 2 }
		case "corner-sw":
			return { x: b.x + 2, y: b.y + b.h - 2 }
		case "beside-left":
			return { x: b.x - 4, y: cy }
		case "beside-right":
			return { x: b.x + b.w + 4, y: cy }
		case "beside-top":
			return { x: cx, y: b.y - 4 }
		case "frame-name":
			return { x: b.x + 8, y: b.y - 14 }
		case "quarter-left":
			return { x: b.x + b.w / 4, y: cy }
		case "beside-bottom":
			return { x: cx, y: b.y + b.h + 4 }
		case "reach-left":
			return { x: b.x - 5, y: cy }
		case "reach-right":
			return { x: b.x + b.w + 5, y: cy }
		case "reach-top":
			return { x: cx, y: b.y - 5 }
		case "reach-bottom":
			return { x: cx, y: b.y + b.h + 5 }
		case "past-left":
			return { x: b.x - 8, y: cy }
		case "past-right":
			return { x: b.x + b.w + 8, y: cy }
		case "past-top":
			return { x: cx, y: b.y - 8 }
		case "past-bottom":
			return { x: cx, y: b.y + b.h + 8 }
	}
}

/** What must be true of the board once the acts are done. */
export interface Expect {
	/** what ends picked, by the scene's own ids; [] says nothing */
	readonly picked?: ReadonlyArray<string>
	/** what ends where, by how far its box went, in screen pixels */
	readonly moved?: ReadonlyArray<{ readonly shape: string; readonly by: readonly [number, number] }>
	/** shapes that may move, though nothing is said of where */
	readonly excused?: ReadonlyArray<string>
	/** a drag of a layer in a frame says where it will drop, from the first move */
	readonly mark?: boolean
	/** what the picked selection offers at a place once the acts are done: the handle's name, or none */
	readonly handles?: ReadonlyArray<{ readonly at: Anchor; readonly name: string | null }>
	/** a menu opens over the canvas, for `target`: a layer, a shape, or the page (null) */
	readonly menu?: { readonly target?: string | null; readonly open?: boolean }
	/** the shape a press with the comment tool asks its comment on; null for the page */
	readonly commentOn?: string | null
	/** the shapes an arrow's two ends are on, as the drag that drew it let them go; null for a free end */
	readonly arrowEnds?: { readonly from: string | null; readonly to: string | null }
	/** words are being typed in place on the canvas */
	readonly typing?: boolean
	/** distances shown while Alt is held over the last place hovered, in canvas pixels */
	readonly altDistances?: ReadonlyArray<number>
	/** the cursor the page shows at a place once the acts are done */
	readonly cursors?: ReadonlyArray<{ readonly at: Place; readonly cursor: string }>
	/** the zoom the page stands at once the acts are done is not the one it began at */
	readonly zoomChanged?: boolean
}

/** How far a shape may be off, in world pixels, and still be where it was said to be. */
export const TOLERANCE = 2

/** What a runner read off the board once the acts were done, in the world's units. */
export interface Seen {
	/** screen pixels to a world pixel at the zoom the press began at: what a drag's `by` is divided by */
	readonly zoom: number
	readonly picked: ReadonlyArray<string>
	/** each shape's box in the world, by the scenario's name, before and after: what the camera did cancelled */
	readonly before: Readonly<Record<string, Box>>
	readonly after: Readonly<Record<string, Box>>
	/** shapes that may have moved or been made by the acts, besides those the scenario excuses */
	readonly excused?: ReadonlyArray<string>
	/** what the picked selection takes at a place, by the handle's name; a runner that cannot say leaves it out */
	readonly handleAt?: (at: Anchor) => string | null
	/** whether a drop mark showed on the way; a runner that cannot say leaves it out */
	readonly mark?: boolean
	/** the layer or shape the menu opened for; a runner that cannot say leaves it out */
	readonly menuTarget?: string | null | undefined
	/** whether a menu stands open over the canvas; a runner that cannot see leaves it out */
	readonly menuOpen?: boolean | undefined
	/** the shape the last comment was asked on; a runner that cannot say leaves it out */
	readonly commentOn?: string | null | undefined
	/** the shapes the arrow the acts drew has its ends on; a runner that cannot say leaves it out */
	readonly arrowEnds?: { readonly from: string | null; readonly to: string | null } | undefined
	/** whether words are being typed in place; a runner that cannot say leaves it out */
	readonly typing?: boolean | undefined
	readonly altDistances?: ReadonlyArray<number>
	/** the cursor at a place, as the page computes it; a runner that cannot see leaves it out */
	readonly cursorAt?: ((at: Place) => string | null) | undefined
	/** the zoom the page stands at once the acts are done; a runner that cannot see leaves it out */
	readonly zoomAfter?: number | undefined
}

/** What a scenario's expectations find wrong with what was seen, said in words: none when it holds. One judge for the reducer and the browser. */
export const judge = (scenario: Scenario, seen: Seen): Array<string> => {
	const wrong: Array<string> = []
	const { expect } = scenario
	if (expect.picked !== undefined) {
		const said = [...expect.picked].sort()
		const got = [...seen.picked].sort()
		if (said.join(" ") !== got.join(" ")) {
			wrong.push(
				`picked ${got.length > 0 ? got.join(", ") : "nothing"}, wanted ${said.join(", ") || "nothing"}`,
			)
		}
	}
	for (const move of expect.moved ?? []) {
		const was = seen.before[move.shape]
		const now = seen.after[move.shape]
		if (was === undefined || now === undefined) {
			wrong.push(`${move.shape} has no box ${was === undefined ? "before" : "after"}`)
			continue
		}
		const want = { x: move.by[0] / seen.zoom, y: move.by[1] / seen.zoom }
		const wx = now.x - was.x
		const wy = now.y - was.y
		if (Math.abs(wx - want.x) > TOLERANCE || Math.abs(wy - want.y) > TOLERANCE) {
			wrong.push(
				`${move.shape} went ${wx.toFixed(1)},${wy.toFixed(1)} in the world, wanted ${want.x.toFixed(1)},${want.y.toFixed(1)}`,
			)
		}
	}
	const asked = new Set((expect.moved ?? []).map((each) => each.shape))
	const excused = new Set([...(expect.excused ?? []), ...(seen.excused ?? [])])
	for (const [id, was] of Object.entries(seen.before)) {
		if (asked.has(id) || excused.has(id)) {
			continue
		}
		const now = seen.after[id]
		if (now === undefined) {
			wrong.push(`${id} is gone`)
			continue
		}
		if (
			Math.abs(now.x - was.x) > TOLERANCE ||
			Math.abs(now.y - was.y) > TOLERANCE ||
			Math.abs(now.w - was.w) > TOLERANCE ||
			Math.abs(now.h - was.h) > TOLERANCE
		) {
			wrong.push(
				`${id} went from ${was.x.toFixed(1)},${was.y.toFixed(1)} to ${now.x.toFixed(1)},${now.y.toFixed(1)} unasked in the world`,
			)
		}
	}
	if (seen.handleAt !== undefined) {
		for (const each of expect.handles ?? []) {
			const got = seen.handleAt(each.at)
			if (got !== each.name) {
				wrong.push(
					`the drawn handles offer ${got ?? "nothing"} at the ${each.at.part}, wanted ${each.name ?? "nothing"}`,
				)
			}
		}
	}
	if (seen.mark !== undefined && expect.mark === true && !seen.mark) {
		wrong.push("no drop mark showed on the way")
	}
	if (expect.menu !== undefined) {
		if (expect.menu.target !== undefined && seen.menuTarget !== undefined) {
			if (seen.menuTarget !== expect.menu.target) {
				wrong.push(
					`the menu is for ${seen.menuTarget ?? "the page"}, wanted ${expect.menu.target ?? "the page"}`,
				)
			}
		}
		if (expect.menu.open === true && seen.menuOpen === false) {
			wrong.push("no menu stands open over the canvas")
		}
	}
	if (
		expect.commentOn !== undefined &&
		seen.commentOn !== undefined &&
		seen.commentOn !== expect.commentOn
	) {
		wrong.push(
			`the comment is asked on ${seen.commentOn ?? "the page"}, wanted ${expect.commentOn ?? "the page"}`,
		)
	}
	if (expect.arrowEnds !== undefined && seen.arrowEnds !== undefined) {
		const { from, to } = expect.arrowEnds
		if (seen.arrowEnds.from !== from || seen.arrowEnds.to !== to) {
			wrong.push(
				`the arrow's ends are on ${seen.arrowEnds.from ?? "nothing"} and ${seen.arrowEnds.to ?? "nothing"}, wanted ${from ?? "nothing"} and ${to ?? "nothing"}`,
			)
		}
	}
	if (expect.typing !== undefined && seen.typing !== undefined && seen.typing !== expect.typing) {
		wrong.push(
			expect.typing ? "no words are being typed in place" : "words are being typed in place",
		)
	}
	if (expect.altDistances !== undefined) {
		const got = [...(seen.altDistances ?? [])].sort((a, b) => a - b).join(", ")
		const want = [...expect.altDistances].sort((a, b) => a - b).join(", ")
		if (got !== want) {
			wrong.push(`Alt showed ${got || "no distances"}, wanted ${want}`)
		}
	}
	if (seen.cursorAt !== undefined) {
		for (const each of expect.cursors ?? []) {
			const got = seen.cursorAt(each.at)
			if (got !== each.cursor) {
				wrong.push(`the cursor is ${got ?? "not to be read"}, wanted ${each.cursor}`)
			}
		}
	}
	if (expect.zoomChanged === true && seen.zoomAfter !== undefined && seen.zoomAfter === seen.zoom) {
		wrong.push(`the zoom stayed at ${seen.zoomAfter}`)
	}
	return wrong
}

export interface Scenario {
	/** the finding it serves: W1, I5, D1 */
	readonly id: string
	/** the sentence of it, as a test is named */
	readonly name: string
	readonly app: "board" | "design"
	/** which seeded scene it works on */
	readonly scene: string
	readonly pointer: "mouse" | "touch"
	readonly acts: ReadonlyArray<Act>
	readonly expect: Expect
	/** a gesture only the reducer can make: a tool the page does not offer */
	readonly only?: "reducer"
}

/** A runner of the contract: the reducer replay, the real browser, or the invariants over generated scenes. */
export type Runner = "reducer" | "browser" | "invariants"

/**
 * The runners that check each app's scenarios. A design's presses are decided through the page
 * (elementsFromPoint in design/StageTrack.ts and design/Reach.ts), not by `aim`, so neither the
 * reducer replay nor the invariants reach it: its scenarios run in the browser alone (KIR-810).
 */
export const RUNNERS = {
	board: ["reducer", "browser", "invariants"],
	design: ["browser"],
} as const satisfies Record<Scenario["app"], ReadonlyArray<Runner>>

/** Whether a runner checks an app's scenarios. */
export const runsIn = (app: Scenario["app"], runner: Runner): boolean =>
	new Set<Runner>(RUNNERS[app]).has(runner)

/** What a runner seeds for a scenario: a whiteboard's shapes, or a design's HTML. */
export type SceneSeed =
	| { readonly app: "board"; readonly shapes: ReadonlyArray<Shape> }
	| { readonly app: "design"; readonly html: string }

const INK = [{ id: "s", color: "#1E1E1E" }]
const FILLED = { fills: [{ id: "f", color: "#FFC9C9" }] }

const shape = (
	id: string,
	kind: Shape["kind"],
	x: number,
	y: number,
	w: number,
	h: number,
	more: Partial<Shape> = {},
): Shape => ({ id, kind, name: id, parent: null, x, y, w, h, strokes: INK, ...more })

/** Shapes sit clear of the tools that float over the canvas's top edge, and near the origin, where a whiteboard opens. */
const AT = { x: 8, y: 8 }

/** One shape of one kind at one size: the scene a W1 or I5 scenario works on. */
const one = (
	id: string,
	kind: Shape["kind"],
	w: number,
	h: number,
	more: Partial<Shape> = {},
): SceneSeed => ({ app: "board", shapes: [shape(id, kind, AT.x, AT.y, w, h, more)] })

const connector = (id: string, kind: "arrow" | "line", w: number, h: number): SceneSeed =>
	one(id, kind, w, h, {
		from: { x: AT.x, y: AT.y + h / 2 },
		to: { x: AT.x + w, y: AT.y + h / 2 },
	})

const BARES: ReadonlyArray<readonly [string, "rect" | "diamond" | "ellipse"]> = [
	["box", "rect"],
	["diamond", "diamond"],
	["ellipse", "ellipse"],
]

const SIZES: ReadonlyArray<readonly [number, number, string]> = [
	[200, 150, "200×150"],
	[24, 24, "24×24"],
]

const ZOOMS: ReadonlyArray<readonly [(typeof ZOOM_STEPS)[number], string]> = [
	[0.25, "25%"],
	[1, "100%"],
	[2, "200%"],
]

// 400% of a shape the size the sweep draws is bigger than the view, and picking it asks the
// board to bring it back in: the margins the zooms are here for are told as well at 200%.
/** The kinds the sweep runs over: every kind, empty or filled, drawn or laid. */
export const KINDS: ReadonlyArray<{
	readonly id: string
	readonly word: string
	readonly scene: (w: number, h: number) => SceneSeed
}> = [
	{ id: "rect", word: "empty box", scene: (w, h) => one("rect", "rect", w, h) },
	{ id: "diamond", word: "empty diamond", scene: (w, h) => one("diamond", "diamond", w, h) },
	{ id: "ellipse", word: "empty ellipse", scene: (w, h) => one("ellipse", "ellipse", w, h) },
	{
		id: "filled-rect",
		word: "filled box",
		scene: (w, h) => one("filled-rect", "rect", w, h, FILLED),
	},
	{
		id: "filled-diamond",
		word: "filled diamond",
		scene: (w, h) => one("filled-diamond", "diamond", w, h, FILLED),
	},
	{
		id: "filled-ellipse",
		word: "filled ellipse",
		scene: (w, h) => one("filled-ellipse", "ellipse", w, h, FILLED),
	},
	{ id: "arrow", word: "arrow", scene: (w, h) => connector("arrow", "arrow", w, h) },
	{ id: "line", word: "line", scene: (w, h) => connector("line", "line", w, h) },
	{
		id: "pen",
		word: "stroke of ink",
		scene: (w, h) =>
			one("pen", "draw", w, h, {
				// along the middle of its box, so a press on the middle is on the stroke
				points: [
					[0, h / 2],
					[w / 2, h / 2],
					[w, h / 2],
				],
			}),
	},
	{
		id: "sticky",
		word: "sticky",
		scene: (w, h) => one("sticky", "sticky", w, h, { text: "Stick" }),
	},
	{ id: "text", word: "text", scene: (w, h) => one("text", "text", w, h, { text: "Words" }) },
	{ id: "picture", word: "picture", scene: (w, h) => one("picture", "image", w, h) },
]

const FRAME_SCENE: SceneSeed = {
	app: "board",
	shapes: [
		shape("home", "frame", 80, 80, 640, 480),
		shape("in-fill", "rect", 120, 140, 120, 90, { parent: "home", ...FILLED }),
		shape("in-bare", "rect", 300, 140, 120, 90, { parent: "home" }),
		shape("in-two", "rect", 480, 140, 120, 90, { parent: "home", ...FILLED }),
	],
}

const GROUP_SCENE: SceneSeed = {
	app: "board",
	shapes: [
		shape("held", "group", 100, 100, 420, 220),
		shape("one", "rect", 120, 140, 100, 80, { parent: "held" }),
		shape("two", "rect", 260, 140, 100, 80, { parent: "held" }),
		shape("three", "rect", 400, 140, 100, 80, { parent: "held" }),
	],
}

/** A filled shape over a box that its own empty corner leaves in reach. */
const over = (kind: "diamond" | "ellipse"): SceneSeed => ({
	app: "board",
	shapes: [
		shape("under", "rect", 10, 10, 90, 70, FILLED),
		shape(`filled-${kind}`, kind, 8, 8, 200, 150, FILLED),
	],
})

const OVER_SCENE: SceneSeed = {
	app: "board",
	shapes: [
		shape("under", "sticky", 100, 100, 240, 180, { text: "Under", ...FILLED }),
		shape("over", "rect", 160, 140, 120, 90),
	],
}
const CARD =
	"display:flex;flex-direction:column;row-gap:12px;padding:24px;background-color:#ffffff;width:320px"

const DESIGN_SCENES = {
	"design-empty": { app: "design", html: "" },
	"design-card": {
		app: "design",
		html: `<div data-name="Card" style="${CARD}"><p data-name="first" style="font-size:16px;color:#18181b">First words</p><p data-name="second" style="font-size:16px;color:#18181b">Second words</p></div>`,
	},
	"design-icon": {
		app: "design",
		html: `<div data-name="Icons" style="${CARD}"><svg data-name="Tick" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2"><path d="M7 12l4 4 6-8"/></svg></div>`,
	},
	"design-divider": {
		app: "design",
		html: `<div data-name="Page" style="position:relative;width:480px;height:320px;background-color:#f4f4f5"><div data-name="divider" style="position:absolute;left:40px;top:150px;width:200px;height:2px;background-color:#d4d4d8"></div></div>`,
	},
	// a frame as big as the stage: whatever floats over the canvas floats over it
	"design-full": {
		app: "design",
		html: `<div data-name="All" style="position:relative;width:2400px;height:1600px;background-color:#f4f4f5"></div>`,
	},
} satisfies Record<string, SceneSeed>

const scenarios: Array<Scenario> = []

// W1: an empty shape is picked from its middle, and a press-drag there moves it.
for (const [word, kind] of BARES) {
	for (const [w, , size] of SIZES) {
		for (const [zoom, said] of ZOOMS) {
			scenarios.push(
				{
					id: "W1",
					name: `an empty ${word} ${size} at ${said} is picked and moved by a drag from its middle`,
					app: "board",
					scene: `${kind}-${w}`,
					pointer: "mouse",
					acts: [
						{ act: "zoom", zoom },
						{ act: "drag", from: { shape: kind, part: "middle" }, by: [40, 20] },
					],
					expect: { picked: [kind], moved: [{ shape: kind, by: [40, 20] }] },
				},
				{
					id: "W1",
					name: `an empty ${word} ${size} at ${said} is picked by a click on its middle`,
					app: "board",
					scene: `${kind}-${w}`,
					pointer: "mouse",
					acts: [
						{ act: "zoom", zoom },
						{ act: "click", at: { shape: kind, part: "middle" } },
					],
					expect: { picked: [kind] },
				},
			)
		}
	}
}
// a finger reaches further than a mouse, and picks the same way
for (const [word, kind] of BARES) {
	scenarios.push({
		id: "W1",
		name: `an empty ${word} 200×150 is picked and moved by a finger's drag from its middle`,
		app: "board",
		scene: `${kind}-200`,
		pointer: "touch",
		acts: [{ act: "drag", from: { shape: kind, part: "middle" }, by: [40, 20] }],
		expect: { picked: [kind], moved: [{ shape: kind, by: [40, 20] }] },
	})
}

// A finger's press is a coarse one, and it picks and carries as a mouse does. And when a second
// finger lands while one carries, the pinch takes over — and the board must not stick: the next
// coarse drag marquees, not pans.
for (const [word, kind] of BARES) {
	scenarios.push(
		{
			id: "W1",
			name: `an empty ${word} 200×150 is picked by a coarse press on its line`,
			app: "board",
			scene: `${kind}-200`,
			pointer: "touch",
			acts: [{ act: "press", at: { shape: kind, part: "top" } }, { act: "release" }],
			expect: { picked: [kind] },
		},
		{
			id: "W1",
			name: `an empty ${word} 200×150 picked by a press moves by a coarse drag on its middle`,
			app: "board",
			scene: `${kind}-200`,
			pointer: "touch",
			acts: [
				{ act: "click", at: { shape: kind, part: "middle" } },
				{ act: "drag", from: { shape: kind, part: "middle" }, by: [40, 20] },
			],
			expect: { picked: [kind], moved: [{ shape: kind, by: [40, 20] }] },
		},
	)
}
scenarios.push(
	{
		id: "W10",
		name: "a shape carried by a finger moves once when a second finger lands, and the next coarse drag marquees",
		app: "board",
		scene: "rect-200",
		pointer: "touch",
		acts: [
			{ act: "press", at: { shape: "rect", part: "middle" } },
			{ act: "moveBy", by: [40, 20] },
			{ act: "second", by: [30, 0] },
			{ act: "release" },
			{ act: "drag", from: { x: 900, y: 650 }, by: [40, 30] },
		],
		expect: { picked: [], moved: [{ shape: "rect", by: [40, 20] }] },
	},

	// W2: what is picked moves from its middle, in a frame and over another shape.
	{
		id: "W2",
		name: "an empty box picked inside a frame is dragged by its middle",
		app: "board",
		scene: "frame",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { shape: "in-bare", part: "left" } },
			{ act: "drag", from: { shape: "in-bare", part: "middle" }, by: [40, 20] },
		],
		expect: { picked: ["in-bare"], moved: [{ shape: "in-bare", by: [40, 20] }] },
	},
	{
		id: "W2",
		name: "a picked empty box over a sticky moves, not the sticky",
		app: "board",
		scene: "over",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { shape: "over", part: "left" } },
			{ act: "drag", from: { shape: "over", part: "middle" }, by: [40, 20] },
		],
		expect: { picked: ["over"], moved: [{ shape: "over", by: [40, 20] }] },
	},
	// W3: a group picked stays picked, and moves from a member's middle.
	{
		id: "W3",
		name: "a group of empty boxes, picked, is dragged from a member's middle",
		app: "board",
		scene: "group",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { shape: "one", part: "left" } },
			{ act: "drag", from: { shape: "two", part: "middle" }, by: [40, 20] },
		],
		expect: {
			picked: ["held"],
			moved: [
				{ shape: "held", by: [40, 20] },
				{ shape: "one", by: [40, 20] },
				{ shape: "two", by: [40, 20] },
				{ shape: "three", by: [40, 20] },
			],
		},
	},
	// W4: the line an empty box was picked by moves it; a thin box moves from its middle. The
	// band of a side lies outside the box: a press just inside its edge moves it, and the drawn
	// handles say so — none inside, the side's own band beside it
	{
		id: "W4",
		name: "an empty box picked by its line is moved by a drag from just inside its top edge",
		app: "board",
		scene: "rect-200",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { shape: "rect", part: "top" } },
			{ act: "drag", from: { shape: "rect", part: "inside-top" }, by: [40, 20] },
		],
		expect: {
			picked: ["rect"],
			moved: [{ shape: "rect", by: [40, 20] }],
			handles: [
				{ at: { shape: "rect", part: "inside-top" }, name: null },
				{ at: { shape: "rect", part: "beside-top" }, name: "n" },
			],
		},
	},
	{
		id: "W4",
		name: "a 6px-tall box, picked, is moved from its middle, not resized",
		app: "board",
		scene: "thin",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { shape: "thin", part: "middle" } },
			{ act: "drag", from: { shape: "thin", part: "middle" }, by: [40, 20] },
		],
		expect: {
			picked: ["thin"],
			moved: [{ shape: "thin", by: [40, 20] }],
			handles: [
				{ at: { shape: "thin", part: "middle" }, name: null },
				{ at: { shape: "thin", part: "beside-top" }, name: "n" },
			],
		},
	},
)

// W5: lines and ink are picked from beside them at any zoom.
for (const [id, word] of [
	["arrow", "arrow"],
	["line", "line"],
	["pen", "stroke of ink"],
] as const) {
	scenarios.push({
		id: "W5",
		name: `an ${word} at 10% is picked from 4px beside it`,
		app: "board",
		scene: `${id}-200`,
		pointer: "mouse",
		acts: [
			{ act: "zoom", zoom: 0.1 },
			{ act: "click", at: { shape: id, part: "beside-left" } },
		],
		expect: { picked: [id] },
	})
}

// W6: a filled shape is what it is, not its box: its empty corners reach what is under it.
for (const word of ["diamond", "ellipse"]) {
	scenarios.push({
		id: "W6",
		name: `a filled ${word}'s empty corner reaches the shape below`,
		app: "board",
		scene: `filled-${word}-over`,
		pointer: "mouse",
		acts: [{ act: "click", at: { shape: `filled-${word}`, part: "corner-nw" } }],
		expect: { picked: ["under"] },
	})
}

// I5: what is picked moves from its middle, by the drag and only by it — every kind, every size,
// every zoom of the sweep.
for (const each of KINDS) {
	for (const [w, , size] of SIZES) {
		for (const [zoom, said] of ZOOMS) {
			// an empty shape's middle is its own finding (W1), and a tiny shape's middle is the
			// handles' (W4): the same gestures serve each
			const empty = each.id === "rect" || each.id === "diamond" || each.id === "ellipse"
			const id = empty ? (w < 100 ? "W4" : "W1") : w < 100 ? "W4" : "I5"
			// a picked connector's middle keeps its bend and, once a second press lands there, its
			// words: the pair takes a point of the line away from it, where a drag carries the
			// line (as I3 does). A big box only: a tiny one's drawn route owns its whole box, and
			// its middle picks
			// a picked connector's bend handle sits at its middle at every size, so the pair takes
			// the line away from it however big the drawing is (W12)
			const part = each.id === "arrow" || each.id === "line" ? "quarter-left" : "middle"
			scenarios.push({
				id,
				name: `a picked ${each.word} ${size} at ${said} is moved by a drag from its middle`,
				app: "board",
				scene: `${each.id}-${w}`,
				pointer: "mouse",
				acts: [
					{ act: "zoom", zoom },
					{ act: "click", at: { shape: each.id, part } },
					{ act: "drag", from: { shape: each.id, part }, by: [30, 15] },
				],
				expect: { picked: [each.id], moved: [{ shape: each.id, by: [30, 15] }] },
			})
		}
	}
}

// W1, rule 4: an empty box drawn round other shapes holds them in reach. A press on one of them is
// the one's, a click on the room between picks the box, and a drag from the room draws a selection
// box that moves nothing.
scenarios.push(
	{
		id: "W1",
		name: "a box drawn round three boxes: a click on one of them picks that one",
		app: "board",
		scene: "round",
		pointer: "mouse",
		acts: [
			{ act: "zoom", zoom: 1 },
			{ act: "click", at: { shape: "b", part: "middle" } },
		],
		expect: { picked: ["b"] },
	},
	{
		id: "W1",
		name: "a box drawn round three boxes: a click on the room between picks the box",
		app: "board",
		scene: "round",
		pointer: "mouse",
		acts: [
			{ act: "zoom", zoom: 1 },
			{ act: "click", at: { shape: "round", part: "middle" } },
		],
		expect: { picked: ["round"] },
	},
	{
		id: "W1",
		name: "a box drawn round three boxes: a drag from the room draws a selection box, and moves nothing",
		app: "board",
		scene: "round",
		pointer: "mouse",
		acts: [
			{ act: "zoom", zoom: 1 },
			{ act: "drag", from: { shape: "round", part: "middle" }, by: [30, 20] },
		],
		// what a selection box takes is the board's marquee choice to say: only that nothing moves
		expect: {},
	},
	{
		id: "W1",
		name: "a box drawn round three boxes: a drag from one of them carries that one",
		app: "board",
		scene: "round",
		pointer: "mouse",
		acts: [
			{ act: "zoom", zoom: 1 },
			{ act: "drag", from: { shape: "b", part: "middle" }, by: [30, 20] },
		],
		expect: { picked: ["b"], moved: [{ shape: "b", by: [30, 20] }] },
	},
)

// I3: a click and then a press-drag from the same point ends as the press-drag alone: the same
// shape the same distance. What a press means is said by where it lands, not by what came
// before it. One kind of every rule-3 shape, at 100%; rule 4's containers and the handles keep
// their own ways, and a line's middle keeps its bend handle (W12), so the line and the arrow
// take the pair from a point of the line away from it, where a drag carries the line. A stroke
// of ink is bare: its second press at the same point starts a label of its own, wherever on the
// stroke the pair lands, so the pair is the label's and keeps out of this rule — the ink's own
// way to move is the sweep's (W4 and I5).
for (const [id, part, by, scene] of [
	["rect", "middle", [40, 20], "rect-200"],
	["filled-rect", "middle", [40, 20], "filled-rect-200"],
	["ellipse", "middle", [40, 20], "ellipse-200"],
	["diamond", "middle", [40, 20], "diamond-200"],
	["sticky", "middle", [40, 20], "sticky-200"],
	["text", "middle", [40, 20], "text-200"],
	["picture", "middle", [40, 20], "picture-200"],
	["line", "quarter-left", [40, 20], "line-straight"],
	["arrow", "quarter-left", [40, 20], "arrow-straight"],
] as const) {
	const word = KINDS.find((each) => each.id === id)?.word ?? id
	scenarios.push(
		{
			id: "I3",
			name: `a ${word} at 100% clicked and then dragged from the same point ends as the drag alone`,
			app: "board",
			scene,
			pointer: "mouse",
			acts: [
				{ act: "zoom", zoom: 1 },
				{ act: "click", at: { shape: id, part } },
				{ act: "drag", from: { shape: id, part }, by },
			],
			expect: { picked: [id], moved: [{ shape: id, by }] },
		},
		{
			id: "I3",
			name: `a ${word} at 100% dragged from the same point without a click ends as the clicked drag`,
			app: "board",
			scene,
			pointer: "mouse",
			acts: [
				{ act: "zoom", zoom: 1 },
				{ act: "drag", from: { shape: id, part }, by },
			],
			expect: { picked: [id], moved: [{ shape: id, by }] },
		},
	)
}

// D1: a layer drawn on empty canvas moves at once, by a drag of itself. The text leaves its
// caret first (a press on words being typed is typing's, not a drag), and the design holds no
// ink of its own: the stroke is the whiteboard's to sweep.
for (const [tool, word] of [
	["box", "rectangle"],
	["ellipse", "ellipse"],
	["text", "text"],
] as const) {
	scenarios.push({
		id: "D1",
		name: `a ${word} drawn on empty canvas is moved by dragging it straight after`,
		app: "design",
		scene: "design-empty",
		pointer: "mouse",
		acts: [
			{ act: "tool", tool },
			{ act: "draw", from: { x: 420, y: 300 }, to: { x: 560, y: 380 }, name: "drawn" },
			...(tool === "text" ? [{ act: "click", at: { x: 760, y: 640 } } satisfies Act] : []),
			{ act: "drag", from: { shape: "drawn", part: "middle" }, by: [40, 20] },
		],
		expect: { moved: [{ shape: "drawn", by: [40, 20] }] },
	})
}

// D3: a drag in a frame that lays its layers out says where it will drop, from the first move.
scenarios.push(
	{
		id: "D3",
		name: "dragging a text in a stacking card shows its drop mark from the first move",
		app: "design",
		scene: "design-card",
		pointer: "mouse",
		acts: [{ act: "drag", from: { shape: "first", part: "middle" }, by: [0, 30] }],
		expect: { mark: true, excused: ["first"] },
	},
	// D4: a thin layer is carried, not resized.
	{
		id: "D4",
		name: "a 2px divider is moved, not resized",
		app: "design",
		scene: "design-divider",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { shape: "divider", part: "middle" } },
			{ act: "drag", from: { shape: "divider", part: "middle" }, by: [40, 0] },
		],
		expect: { picked: ["divider"], moved: [{ shape: "divider", by: [40, 0] }] },
	},
	...(["Page", "divider"] as const).map((picked): Scenario => ({
		id: "D21",
		name: `Alt measures the divider's insets with ${picked} selected`,
		app: "design",
		scene: "design-divider",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { shape: picked, part: "middle" } },
			{ act: "hover", at: { shape: picked === "Page" ? "divider" : "Page", part: "middle" } },
		],
		expect: { picked: [picked], altDistances: [40, 240, 150, 168] },
	})),
	{
		id: "KIR-1100",
		name: "a press on the frame name picks the unlocked frame",
		app: "design",
		scene: "design-card",
		pointer: "mouse",
		acts: [{ act: "click", at: { shape: "Card", part: "frame-name" } }],
		expect: { picked: ["Card"] },
	},
	{
		id: "KIR-1100",
		name: "a press on the frame name skips a locked frame",
		app: "design",
		scene: "design-card",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { button: "Lock Card" } },
			{ act: "click", at: { shape: "Card", part: "frame-name" } },
		],
		expect: { picked: [] },
	},
	{
		id: "KIR-1100",
		name: "a press on a locked SVG picks its frame",
		app: "design",
		scene: "design-icon",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { button: "Lock Tick" } },
			{ act: "click", at: { shape: "Tick", part: "middle" } },
		],
		expect: { picked: ["Icons"] },
	},
	{
		id: "KIR-1100",
		name: "a double-click opens the words of an unlocked text",
		app: "design",
		scene: "design-card",
		pointer: "mouse",
		acts: [{ act: "double", at: { shape: "first", part: "middle" } }],
		expect: { typing: true },
	},
	{
		id: "KIR-1100",
		name: "a double-click on locked text picks its card without opening the words",
		app: "design",
		scene: "design-card",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { button: "Lock first" } },
			{ act: "double", at: { shape: "first", part: "middle" } },
		],
		expect: { picked: ["Card"], typing: false },
	},
	{
		id: "KIR-1100",
		name: "a double-click picks nothing when both the text and its card are locked",
		app: "design",
		scene: "design-card",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { button: "Lock first" } },
			{ act: "click", at: { button: "Lock Card" } },
			{ act: "double", at: { shape: "first", part: "middle" } },
		],
		expect: { picked: [], typing: false },
	},
)

// W7: an arrow's end lands by the reach every press has, HIT screen pixels at every zoom, and on
// the member it is let go on, where that is in a group, not on the group. And an arrow
// double-pressed with Mod on its line opens its words (an elbow has no points to change).
for (const [zoom, said] of [
	[0.25, "25%"],
	[1, "100%"],
	[2, "200%"],
] as const) {
	scenarios.push({
		id: "W7",
		name: `an arrow let go 5px beside a box at ${said} has its end on the box`,
		app: "board",
		scene: "attach",
		pointer: "mouse",
		acts: [
			{ act: "zoom", zoom },
			{ act: "tool", tool: "arrow" },
			{
				act: "draw",
				from: { x: 600, y: 300 },
				to: { shape: "under", part: "reach-left" },
				name: "arrow",
			},
		],
		expect: { arrowEnds: { from: null, to: "under" } },
	})
}
scenarios.push(
	{
		id: "W7",
		name: "an arrow let go on a filled member of a group has its end on the member, not the group",
		app: "board",
		scene: "group-filled",
		pointer: "mouse",
		acts: [
			{ act: "zoom", zoom: 1 },
			{ act: "tool", tool: "arrow" },
			{
				act: "draw",
				from: { x: 700, y: 600 },
				to: { shape: "one", part: "middle" },
				name: "arrow",
			},
		],
		expect: { arrowEnds: { from: null, to: "one" } },
	},
	{
		id: "W7",
		name: "an arrow double-pressed with Mod on its line opens its words",
		app: "board",
		scene: "arrow-elbow",
		pointer: "mouse",
		acts: [
			{ act: "zoom", zoom: 1 },
			{ act: "double", at: { shape: "arrow", part: "top" }, mod: true },
		],
		expect: { picked: ["arrow"], typing: true },
	},

	// W8: a press with the comment tool reaches as far as any press. The whiteboard's bar offers no
	// comment tool, so the reducer alone makes this gesture.

	{
		id: "W8",
		name: "a press with the comment tool 5px beside an empty box asks the comment on the box",
		app: "board",
		scene: "rect-200",
		pointer: "mouse",
		only: "reducer",
		acts: [
			{ act: "tool", tool: "comment" },
			{ act: "click", at: { shape: "rect", part: "reach-left" } },
		],
		expect: { commentOn: "rect" },
	},
	{
		id: "W8",
		name: "a press with the comment tool 8px beside an empty box asks the comment on nothing",
		app: "board",
		scene: "rect-200",
		pointer: "mouse",
		only: "reducer",
		acts: [
			{ act: "tool", tool: "comment" },
			{ act: "click", at: { shape: "rect", part: "past-left" } },
		],
		expect: { commentOn: null },
	},

	// W9: the menu is asked where a press would land: inside the selection it keeps the selection
	// and is for the shape held; on empty canvas it is the page's own.

	{
		id: "W9",
		name: "a right click inside the selection keeps it, and the menu is for the shape held",
		app: "board",
		scene: "rect-200",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { shape: "rect", part: "middle" } },
			{ act: "menu", at: { shape: "rect", part: "middle" } },
		],
		expect: { picked: ["rect"], menu: { target: "rect", open: true } },
	},
	{
		id: "W9",
		name: "a right click on empty canvas clears the selection and opens the page's menu",
		app: "board",
		scene: "rect-200",
		pointer: "mouse",
		acts: [
			{ act: "click", at: { shape: "rect", part: "middle" } },
			{ act: "menu", at: { x: 900, y: 650 } },
		],
		expect: { picked: [], menu: { target: null, open: true } },
	},

	// W12: a picked line is bent by its middle: the middle carries the bend handle (KIR-783)
	{
		id: "W12",
		name: "a picked line's middle is the handle that bends it",
		app: "board",
		scene: "line-200",
		pointer: "mouse",
		acts: [{ act: "click", at: { shape: "line", part: "middle" } }],
		expect: {
			picked: ["line"],
			handles: [{ at: { shape: "line", part: "middle" }, name: "mid-0" }],
		},
	},
	// W11: an empty box with rounded corners is found by its rounded line, not by its box.

	{
		id: "W11",
		name: "an empty box with rounded corners is not picked at its box's corner: the shape below is",
		app: "board",
		scene: "rounded-over",
		pointer: "mouse",
		acts: [{ act: "click", at: { shape: "round-corner", part: "corner-nw" } }],
		expect: { picked: ["under"] },
	},
	{
		id: "W11",
		name: "an empty box with rounded corners is picked on its rounded side",
		app: "board",
		scene: "rounded-over",
		pointer: "mouse",
		acts: [{ act: "click", at: { shape: "round-corner", part: "corner-sw" } }],
		expect: { picked: ["round-corner"] },
	},

	// D1 for a path and a picture; D2 the cursor says what a drag will do; D5 what floats over the
	// canvas takes its own press.

	{
		id: "D1",
		name: "a path drawn with the pen on empty canvas is moved by dragging it straight after",
		app: "design",
		scene: "design-empty",
		pointer: "mouse",
		acts: [
			{ act: "tool", tool: "pen" },
			{
				act: "pen",
				// two points: the middle of its box is on its line, where a press is carried
				points: [
					{ x: 420, y: 300 },
					{ x: 560, y: 380 },
				],
				name: "drawn",
			},
			{ act: "drag", from: { shape: "drawn", part: "middle" }, by: [40, 20] },
		],
		expect: { moved: [{ shape: "drawn", by: [40, 20] }] },
	},
	{
		id: "D1",
		name: "a picture dropped on empty canvas is moved by dragging it straight after",
		app: "design",
		scene: "design-empty",
		pointer: "mouse",
		acts: [
			{ act: "dropPicture", at: { x: 420, y: 300 }, name: "dropped" },
			{ act: "drag", from: { shape: "dropped", part: "middle" }, by: [40, 20] },
		],
		expect: { moved: [{ shape: "dropped", by: [40, 20] }] },
	},
	{
		id: "D2",
		name: "the cursor over an unpicked frame's empty part says a box will be drawn, and over a layer says a move",
		app: "design",
		scene: "design-divider",
		pointer: "mouse",
		acts: [
			{ act: "hover", at: { shape: "Page", part: "middle" } },
			{ act: "hover", at: { shape: "divider", part: "middle" } },
		],
		expect: {
			cursors: [
				{ at: { shape: "Page", part: "middle" }, cursor: "crosshair" },
				{ at: { shape: "divider", part: "middle" }, cursor: "default" },
			],
		},
	},
)

/** The scenes the scenarios name, each seeded fresh for its scenario. */
export interface Scenes {
	readonly [name: string]: SceneSeed
}

/** A large empty box drawn round three filled ones, over them (rule 4's container). */
const ROUND_SCENE: SceneSeed = {
	app: "board",
	shapes: [
		...(["a", "b", "c"] as const).map((id, i) =>
			shape(id, "rect", AT.x + 30 + i * 90, AT.y + 30, 60, 60, FILLED),
		),
		shape("round", "rect", AT.x, AT.y, 300, 300),
	],
}

export const scenes: Scenes = {
	...DESIGN_SCENES,
	round: ROUND_SCENE,
	frame: FRAME_SCENE,
	group: GROUP_SCENE,
	// a group of filled boxes: a press on one finds it, not the group's box
	"group-filled": {
		app: "board",
		shapes: [
			shape("held", "group", 100, 100, 420, 220),
			shape("one", "rect", 120, 140, 100, 80, { parent: "held", ...FILLED }),
			shape("two", "rect", 260, 140, 100, 80, { parent: "held", ...FILLED }),
		],
	},
	over: OVER_SCENE,
	"filled-diamond-over": over("diamond"),
	"filled-ellipse-over": over("ellipse"),
	// a filled box with room round it, for an arrow's end to reach from beside it
	attach: { app: "board", shapes: [shape("under", "rect", 60, 60, 90, 70, FILLED)] },
	// an empty box with rounded corners over a filled one: its corner is the one below's
	"rounded-over": {
		app: "board",
		shapes: [
			shape("under", "rect", 8, 8, 92, 72, FILLED),
			shape("round-corner", "rect", 8, 8, 200, 150, { radius: 60 }),
		],
	},
	// an elbow arrow: a double press on its run has no points to change, so its words open
	"arrow-elbow": {
		app: "board",
		shapes: [
			shape("arrow", "arrow", 8, 83, 200, 100, {
				from: { x: 8, y: 83 },
				to: { x: 208, y: 183 },
				route: "elbow",
			}),
		],
	},
	thin: one("thin", "rect", 200, 6),
	// a straight line whose box is the line: a drag of its middle bends it there (W12), and the
	// box's own corner stays where it was
	...Object.fromEntries(
		(["line", "arrow"] as const).map((kind) => [
			`${kind}-straight`,
			{
				app: "board",
				shapes: [
					shape(kind, kind, 8, 83, 200, 0, {
						from: { x: 8, y: 83 },
						to: { x: 208, y: 83 },
					}),
				],
			} satisfies SceneSeed,
		]),
	),
	...Object.fromEntries(
		KINDS.flatMap((each) => SIZES.map(([w, h]) => [`${each.id}-${w}`, each.scene(w, h)])),
	),
}

export const contract: ReadonlyArray<Scenario> = scenarios
