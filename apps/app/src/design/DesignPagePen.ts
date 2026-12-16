import { pointsOf, Mode, pointsClosed, penAway, NEW_PEN, penOf } from "./Mode.ts"
import { turnedPoint, reachOf, pulled, squared } from "./PathHandles.ts"
import { pathIn, inDrawing, withPoint, withoutPoint } from "./PathEdit.ts"
import { along } from "./Turn.ts"
import { halved } from "./Pixels.ts"
import { readFile } from "./DesignPageRead.ts"
import { CLOSE_REACH } from "./Pen.ts"
import { endUnder } from "./PenOn.ts"
import { released } from "./Drag.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"
import { backToCanvas, penTo } from "./DesignPageParts.ts"

/** What the design page does on each message of the pen group: one handler for each. */
export const penUpdates = {
	OpenedPath: DesignPageSpec.update("OpenedPath", ($, { layer }) => {
		const { openPoints } = scopeOf($)
		return openPoints(layer)
	}),
	PointTurned: DesignPageSpec.update("PointTurned", ($, { index }) => {
		const { layers, writePoints } = scopeOf($)
		const editing = pointsOf($.model.mode)
		const layer = layers.find((each) => each.id === editing?.layer)
		const point = editing === null ? undefined : turnedPoint(editing.points, editing.closed, index)
		return editing === null || layer === undefined || point === undefined
			? $.model
			: writePoints(
					{
						...editing,
						points: editing.points.map((each, at) => (at === index ? point : each)),
						current: index,
					},
					layer,
				)
	}),
	HandlePressed: DesignPageSpec.update("HandlePressed", ($, { side }) => {
		const editing = pointsOf($.model.mode)
		const index = editing?.current ?? null
		const from = index === null ? undefined : editing?.points[index]
		return editing === null || index === null || from === undefined
			? $.model
			: $.evolve({
					mode: Mode.Editing({ points: { ...editing, held: { index, from, side } } }),
				})
	}),
	PointPressed: DesignPageSpec.update("PointPressed", ($, { index }) => {
		const editing = pointsOf($.model.mode)
		const from = editing?.points[index]
		return editing === null || from === undefined
			? $.model
			: $.evolve({
					mode: Mode.Editing({
						points: { ...editing, held: { index, from }, current: index },
					}),
				})
	}),
	PointAdded: DesignPageSpec.update("PointAdded", ($, { x, y }) => {
		const { layers } = scopeOf($)
		const editing = pointsOf($.model.mode)
		const layer = layers.find((each) => each.id === editing?.layer)
		const read = layer === undefined ? undefined : pathIn(layer.content)
		const { box, lie } = $.model
		const at =
			read === undefined || box === null || lie === null
				? undefined
				: inDrawing(lie, box, read.box, x, y)
		const more =
			editing === null || at === undefined
				? undefined
				: withPoint(editing.points, editing.closed, at)
		const from = more?.points[more.index]
		return editing === null || more === undefined || from === undefined
			? $.model
			: $.evolve({
					mode: Mode.Editing({
						points: {
							...editing,
							points: [...more.points],
							held: { index: more.index, from },
							current: more.index,
						},
					}),
				})
	}),
	PointDeleted: DesignPageSpec.update("PointDeleted", ($) => {
		const { layers, writePoints } = scopeOf($)
		const editing = pointsOf($.model.mode)
		const layer = layers.find((each) => each.id === editing?.layer)
		const fewer =
			editing === null || editing.current === null
				? undefined
				: withoutPoint(editing.points, editing.closed, editing.current)
		return editing === null || layer === undefined || fewer === undefined
			? $.model
			: writePoints({ ...editing, points: [...fewer], current: null }, layer)
	}),
	PointDragged: DesignPageSpec.update("PointDragged", ($, { dx, dy, shift, alt }) => {
		const { layers, whole } = scopeOf($)
		const editing = pointsOf($.model.mode)
		const layer = layers.find((each) => each.id === editing?.layer)
		const read = layer === undefined ? undefined : pathIn(layer.content)
		const lie = $.model.lie
		if (
			editing === null ||
			editing.held === null ||
			read === undefined ||
			lie === null ||
			lie.width === 0 ||
			lie.height === 0
		) {
			return $.model
		}
		const { index, from, side } = editing.held
		// along the drawing's own sides, however it or its frames are turned
		const by = along(lie, dx, dy)
		const go = {
			x: (by.dx * read.box.width) / lie.width,
			y: (by.dy * read.box.height) / lie.height,
		}
		const reach = side === undefined ? go : reachOf(from, side)
		const to = { x: reach.x + go.x, y: reach.y + go.y }
		const point =
			side === undefined
				? halved({ ...from, x: from.x + go.x, y: from.y + go.y }, whole, {
						x: read.box.x,
						y: read.box.y,
						across: lie.width / read.box.width / $.model.camera.zoom,
						down: lie.height / read.box.height / $.model.camera.zoom,
					})
				: pulled(from, side, shift === true ? squared(to) : to, alt === true)
		return $.evolve({
			mode: Mode.Editing({
				points: {
					...editing,
					points: editing.points.map((each, at) => (at === index ? point : each)),
				},
			}),
		})
	}),
	PointReleased: DesignPageSpec.update("PointReleased", ($) => {
		const { layers, writePoints } = scopeOf($)
		const editing = pointsOf($.model.mode)
		const layer = layers.find((each) => each.id === editing?.layer)
		return editing === null || layer === undefined ? $.model : writePoints(editing, layer)
	}),
	PointsDone: DesignPageSpec.update("PointsDone", ($) => {
		return $.evolve({ mode: pointsClosed }).run(backToCanvas())
	}),
	ToggledPen: DesignPageSpec.update("ToggledPen", ($) => {
		const { enter } = scopeOf($)
		return $.model.mode._tag === "Drawing"
			? $.evolve({ mode: penAway })
			: readFile($.queries)?.archived === true
				? $.model
				: enter(Mode.Drawing({ pen: NEW_PEN }))
	}),
	PenPressed: DesignPageSpec.update("PenPressed", ($, { x, y, frame, shift, drawings }) => {
		const { layers, whole, endPen } = scopeOf($)
		const pen = penOf($.model.mode)
		if (pen === null) {
			return $.model
		}
		const camera = $.model.camera
		const [first] = pen.points
		// a press on the first point closes the path
		if (
			first !== undefined &&
			pen.points.length > 2 &&
			Math.hypot((first.x - camera.x) * camera.zoom - x, (first.y - camera.y) * camera.zoom - y) <=
				CLOSE_REACH
		) {
			return endPen(true).run(backToCanvas())
		}
		// an end of a path already drawn: the pen goes on with that path, from there
		const place = { x: x / camera.zoom + camera.x, y: y / camera.zoom + camera.y }
		const onto =
			first !== undefined || pen.onto !== undefined
				? undefined
				: endUnder(
						place,
						(drawings ?? []).map(({ layer, box, lie }) => ({
							layer,
							box: {
								x: box.x / camera.zoom + camera.x,
								y: box.y / camera.zoom + camera.y,
								width: box.width / camera.zoom,
								height: box.height / camera.zoom,
							},
							lie: {
								width: lie.width / camera.zoom,
								height: lie.height / camera.zoom,
								turn: lie.turn,
							},
						})),
						(id) => layers.find((each) => each.id === id)?.content,
						camera.zoom,
					)
		if (onto !== undefined) {
			return $.evolve({
				error: null,
				mode: Mode.Drawing({
					pen: { ...pen, points: [...onto.points], onto: onto.drawing, held: false },
				}),
			})
		}
		// a path begun where no frame was keeps to a frame of its own
		const into =
			pen.points.length > 0
				? pen.frame
				: frame === null
					? null
					: {
							id: frame.id,
							x: (frame.left + frame.borderLeft * camera.zoom) / camera.zoom + camera.x,
							y: (frame.top + frame.borderTop * camera.zoom) / camera.zoom + camera.y,
						}
		const point = { ...halved(penTo(pen, place, shift === true), whole), hx: 0, hy: 0 }
		return $.evolve({
			error: null,
			mode: Mode.Drawing({
				pen: { ...pen, frame: into, points: [...pen.points, point], held: true },
			}),
		})
	}),
	PenDragged: DesignPageSpec.update("PenDragged", ($, { x, y, shift, alt }) => {
		const pen = penOf($.model.mode)
		const last = pen?.points.at(-1)
		if (pen === null || last === undefined || !pen.held) {
			return $.model
		}
		const camera = $.model.camera
		const to = {
			x: x / camera.zoom + camera.x - last.x,
			y: y / camera.zoom + camera.y - last.y,
		}
		const point = pulled(last, "out", shift === true ? squared(to) : to, alt === true)
		return $.evolve({
			mode: Mode.Drawing({ pen: { ...pen, points: [...pen.points.slice(0, -1), point] } }),
		})
	}),
	PenReleased: DesignPageSpec.update("PenReleased", ($) => {
		return $.model.mode._tag === "Drawing"
			? $.evolve({ mode: Mode.Drawing({ pen: { ...$.model.mode.pen, held: false } }) })
			: $.model
	}),
	PenHovered: DesignPageSpec.update("PenHovered", ($, { at, shift }) => {
		const pen = penOf($.model.mode)
		if (pen === null) {
			return $.model
		}
		const { x, y, zoom } = $.model.camera
		const to =
			at === null ? null : penTo(pen, { x: at.x / zoom + x, y: at.y / zoom + y }, shift === true)
		return $.evolve({
			mode: Mode.Drawing({
				pen: {
					...pen,
					at: to === null ? null : { x: (to.x - x) * zoom, y: (to.y - y) * zoom },
				},
			}),
		})
	}),
	PenKey: DesignPageSpec.update("PenKey", ($, { key }) => {
		const { endPen } = scopeOf($)
		const pen = penOf($.model.mode)
		if (pen === null) {
			return $.model
		}
		if (key === "Backspace") {
			const points = pen.points.slice(0, -1)
			return $.evolve({
				mode: Mode.Drawing({
					// with none left it is a pen freshly taken up
					pen: points.length === 0 ? { ...NEW_PEN, at: pen.at } : { ...pen, points },
				}),
			})
		}
		// Enter keeps what is drawn; Escape too, and puts the pen away when nothing is
		return pen.points.length > 1
			? endPen(false).run(backToCanvas())
			: key === "Escape"
				? $.evolve({ mode: penAway }).run(backToCanvas())
				: $.model
	}),
	GaveUp: DesignPageSpec.update("GaveUp", ($) => {
		const { untold } = scopeOf($)
		return $.evolve({ drag: released, resizing: null, guides: [] }).run(...untold())
	}),
}
