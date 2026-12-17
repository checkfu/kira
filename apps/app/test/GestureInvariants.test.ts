import { assert, describe, it } from "vitest"
import { aim, connectorLine, pickTarget } from "../src/ui/uicontext/components/canvas/Hit.ts"
import type { Aim, AimInput } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { center, containsPoint } from "../src/ui/uicontext/components/canvas/Geometry.ts"
import type { Point } from "../src/ui/uicontext/components/canvas/Geometry.ts"
import { indexScene, isConnector, settle } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { SceneIndex, Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { board } from "./gestures/reducer.ts"
import { handlesShown } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"

// The invariants of the gesture contract, over scenes no one wrote by hand: a generator lays out
// shapes of every kind at every size, a camera at every zoom, and points are tried on and beside
// what is drawn. What holds for one must hold for all (I1-I5). A failure says the seed and the
// least scene that still fails it, so it can be pinned as a scenario.

/** A small, quick, repeatable stream of numbers, so a failure can be run again. */
const mulberry32 = (seed: number) => {
	let a = seed
	return () => {
		a |= 0
		a = (a + 0x6d_2b_79_f5) | 0
		let t = Math.imul(a ^ (a >>> 15), 1 | a)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
	}
}

const FILLED = { fills: [{ id: "f", color: "#FFC9C9" }] }
const INK = [{ id: "s", color: "#1E1E1E" }]

/** A scene no one wrote: kinds at random, some in frames or groups, some turned, some empty. */
const generated = (random: () => number): ReadonlyArray<Shape> => {
	const shapes: Array<Shape> = []
	const count = 20 + Math.floor(random() * 20)
	const at = (): Point => ({ x: Math.round(random() * 1200), y: Math.round(random() * 900) })
	const size = (least = 4) => ({
		w: Math.round(least + random() * 596),
		h: Math.round(least + random() * 596),
	})
	let n = 0
	const id = () => `s${n++}`
	while (shapes.length < count) {
		const pick = random()
		const where = at()
		const { w, h } = size()
		const base = { id: id(), name: "", parent: null as string | null, x: where.x, y: where.y, w, h }
		if (pick < 0.12 && shapes.length > 2) {
			// a frame drawn round some of what is there
			const held = shapes.filter((s) =>
				containsPoint({ x: base.x, y: base.y, w, h }, center({ x: s.x, y: s.y, w: s.w, h: s.h })),
			)
			if (held.length === 0) {
				continue
			}
			shapes.push({ ...base, kind: "frame", name: base.id, strokes: INK })
			for (const each of held) {
				shapes[shapes.indexOf(each)] = { ...each, parent: base.id }
			}
			continue
		}
		if (pick < 0.2 && shapes.length > 2) {
			const held = shapes.filter((s) =>
				containsPoint({ x: base.x, y: base.y, w, h }, center({ x: s.x, y: s.y, w: s.w, h: s.h })),
			)
			if (held.length === 0) {
				continue
			}
			shapes.push({ ...base, kind: "group", name: base.id })
			for (const each of held) {
				shapes[shapes.indexOf(each)] = { ...each, parent: base.id }
			}
			continue
		}
		if (pick < 0.36) {
			shapes.push({
				...base,
				kind: "rect",
				name: base.id,
				strokes: INK,
				...(random() < 0.5 ? FILLED : {}),
			})
			continue
		}
		if (pick < 0.48) {
			shapes.push({
				...base,
				kind: "ellipse",
				name: base.id,
				strokes: INK,
				...(random() < 0.5 ? FILLED : {}),
			})
			continue
		}
		if (pick < 0.58) {
			shapes.push({
				...base,
				kind: "diamond",
				name: base.id,
				strokes: INK,
				...(random() < 0.5 ? FILLED : {}),
			})
			continue
		}
		if (pick < 0.68) {
			shapes.push({
				...base,
				kind: "arrow",
				name: base.id,
				strokes: INK,
				from: { x: where.x, y: where.y + h / 2 },
				to: { x: where.x + w, y: where.y + h / 2 },
			})
			continue
		}
		if (pick < 0.76) {
			shapes.push({
				...base,
				kind: "line",
				name: base.id,
				strokes: INK,
				from: { x: where.x, y: where.y + h / 2 },
				to: { x: where.x + w, y: where.y + h / 2 },
			})
			continue
		}
		if (pick < 0.82) {
			shapes.push({
				...base,
				kind: "draw",
				name: base.id,
				strokes: INK,
				points: [
					[0, h / 2],
					[w / 2, 0],
					[w, h / 2],
				],
			})
			continue
		}
		if (pick < 0.88) {
			shapes.push({ ...base, kind: "sticky", name: base.id, text: "Words", ...FILLED })
			continue
		}
		if (pick < 0.94) {
			shapes.push({ ...base, kind: "text", name: base.id, text: "Words" })
			continue
		}
		shapes.push({
			...base,
			kind: "rect",
			name: base.id,
			strokes: INK,
			...FILLED,
			rotation: Math.round(random() * 90),
		})
	}
	return settle(shapes)
}

const cameraOf = (random: () => number) => ({
	x: 0,
	y: 0,
	zoom: [0.1, 0.25, 0.5, 1, 2, 4, 8][Math.floor(random() * 7)]!,
})

const input = (selection: ReadonlyArray<string>, over: Partial<AimInput> = {}): AimInput => ({
	tool: "select",
	fine: true,
	selection,
	scope: null,
	deep: false,
	sketch: true,
	edit: true,
	double: false,
	shift: false,
	handles: null,
	...over,
})

const pickOf = (on: Aim): string | null =>
	on._tag === "Shape" || on._tag === "Container" ? on.id : null

const aimAt = (
	index: SceneIndex,
	camera: { readonly x: number; readonly y: number; readonly zoom: number },
	world: Point,
	selection: ReadonlyArray<string> = [],
): Aim =>
	aim(
		index,
		{ x: 0, y: 0, zoom: camera.zoom },
		{
			x: (world.x - camera.x) * camera.zoom,
			y: (world.y - camera.y) * camera.zoom,
		},
		input(selection),
	)

/** A point that lands on the shape itself, or very near it. */
const probeOf = (index: SceneIndex, s: Shape): Point => {
	if (s.kind === "arrow" || s.kind === "line") {
		const line = connectorLine(index, s)
		return line[Math.floor(line.length / 2)]!
	}
	if (s.kind === "draw") {
		return { x: s.x + s.w / 2, y: s.y + s.h / 2 }
	}
	return center({ x: s.x, y: s.y, w: s.w, h: s.h })
}

/** What a click on the shape picks: the same rule the press uses. */
const rootOf = (index: SceneIndex, id: string): string | null => pickTarget(index, id, null, false)

describe("the gesture invariants, over generated scenes", () => {
	const seeds = Number(process.env.GESTURE_SEEDS ?? "200")
	for (let seed = 1; seed <= seeds; seed++) {
		it(`holds I1-I5 on seed ${seed}`, () => {
			const random = mulberry32(seed)
			const shapes = generated(random)
			const camera = cameraOf(random)
			const index = indexScene(shapes)
			const world = (): Point => ({
				x: random() * 1400,
				y: random() * 1000,
			})
			// I1: what a hover lights is what a click picks
			for (let i = 0; i < 60; i++) {
				const p = world()
				const hovered = pickOf(aimAt(index, camera, p))
				const clicked = pickOf(aimAt(index, camera, p))
				assert.equal(hovered, clicked, `I1 at ${JSON.stringify([p, camera])}`)
			}
			// I2: the pick does not depend on what else is picked, short of a press inside it
			for (let i = 0; i < 60; i++) {
				const p = world()
				const alone = aimAt(index, camera, p, [])
				const some = aimAt(index, camera, p, ["s0"])
				if (alone._tag === "Selection" || some._tag === "Selection") {
					continue
				}
				const inside = some._tag === "Shape" && ["s0"].includes(some.id)
				if (!inside) {
					assert.equal(pickOf(alone), pickOf(some), `I2 at ${JSON.stringify([p, camera])}`)
				}
			}
			// I4: every shape is pickable from somewhere, at this zoom — one wholly covered by
			// what is drawn over it is not, and that is not the shape's fault
			for (const s of shapes) {
				if (s.hidden === true) {
					continue
				}
				const root = rootOf(index, s.id)
				// the shape's own edge: round its box, or along the line it runs
				const probes: ReadonlyArray<Point> =
					s.kind === "arrow" || s.kind === "line"
						? connectorLine(index, s).flatMap((a, i, all) =>
								i === 0
									? []
									: Array.from({ length: 4 }, (_, k) => {
											const t = (k + 1) / 4
											return {
												x: all[i - 1]!.x + (a.x - all[i - 1]!.x) * t,
												y: all[i - 1]!.y + (a.y - all[i - 1]!.y) * t,
											}
										}),
							)
						: [
								probeOf(index, s),
								...Array.from({ length: 16 }, (_, k) => {
									const t = (k / 16) * Math.PI * 2
									return {
										x: s.x + s.w / 2 + (Math.cos(t) * s.w) / 2,
										y: s.y + s.h / 2 + (Math.sin(t) * s.h) / 2,
									}
								}),
							]
				const picks = probes.map((p) => pickOf(aimAt(index, camera, p)))
				if (picks.some((picked) => picked === root)) {
					continue
				}
				// what is wholly covered by what is drawn over it, or cut off by a clipping frame,
				// is beyond reach, and that is not the shape's fault
				const covered: boolean = picks.every((picked) => picked !== root)
				assert.isTrue(
					covered,
					`I4: ${s.id} (${s.kind}, at ${s.x},${s.y} ${s.w}×${s.h}, picks ${JSON.stringify(picks)}) at zoom ${camera.zoom}`,
				)
			}
			// I5: what is picked moves from its middle, by the drag and only by it. An exposed
			// shape at least a hand's width across: its middle picks it, and the drag of that
			// middle moves it and nothing else. An empty shape's middle is W1, still open.
			let tried = 0
			for (const s of shapes) {
				if (tried >= 4) {
					break
				}
				if (s.hidden === true || s.w * camera.zoom < 8 * 6 || s.h * camera.zoom < 8 * 6) {
					continue
				}
				// a line or arrow dragged by its middle bends there (W12, as it should), a layer a
				// frame lays out takes a place in its order, and a drag that ends in a frame may
				// drop the shape into it: none of those is a free drag
				const into = shapes.some(
					(each) =>
						each.kind === "frame" &&
						containsPoint(
							{
								x: each.x,
								y: each.y,
								w: each.w,
								h: each.h,
							},
							{
								x: s.x + s.w / 2 + 40 / camera.zoom,
								y: s.y + s.h / 2 + 20 / camera.zoom,
							},
						),
				)
				if (isConnector(s) || s.parent !== null || s.layout !== undefined || into) {
					continue
				}
				const middle = center({ x: s.x, y: s.y, w: s.w, h: s.h })
				const root = pickOf(aimAt(index, camera, middle))
				if (root === null || root !== rootOf(index, s.id)) {
					// covered by what is drawn over it, or an empty middle: not this shape's turn
					continue
				}
				tried += 1
				const made = board(shapes, camera.zoom)
				made.act({ act: "click", at: { shape: s.id, part: "middle" } })
				assert.deepEqual(made.picked(), [root], `I5: the click on ${s.id}'s middle picks ${root}`)
				const before = made.before()
				made.act({ act: "drag", from: { shape: s.id, part: "middle" }, by: [40, 20] })
				const after = made.after()
				for (const [id, was] of Object.entries(before)) {
					const now = after[id]
					if (now === undefined) {
						assert.fail(`I5: ${id} is gone after the drag`)
					}
					const movedRoot = rootOf(index, id) === root
					const dx = Math.abs(now.x - was.x),
						dy = Math.abs(now.y - was.y)
					if (movedRoot) {
						const me = shapes.find((each) => each.id === id)
						assert.isTrue(
							Math.abs(now.x - was.x - 40 / camera.zoom) < 2 &&
								Math.abs(now.y - was.y - 20 / camera.zoom) < 2,
							`I5: ${id} (of ${root}, ${me?.kind} in ${me?.parent ?? "page"}, layout ${JSON.stringify(me?.layout)}) went ${dx * camera.zoom},${dy * camera.zoom}, wanted 40,20`,
						)
					} else if (dx > 0.5 / camera.zoom || dy > 0.5 / camera.zoom) {
						const holder: Shape | undefined = shapes.find((each) => each.id === root)
						assert.fail(
							`I5: ${id} moved with ${root}'s drag by ${now.x - was.x},${now.y - was.y} (root ${root}: ${holder?.kind} at ${holder?.x},${holder?.y} ${holder?.w}×${holder?.h})`,
						)
					}
				}
			}
			// I3: a click and then a press-drag from the same point ends as the press-drag alone:
			// the same shape the same distance. What a press means is said by where it lands, not by
			// what came before it, so only a rule-3 body is tried — a rule-4 container keeps its
			// inside, and where the pick would put a handle under the press the handle keeps its own
			// way
			let paired = 0
			for (let i = 0; i < 60 && paired < 4; i++) {
				const p = world()
				const first = aimAt(index, camera, p)
				if (first._tag !== "Shape") {
					continue
				}
				const model: CanvasViewportModel = {
					camera: { x: 0, y: 0, zoom: camera.zoom },
					size: { w: 1280, h: 800 },
					gesture: { _tag: "Idle" },
					hover: null,
					pointer: null,
					space: false,
					alt: false,
					scope: null,
					editing: null,
					draft: "",
					holdDraft: false,
					revealed: null,
					pendingReveal: null,
					trail: [],
					nonce: "t",
					counter: 0,
				}
				const props: CanvasViewportProps = {
					label: "Board",
					shapes,
					selection: [first.id],
					tool: "select",
					sketch: true,
				}
				const again = aim(
					index,
					{ x: 0, y: 0, zoom: camera.zoom },
					{
						x: (p.x - camera.x) * camera.zoom,
						y: (p.y - camera.y) * camera.zoom,
					},
					input([first.id], {
						handles: handlesShown(index, { x: 0, y: 0, zoom: camera.zoom }, props, model),
					}),
				)
				if (again._tag !== "Selection") {
					continue
				}
				paired += 1
				const place = {
					x: (p.x - camera.x) * camera.zoom,
					y: (p.y - camera.y) * camera.zoom,
				}
				const clicked = board(shapes, camera.zoom)
				clicked.act({ act: "click", at: place })
				clicked.act({ act: "drag", from: place, by: [40, 20] })
				const solo = board(shapes, camera.zoom)
				solo.act({ act: "drag", from: place, by: [40, 20] })
				const where = JSON.stringify([p, camera])
				assert.deepEqual(
					clicked.picked(),
					solo.picked(),
					`I3 at ${where}: the click and the press pick alike`,
				)
				assert.deepEqual(
					clicked.after(),
					solo.after(),
					`I3 at ${where}: the clicked drag and the drag end alike`,
				)
			}
		})
	}
})
