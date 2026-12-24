import type { Drawn } from "./CanvasHtml.ts"
import { isMotionName, motionsNamed, sameSteps } from "./Motion.ts"
import type { Motion, MotionSteps } from "./Motion.ts"

// The motions a drawing brings, among those the design has: as its tokens are (DrawnTokens.ts), one
// the design has as something else keeps its steps there, and what is drawn plays another.

export interface Moved {
	/** as the drawing calls it, which a design may not be able to */
	readonly name: string
	readonly steps: MotionSteps
}

/** `fadeIn` as a design calls it: `fade-in`. */
const asNamed = (name: string): string => {
	const plain = name
		.replaceAll(/([a-z0-9])([A-Z])/gu, "$1-$2")
		.replaceAll(/[^A-Za-z0-9]+/gu, "-")
		.replaceAll(/^[^A-Za-z]+|-+$/gu, "")
		.toLowerCase()
		.slice(0, 36)
	return isMotionName(plain) ? plain : `motion-${plain}`.slice(0, 36).replace(/-+$/u, "")
}

export const motionsBrought = (
	held: ReadonlyArray<Motion>,
	brought: ReadonlyArray<Moved>,
): {
	readonly made: ReadonlyArray<Moved>
	/** what each motion the drawing may play goes by in the design */
	readonly named: ReadonlyMap<string, string>
} => {
	const by = new Map(held.map(({ name, steps }) => [name, steps]))
	const named = new Map(held.map(({ name }) => [name, name]))
	const made: Array<Moved> = []
	for (const { name, steps } of brought) {
		const first = asNamed(name)
		let to = first
		for (let at = 2; by.has(to) && !sameSteps(by.get(to) ?? null, steps); at += 1) {
			to = `${first}-${at}`
		}
		if (!by.has(to)) {
			by.set(to, steps)
			made.push({ name: to, steps })
		}
		named.set(name, to)
	}
	return { made, named }
}

/** Every motion these layers and what is in them play. */
export const motionsPlayed = (drawn: ReadonlyArray<Drawn>): ReadonlySet<string> =>
	new Set(
		drawn.flatMap((layer) => [
			...[...layer.styles].flatMap(([key, value]) =>
				key.endsWith("animation-name") ? motionsNamed(value) : [],
			),
			...motionsPlayed(layer.inside),
		]),
	)

/** What is drawn, playing the design's motions; one there is none of is not played. */
export const drawnMoving = (
	drawn: ReadonlyArray<Drawn>,
	named: ReadonlyMap<string, string>,
): ReadonlyArray<Drawn> => {
	if ([...motionsPlayed(drawn)].every((name) => named.get(name) === name)) {
		return drawn
	}
	const each = (layer: Drawn): Drawn => ({
		...layer,
		styles: new Map(
			[...layer.styles].map(([key, value]) => [
				key,
				key.endsWith("animation-name")
					? value
							.split(",")
							.map((name) => named.get(name.trim()) ?? "none")
							.join(", ")
					: value,
			]),
		),
		inside: layer.inside.map(each),
	})
	return drawn.map(each)
}
