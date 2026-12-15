import { Option, Schema } from "effect"

// A shader layer's settings: which effect fills it, and how it looks and moves. They are the
// layer's content, as JSON, so they are kept, undone, copied and brought back as a drawing's
// markup is. The app draws the effect (apps/app/src/design/Shades.ts); where nothing can move,
// as in saved HTML or a picture for an agent, the layer is a still gradient of its colors.

/** The effects, in the order they are offered. */
export const EFFECTS = ["mesh", "grain", "dither", "dots", "waves", "noise"] as const
export type ShaderEffect = (typeof EFFECTS)[number]

/** A solid color: the effect covers its layer, so nothing behind shows through. */
export const SOLID = /^#[0-9a-f]{6}$/u
export const COLORS_LEAST = 2
export const COLORS_MOST = 6

/** A setting's least and most, kept by the board and by the sliders alike. */
export const SPEED = { min: 0, max: 3, step: 0.1 } as const
export const SCALE = { min: 0.25, max: 4, step: 0.05 } as const
export const STRENGTH = { min: 0, max: 1, step: 0.01 } as const

const within = ({ min, max }: { readonly min: number; readonly max: number }) =>
	Schema.Finite.check(Schema.isBetween({ minimum: min, maximum: max }))

export const Shader = Schema.Struct({
	effect: Schema.Literals(EFFECTS),
	colors: Schema.Array(Schema.String.check(Schema.isPattern(SOLID))).check(
		Schema.isMinLength(COLORS_LEAST),
		Schema.isMaxLength(COLORS_MOST),
	),
	/** how fast it moves; 0 is still */
	speed: within(SPEED),
	/** how large its pattern is drawn */
	scale: within(SCALE),
	/** what makes each effect more itself: a mesh's swirl, a grain's grit, a dot's size */
	strength: within(STRENGTH),
})
export type Shader = typeof Shader.Type

const FromContent = Schema.fromJsonString(Shader)
const read = Schema.decodeUnknownOption(FromContent)

/** A layer's content as a shader's settings; undefined when it is not. */
export const shaderIn = (content: string): Shader | undefined =>
	Option.getOrUndefined(read(content))

/** A shader's settings as its layer's content. */
export const shaderText = Schema.encodeSync(FromContent)

/** What a new one is. */
export const FIRST_SHADER: Shader = {
	effect: "mesh",
	colors: ["#4f46e5", "#ec4899", "#f59e0b", "#22d3ee"],
	speed: 1,
	scale: 1,
	strength: 0.5,
}

/** A shader as it is where it cannot be drawn: its colors, one into the next, as a CSS background. */
export const stillOf = (content: string): string | undefined => {
	const shader = shaderIn(content)
	return shader === undefined ? undefined : `linear-gradient(135deg, ${shader.colors.join(", ")})`
}

/** A layer's styles with a shader's still look under them; any other kind's as they are. */
export const withStill = (layer: {
	readonly kind: string
	readonly content: string
	readonly styles: ReadonlyMap<string, string>
}): ReadonlyMap<string, string> => {
	const still = layer.kind === "shader" ? stillOf(layer.content) : undefined
	return still === undefined
		? layer.styles
		: new Map([["background-image", still], ...layer.styles])
}
