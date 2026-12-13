// Turning a layer by the handle above it: the angle from the layer's middle to the pointer, as
// on a clock face, added to how it was turned when the handle was pressed.

/** How far above the selected layer its turning handle is, in the stage's pixels. */
export const TURN_REACH = 20

/** With shift held, a turn goes in steps this big, in degrees. */
const STEP = 15

/** How a layer is turned, in degrees, from its rotate style; 0 for one it can't read. */
export const turnOf = (rotate: string | undefined): number => {
	const read = /^(-?\d+(?:\.\d+)?)(deg|turn|rad)?$/u.exec((rotate ?? "").trim())
	const value = Number(read?.[1] ?? 0)
	const unit = read?.[2] ?? "deg"
	return read === null
		? 0
		: unit === "turn"
			? value * 360
			: unit === "rad"
				? (value * 180) / Math.PI
				: value
}

/**
 * The layer's turn, in whole degrees within one turn either way, after the handle pressed
 * `reach` above its middle was carried by dx and dy, from `from` degrees.
 */
export const turned = (
	from: number,
	reach: number,
	dx: number,
	dy: number,
	stepped: boolean,
): number => {
	const angle = (Math.atan2(dx, reach - dy) * 180) / Math.PI
	const raw = from + angle
	const whole = stepped ? Math.round(raw / STEP) * STEP : Math.round(raw)
	const within = (((whole % 360) + 540) % 360) - 180
	return within === -180 ? 180 : within
}

/**
 * How a layer lies on the stage: its own width and height before any turn, in the stage's
 * pixels, and how far it is turned in all, its frames' turns with its own. The box it is
 * measured in is only what holds it; its middle is the layer's middle whatever the turn.
 */
export interface Lie {
	readonly width: number
	readonly height: number
	readonly turn: number
}

/** A move across the stage, said along the layer's own sides: undone of its turn. */
export const along = (lie: { readonly turn: number }, dx: number, dy: number) => {
	const angle = (-lie.turn * Math.PI) / 180
	const cos = Math.cos(angle)
	const sin = Math.sin(angle)
	return { dx: dx * cos - dy * sin, dy: dx * sin + dy * cos }
}

/** Where a place in the layer, from its middle along its own sides, is on the stage. */
export const onStage = (
	lie: { readonly turn: number },
	middle: { readonly x: number; readonly y: number },
	x: number,
	y: number,
) => {
	const back = along({ turn: -lie.turn }, x, y)
	return { x: middle.x + back.dx, y: middle.y + back.dy }
}

/**
 * Where a layer's handles go: its own frame, about the middle of the box that holds it, to be
 * turned as the layer is. With nothing known of how it lies, the box itself, upright.
 */
export const framed = (
	box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
	lie: Lie | null,
) =>
	lie === null
		? { ...box, turn: 0 }
		: {
				x: box.x + box.width / 2 - lie.width / 2,
				y: box.y + box.height / 2 - lie.height / 2,
				width: lie.width,
				height: lie.height,
				turn: lie.turn,
			}
