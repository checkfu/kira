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
