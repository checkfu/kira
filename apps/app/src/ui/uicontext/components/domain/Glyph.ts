import { Schema } from "effect"
import { Persona } from "./Persona.ts"

/**
 * Small 14px marks that say a lot: how far along something is, how much it matters, who owns it.
 * They're data, so a list of options can carry its marks through a component's props, and an app
 * maps its own values onto them (an issue's status onto a ring, its priority onto bars).
 */
export const Glyph = /* @__PURE__ */ Schema.Union([
	/** progress around a ring: 0 is an empty ring, 1 is full; `mark` stamps a full one */
	Schema.TaggedStruct("Ring", {
		color: Schema.String,
		progress: Schema.Finite,
		dashed: Schema.optional(Schema.Boolean),
		mark: Schema.optional(Schema.Literals(["check", "cross", "arrow", "slash", "swap"])),
		label: Schema.String,
	}),
	/** a level from 0 to 3, as signal bars; `alert` replaces them with a filled warning square */
	Schema.TaggedStruct("Bars", {
		level: Schema.Int,
		alert: Schema.optional(Schema.Boolean),
		label: Schema.String,
	}),
	/** a person or an agent */
	Schema.TaggedStruct("Person", {
		id: Schema.String,
		name: Schema.String,
		agent: Schema.Boolean,
		/** an app that isn't an agent: a square face with initials */
		app: Schema.optional(Schema.Boolean),
		/** whether they're here: a dot on the face */
		presence: Schema.optional(Schema.Literals(["active", "away", "dnd", "offline"])),
	}),
	/** a colored dot, as a label's */
	Schema.TaggedStruct("Swatch", { color: Schema.String }),
	/**
	 * one character, as an icon; `icon` draws a line icon instead: a padlock (a private channel's), or
	 * where a message came from (mail, chat, a web form, a phone call)
	 */
	Schema.TaggedStruct("Text", {
		text: Schema.String,
		icon: Schema.optional(
			Schema.Literals([
				"lock",
				"mail",
				"chat",
				"form",
				"phone",
				"calendar",
				"clock",
				"link",
				"pulse",
				"person",
				"inbox",
				"doc",
				"table",
				"tag",
				"star",
				"copy",
				"archive",
				"open",
				"cube",
			]),
		),
		/** an icon's color: it is drawn in a small tile of that color, as an app's mark */
		tint: Schema.optional(Schema.String),
	}),
	/** an agent's face, as its own pages show it; `small` is as big as the marks beside it, in a field */
	Schema.TaggedStruct("Face", { persona: Persona, small: Schema.optional(Schema.Boolean) }),
])
export type Glyph = typeof Glyph.Type
