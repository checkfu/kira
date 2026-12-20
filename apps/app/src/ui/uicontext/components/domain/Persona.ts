import { Schema } from "effect"

// An agent's face as data, with no host: its shape, its color, and what it is doing.

export const PersonaShape = /* @__PURE__ */ Schema.Literals([
	"circle",
	"blob",
	"square",
	"pill",
	"triangle",
	"hexagon",
	"cloud",
	"drop",
])
export type PersonaShape = typeof PersonaShape.Type

export const PersonaColor = /* @__PURE__ */ Schema.Literals([
	"brown",
	"red",
	"orange",
	"amber",
	"green",
	"teal",
	"blue",
	"purple",
	"pink",
	"gray",
])
export type PersonaColor = typeof PersonaColor.Type

/** What an agent looks like: one of eight shapes in one of ten colors. */
export const Persona = /* @__PURE__ */ Schema.Struct({ shape: PersonaShape, color: PersonaColor })
export type Persona = typeof Persona.Type

/** What the agent is doing, as its face shows it. */
export const PersonaState = /* @__PURE__ */ Schema.Literals([
	"idle",
	"thinking",
	"working",
	"waiting",
	"blocked",
	"paused",
	"done",
])
export type PersonaState = typeof PersonaState.Type

export const personaShapes: ReadonlyArray<PersonaShape> = PersonaShape.literals
export const personaColors: ReadonlyArray<PersonaColor> = PersonaColor.literals

/** The words for each shape and color, for pickers and screen readers. */
export const personaWords = {
	shape: {
		circle: "Circle",
		blob: "Blob",
		square: "Square",
		pill: "Pill",
		triangle: "Triangle",
		hexagon: "Hexagon",
		cloud: "Cloud",
		drop: "Drop",
	},
	color: {
		brown: "Brown",
		red: "Red",
		orange: "Orange",
		amber: "Amber",
		green: "Green",
		teal: "Teal",
		blue: "Blue",
		purple: "Purple",
		pink: "Pink",
		gray: "Gray",
	},
} as const satisfies {
	readonly shape: Record<PersonaShape, string>
	readonly color: Record<PersonaColor, string>
}

/**
 * The colors a triangle is never drawn in, each with the one it is drawn in instead: a red, orange
 * or amber triangle reads as a warning sign beside the marks that do say something failed.
 */
const CALM_TRIANGLE: Partial<Record<PersonaColor, PersonaColor>> = {
	red: "purple",
	orange: "teal",
	amber: "blue",
}

/** A face as it is drawn: never a triangle in a warning color. */
export const calmPersona = (face: Persona): Persona =>
	face.shape === "triangle" ? { ...face, color: CALM_TRIANGLE[face.color] ?? face.color } : face

/** A face for an agent that has none yet, fixed by its id, so it keeps it everywhere. */
export const personaFor = (id: string): Persona => {
	let hash = 0
	for (let i = 0; i < id.length; i++) {
		hash = (hash * 31 + id.charCodeAt(i)) >>> 0
	}
	return calmPersona({
		shape: personaShapes[hash % personaShapes.length] ?? PersonaShape.literals[0],
		color: personaColors[(hash >>> 3) % personaColors.length] ?? PersonaColor.literals[0],
	})
}
