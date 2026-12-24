import { Effect, Option, Schema } from "effect"
import { changedIn, plain, shownIn } from "./States.ts"
import type { State } from "./States.ts"

// A control layer's settings: which control it is, and what is in it before anyone touches it. They
// are the layer's content, as JSON, as a shader's are. A control is a browser's own element wherever
// it can be used (a presented or played frame, an export), so typing, ticking and the keyboard are the
// browser's; on the canvas it is only a picture of one. Its look is the layer's styles, with the look
// its placeholder has and the one it has while checked named as any state's is (States.ts).

const Words = (most: number) => Schema.String.check(Schema.isMaxLength(most))
/** Words that are none when they are not said. */
const Said = (most: number) => Words(most).pipe(Schema.withDecodingDefaultKey(Effect.succeed("")))
const Off = Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false)))
const Zero = Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0)))

const LABEL = 200
const VALUE = 2000
const OPTIONS_MOST = 100

export const FIELD_TYPES = ["text", "email", "password", "number", "search"] as const

const Disabled = { disabled: Off }
const Checked = { checked: Off, ...Disabled }

export const Control = Schema.Union([
	Schema.TaggedStruct("Field", {
		type: Schema.Literals(FIELD_TYPES).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed("text" as const)),
		),
		placeholder: Said(LABEL),
		value: Said(LABEL),
		...Disabled,
	}),
	Schema.TaggedStruct("Area", {
		placeholder: Said(LABEL),
		value: Said(VALUE),
		...Disabled,
	}),
	Schema.TaggedStruct("Check", Checked),
	/** those of one group are one choice: checking one lets go of the others */
	Schema.TaggedStruct("Radio", { group: Said(LABEL), ...Checked }),
	Schema.TaggedStruct("Switch", Checked),
	Schema.TaggedStruct("Select", {
		options: Schema.Array(Words(LABEL)).check(
			Schema.isMinLength(1),
			Schema.isMaxLength(OPTIONS_MOST),
			Schema.isUnique(),
		),
		value: Words(LABEL),
		...Disabled,
	}).check(
		Schema.makeFilter(({ options, value }) => options.includes(value) || "its value is an option"),
	),
	Schema.TaggedStruct("Range", {
		min: Zero,
		max: Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(100))),
		value: Zero,
		...Disabled,
	}).check(
		Schema.makeFilter(
			({ min, max, value }) =>
				(min < max && min <= value && value <= max) || "its value is from its least to its most",
		),
	),
])
export type Control = typeof Control.Type
export type ControlTag = Control["_tag"]

/** Every control, in the order they are offered. */
export const CONTROL_TAGS = [
	"Field",
	"Area",
	"Select",
	"Check",
	"Radio",
	"Switch",
	"Range",
] as const satisfies ReadonlyArray<ControlTag>

const FromContent = Schema.fromJsonString(Control)
const read = Schema.decodeUnknownOption(FromContent)

/** A layer's content as a control's settings; undefined when it is not. */
export const controlIn = (content: string): Control | undefined =>
	Option.getOrUndefined(read(content))

/** A control's settings as its layer's content. */
export const controlText = Schema.encodeSync(FromContent)

/** What a new one of each is, and what it is called. */
export const FIRST_CONTROLS = {
	Field: {
		name: "Text field",
		control: { _tag: "Field", type: "text", placeholder: "Type here", value: "", disabled: false },
	},
	Area: {
		name: "Text area",
		control: { _tag: "Area", placeholder: "Type here", value: "", disabled: false },
	},
	Check: { name: "Checkbox", control: { _tag: "Check", checked: true, disabled: false } },
	Radio: {
		name: "Radio button",
		control: { _tag: "Radio", group: "Choice", checked: true, disabled: false },
	},
	Switch: { name: "Switch", control: { _tag: "Switch", checked: true, disabled: false } },
	Select: {
		name: "Select",
		control: {
			_tag: "Select",
			options: ["First", "Second", "Third"],
			value: "First",
			disabled: false,
		},
	},
	Range: {
		name: "Slider",
		control: { _tag: "Range", min: 0, max: 100, value: 40, disabled: false },
	},
} as const satisfies {
	readonly [T in ControlTag]: {
		readonly name: string
		readonly control: Extract<Control, { _tag: T }>
	}
}

const FOCUSED = "focus:outline: 2px solid #4f46e5; focus:outline-offset: 2px"
const BOX = `padding: 8px 12px; border: 1px solid #d4d4d8; border-radius: 8px; background-color: #ffffff; color: #18181b; font-size: 14px; line-height: 20px; placeholder:color: #71717a; ${FOCUSED}`

/** What each looks like when nothing says, written as a style attribute is: a new one's, and a tag's in HTML that is read. */
const LOOKS = {
	Field: BOX,
	Area: BOX,
	Check: `width: 16px; height: 16px; accent-color: #4f46e5; ${FOCUSED}`,
	Radio: `width: 16px; height: 16px; accent-color: #4f46e5; ${FOCUSED}`,
	// its track is its color and its thumb a picture on it, which goes across when it is on
	Switch: `width: 36px; height: 20px; border-radius: 10px; background-color: #d4d4d8; background-image: radial-gradient(circle closest-side, #ffffff 80%, transparent 88%); background-size: 20px 20px; background-position: left center; background-repeat: no-repeat; checked:background-color: #4f46e5; checked:background-position: right center; ${FOCUSED}`,
	// its arrow is two triangles, in the color of its words
	Select: `${BOX}; padding-right: 32px; background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%); background-size: 5px 5px; background-position: right 17px center, right 12px center; background-repeat: no-repeat`,
	Range: `accent-color: #4f46e5; ${FOCUSED}`,
} as const satisfies Readonly<Record<ControlTag, string>>

export const controlLook = (tag: ControlTag): string => LOOKS[tag]

type Styles = ReadonlyMap<string, string>
interface Controlled {
	readonly kind: string
	readonly content: string
	readonly styles: Styles
}

/** What a browser gives the element of its own, taken off, so its styles are its whole look. */
const BARE: Styles = new Map([
	["appearance", "none"],
	["margin", "0"],
	["padding", "0"],
	["border", "0"],
	["border-radius", "0"],
	["background", "none"],
	["font", "inherit"],
	["letter-spacing", "inherit"],
	["text-align", "inherit"],
	["color", "inherit"],
	["resize", "none"],
	["vertical-align", "top"],
])
const NATIVE: Styles = new Map([
	["margin", "0"],
	["vertical-align", "top"],
])
const DRAWN = /^(?:background-(?:color|image)|border-\w+-(?:width|style))$/u

/**
 * What comes under a control's own styles. A checkbox and a radio button are drawn by the browser, in
 * their `accent-color`, until they are given a background or a border: then their styles are all of
 * their look, as every other's are. A slider is always the browser's.
 */
export const bareOf = (control: Control, styles: Styles): Styles =>
	control._tag === "Range" ||
	((control._tag === "Check" || control._tag === "Radio") &&
		![...styles.keys()].some((prop) => DRAWN.test(prop)))
		? NATIVE
		: BARE

/** The color a placeholder is where its layer gives it none: its words', half seen through. */
const HALF = (color: string) => `color-mix(in srgb, ${color} 50%, transparent)`

/** The rules under the styles of a control's element, by the selector it is found by. */
export const bareRules = (layer: Controlled, named: string): ReadonlyArray<string> => {
	const control = layer.kind === "control" ? controlIn(layer.content) : undefined
	if (control === undefined) {
		return []
	}
	const under = [...bareOf(control, layer.styles)].map(([prop, value]) => `${prop}: ${value};`)
	return [
		`${named} { ${under.join(" ")} }`,
		...(control._tag === "Field" || control._tag === "Area"
			? [`${named}::placeholder { color: ${HALF("currentColor")}; opacity: 1; }`]
			: []),
	]
}

/** What stands in a field: its value, or while it has none its placeholder. */
export const wordsIn = (control: Extract<Control, { _tag: "Field" | "Area" }>): string =>
	control.value === "" ? control.placeholder : control.value

/**
 * A control's styles as it stands, where no style sheet can say it: checked, its look while checked,
 * and an empty field as its placeholder looks. Any other layer's styles as they are.
 */
export const standing = (layer: Controlled): Styles => {
	const control = layer.kind === "control" ? controlIn(layer.content) : undefined
	if (control === undefined) {
		return layer.styles
	}
	const dimmed = control.disabled
		? (styles: Styles) => shownIn(styles, "disabled")
		: (styles: Styles) => styles
	switch (control._tag) {
		case "Field":
		case "Area": {
			if (control.value !== "") {
				return dimmed(layer.styles)
			}
			const color = layer.styles.get("color")
			return dimmed(
				new Map([
					...layer.styles,
					...(changedIn(layer.styles, "placeholder").has("color")
						? []
						: [["color", HALF(color ?? "currentColor")] as const]),
					...changedIn(layer.styles, "placeholder"),
				]),
			)
		}
		case "Check":
		case "Radio":
		case "Switch":
			return dimmed(control.checked ? shownIn(layer.styles, "checked") : layer.styles)
		case "Select":
		case "Range":
			return dimmed(layer.styles)
	}
}

/** A control's content as it is while in a state: checked, or with nothing typed; as it is in any other. */
export const contentIn = (content: string, state: State): string => {
	const control = controlIn(content)
	return control === undefined
		? content
		: state === "checked" && "checked" in control
			? controlText({ ...control, checked: true })
			: state === "placeholder" && "placeholder" in control
				? controlText({ ...control, value: "" })
				: content
}

/** A control's styles written on its element alone, with no style sheet beside it. */
export const standingAlone = (layer: Controlled): Styles => {
	const control = controlIn(layer.content)
	return control === undefined
		? layer.styles
		: new Map([...bareOf(control, layer.styles), ...plain(standing(layer))])
}

/** The element a control is, with its attributes: `""` for one that is only there. */
interface ControlElement {
	readonly tag: "input" | "textarea" | "select"
	readonly attrs: ReadonlyArray<readonly [string, string]>
}

export const elementOf = (control: Control): ControlElement => {
	const disabled = control.disabled ? [["disabled", ""] as const] : []
	switch (control._tag) {
		case "Field":
		case "Area": {
			const said = control.placeholder === "" ? [] : [["placeholder", control.placeholder] as const]
			return control._tag === "Area"
				? { tag: "textarea", attrs: [...said, ...disabled] }
				: { tag: "input", attrs: [["type", control.type], ...said, ...disabled] }
		}
		case "Check":
			return { tag: "input", attrs: [["type", "checkbox"], ...disabled] }
		case "Switch":
			return { tag: "input", attrs: [["type", "checkbox"], ["role", "switch"], ...disabled] }
		case "Radio":
			return {
				tag: "input",
				attrs: [
					["type", "radio"],
					...(control.group === "" ? [] : [["name", control.group] as const]),
					...disabled,
				],
			}
		case "Select":
			return { tag: "select", attrs: disabled }
		case "Range":
			return {
				tag: "input",
				attrs: [
					["type", "range"],
					["min", String(control.min)],
					["max", String(control.max)],
					...disabled,
				],
			}
	}
}
