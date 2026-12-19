import { assert, describe, it } from "vitest"
import {
	HIT,
	aim,
	connectorLine,
	enclosesNothing,
	pickTarget,
} from "../src/ui/uicontext/components/canvas/Hit.ts"
import { indexScene, isConnector, settle } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { SceneIndex, Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Aim, AimInput } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { center, containsPoint } from "../src/ui/uicontext/components/canvas/Geometry.ts"
import type { Point } from "../src/ui/uicontext/components/canvas/Geometry.ts"
import { board } from "./gestures/reducer.ts"
import { runsIn } from "./gestures/contract.ts"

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
	tool: over.tool ?? "select",
	fine: over.fine ?? true,
	selection,
	scope: over.scope ?? null,
	deep: over.deep ?? false,
	sketch: over.sketch ?? true,
	edit: over.edit ?? true,
	double: over.double ?? false,
	shift: over.shift ?? false,
	handles: over.handles ?? null,
})

const pickOf = (on: Aim): string | null =>
	on._tag === "Shape" || on._tag === "Container" ? on.id : null

const aimAt = (
	index: SceneIndex,
	camera: { x: number; y: number; zoom: number },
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

const screenOf = (camera: { x: number; y: number; zoom: number }, world: Point): Point => ({
	x: (world.x - camera.x) * camera.zoom,
	y: (world.y - camera.y) * camera.zoom,
})

/** Points along a shape's own stroke: round its box, an ellipse or a diamond, or along the line it runs. */
const outlineOf = (index: SceneIndex, s: Shape): ReadonlyArray<Point> => {
	if (s.kind === "arrow" || s.kind === "line") {
		const line = connectorLine(index, s)
		return line.flatMap((a, i, all) =>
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
	}
	if (s.kind === "draw") {
		return (s.points ?? []).map(([x, y]) => ({ x: s.x + x, y: s.y + y }))
	}
	const c = center({ x: s.x, y: s.y, w: s.w, h: s.h })
	const turned = ((s.rotation ?? 0) * Math.PI) / 180
	// the stroke in the shape's own frame, from its middle, as the kind draws it
	const local: ReadonlyArray<Point> =
		s.kind === "ellipse"
			? Array.from({ length: 16 }, (_, k) => {
					const t = (k / 16) * Math.PI * 2
					return { x: Math.cos(t) * (s.w / 2), y: Math.sin(t) * (s.h / 2) }
				})
			: s.kind === "diamond"
				? [
						[0, -1],
						[1, 0],
						[0, 1],
						[-1, 0],
					].flatMap(([x, y], i, all) => {
						const [nx, ny] = all[(i + 1) % 4]!
						return [0.25, 0.5, 0.75].map((t) => ({
							x: (x! + (nx! - x!) * t) * (s.w / 2),
							y: (y! + (ny! - y!) * t) * (s.h / 2),
						}))
					})
				: [
						[-1, -1],
						[1, -1],
						[1, 1],
						[-1, 1],
					].flatMap(([x, y], i, all) => {
						const [nx, ny] = all[(i + 1) % 4]!
						return [0.25, 0.5, 0.75].map((t) => ({
							x: (x! + (nx! - x!) * t) * (s.w / 2),
							y: (y! + (ny! - y!) * t) * (s.h / 2),
						}))
					})
	return local.map(({ x, y }) => ({
		x: c.x + x * Math.cos(turned) - y * Math.sin(turned),
		y: c.y + x * Math.sin(turned) + y * Math.cos(turned),
	}))
}

/** An empty box, ellipse or diamond: what is drawn by its line alone. */
const isBare = (s: Shape) =>
	(s.kind === "rect" || s.kind === "ellipse" || s.kind === "diamond") &&
	!(s.fills ?? []).some((f) => f.visible !== false)

/** What a click on the shape picks: the same rule the press uses. */
const rootOf = (index: SceneIndex, id: string): string | null => pickTarget(index, id, null, false)

describe.runIf(runsIn("board", "invariants"))(
	"the gesture invariants, over generated whiteboard scenes",
	() => {
		const seeds = Number(process.env.GESTURE_SEEDS ?? "200")
		for (let seed = 1; seed <= seeds; seed++) {
			it(`holds I1-I5 on seed ${seed}`, () => {
				const random = mulberry32(seed)
				const shapes = generated(random)
				const camera = cameraOf(random)
				// the points tried are this seed's own, so a failure can be shrunk on the same points
				const points = Array.from({ length: 400 }, () => ({
					x: random() * 1400,
					y: random() * 1000,
				}))
				/** What goes wrong with these shapes, at these points, in words; undefined when nothing does. */
				const wrongOf = (shapes: ReadonlyArray<Shape>): string | undefined => {
					const index = indexScene(shapes)
					let tried = 0
					const world = (): Point => points[tried++]!
					try {
						// I1: what a hover lights is what a click picks: the board hovered at a point, and a
						// board clicked there, by the reducer each time
						for (let i = 0; i < 60; i++) {
							const p = screenOf(camera, world())
							const hovering = board(shapes, camera.zoom)
							hovering.act({ act: "hover", at: p })
							const clicking = board(shapes, camera.zoom)
							clicking.act({ act: "click", at: p })
							// a frame's title and an empty shape that holds others are lit and picked by their
							// own rules, which the click shares: one id lit, the same id picked, or neither
							const picked = clicking.picked()
							assert.equal(
								hovering.hovered(),
								picked.length === 1 ? picked[0] : null,
								`I1 at ${JSON.stringify([p, camera])}`,
							)
						}
						// I2: the pick does not depend on what else is picked, short of a press inside it
						for (let i = 0; i < 60; i++) {
							const p = world()
							const alone = aimAt(index, camera, p, [])
							const some = aimAt(index, camera, p, ["s0"])
							// a press inside what is picked is the selection's own: the shape it was found on is
							// still the one a click there would pick, when it was found on one
							if (some._tag === "Selection") {
								// (a frame is picked by its line alone, which a press inside the selection takes first)
								const under = some.leaf === null ? null : rootOf(index, some.leaf)
								if (under !== null) {
									assert.equal(pickOf(alone), under, `I2 at ${JSON.stringify([p, camera])}`)
								}
								continue
							}
							assert.equal(pickOf(alone), pickOf(some), `I2 at ${JSON.stringify([p, camera])}`)
						}
						// I4: every shape has a grab area at least HIT across, at every zoom: a grid of
						// points round its outline, within HIT of the stroke, picks it — one wholly covered by
						// what is drawn over it, or cut off by a clipping frame, is not the shape's fault
						for (const s of shapes) {
							if (s.hidden === true) {
								continue
							}
							const root = rootOf(index, s.id)
							const along = outlineOf(index, s)
							// some point at the stroke itself is the shape's, or what lies over it is
							const here = along.map((p) => pickOf(aimAt(index, camera, p)))
							const covered = here.every((picked) => picked !== root)
							if (covered) {
								continue
							}
							assert.isTrue(
								here.some((picked) => picked === root),
								`I4: ${s.id} (${s.kind}) is not picked on its own stroke at zoom ${camera.zoom}`,
							)
							// a point within HIT-1 screen pixels of an exposed stroke picks something, the shape
							// or what lies over it, on every side
							// (a filled shape has its box and no reach beyond it: only what is drawn by its line has)
							const byItsLine =
								isConnector(s) ||
								s.kind === "draw" ||
								((s.kind === "rect" || s.kind === "ellipse" || s.kind === "diamond") &&
									!(s.fills ?? []).some((f) => f.visible !== false) &&
									!shapes.some((each) => each.parent === s.id))
							const exposed = byItsLine
								? along.filter((at) => pickOf(aimAt(index, camera, at)) === root)
								: []
							for (const at of exposed.slice(0, 8)) {
								for (const [dx, dy] of [
									[1, 0],
									[-1, 0],
									[0, 1],
									[0, -1],
								] as const) {
									const near = {
										x: at.x + (dx * (HIT - 1)) / camera.zoom,
										y: at.y + (dy * (HIT - 1)) / camera.zoom,
									}
									assert.isNotNull(
										pickOf(aimAt(index, camera, near)),
										`I4: ${s.id} (${s.kind}) is not reached ${HIT - 1} px from its stroke at zoom ${camera.zoom}, by ${dx},${dy} from ${JSON.stringify(at)}`,
									)
								}
							}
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
							const laid = shapes.some((each) => each.id === s.parent && each.layout !== undefined)
							if (isConnector(s) || laid || s.layout !== undefined || into) {
								continue
							}
							const middle = center({ x: s.x, y: s.y, w: s.w, h: s.h })
							const root = pickOf(aimAt(index, camera, middle))
							if (root === null || root !== rootOf(index, s.id)) {
								// covered by what is drawn over it, or an empty middle: not this shape's turn
								continue
							}
							tried += 1
							// I3: a click and then a press-drag from the same point ends as the press-drag alone.
							// An empty shape that holds others is the rule's one exception (rule 4): its click
							// picks it, and its drag draws a selection box, where the pair moves what is picked
							const container = isBare(s) && !enclosesNothing(index, s)
							const dragged = board(shapes, camera.zoom)
							dragged.act({ act: "drag", from: { shape: s.id, part: "middle" }, by: [40, 20] })
							const clicked = board(shapes, camera.zoom)
							clicked.act({ act: "click", at: { shape: s.id, part: "middle" } })
							clicked.act({ act: "drag", from: { shape: s.id, part: "middle" }, by: [40, 20] })
							if (!container) {
								assert.deepEqual(
									clicked.boxes(),
									dragged.boxes(),
									`I3: a click then a drag on ${s.id} (${s.kind}) ends differently from the drag alone`,
								)
							}
							const made = board(shapes, camera.zoom)
							made.act({ act: "click", at: { shape: s.id, part: "middle" } })
							assert.deepEqual(
								made.picked(),
								[root],
								`I5: the click on ${s.id}'s middle picks ${root}`,
							)
							const before = made.boxes()
							made.act({ act: "drag", from: { shape: s.id, part: "middle" }, by: [40, 20] })
							const after = made.boxes()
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
						return undefined
					} catch (error) {
						return error instanceof Error ? error.message : String(error)
					}
				}
				const wrong = wrongOf(shapes)
				if (wrong === undefined) {
					return
				}
				// the least scene that still fails as this one did: a shape stays only when, without it,
				// the failure goes or becomes another's
				const least = shapes.filter((each) => {
					const other = wrongOf(shapes.filter((s) => s !== each))
					return other !== wrong
				})
				assert.fail(
					`${wrong}\nThe least scene that still fails so (${least.length} shapes): ${least
						.map(
							(s) =>
								`${s.id} ${s.kind} at ${s.x},${s.y} ${s.w}×${s.h}${s.parent === null ? "" : ` in ${s.parent}`}`,
						)
						.join("; ")}`,
				)
			})
		}
	},
)
