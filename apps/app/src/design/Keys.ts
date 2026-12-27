import type { KeymapEntry } from "../ui/uicontext/components/RecordKeys.ts"

/** A key pressed on the canvas, as the stage tells of it. */
export interface Pressed {
	readonly key: string
	/** the key's place on the keyboard, the same whatever the layout or the modifiers */
	readonly code: string
	/** ⌘ on a Mac, Ctrl elsewhere */
	readonly mod: boolean
	readonly shift: boolean
	readonly alt: boolean
}

/** What a key on the canvas asks the page to do. */
export type DesignAction =
	| "addFlex"
	| "removeFlex"
	| "wrap"
	| "union"
	| "subtract"
	| "intersect"
	| "exclude"
	| "ungroup"
	| "copyStyles"
	| "pasteStyles"
	| "copyReact"
	| "copyTailwind"
	| "copyPng"
	| "copyLink"
	| "saveVersion"
	| "toExport"
	| "toggleHidden"
	| "toggleLocked"
	| "unlockAll"
	| "toggleAbsolute"
	| "toggleClip"
	| "toggleComponent"
	| "detachInstance"
	| "pushToComponent"
	| "sizeToFit"
	| "sizeToFill"
	| "forward"
	| "back"
	| "toFront"
	| "toBack"
	| "pasteOnTop"
	| "pasteInstead"
	| "swapLook"
	| "delete"
	| "deselect"
	| "selectAll"
	| "selectOthers"
	| "goOut"
	| "nextBeside"
	| "previousBeside"
	| "nextFrame"
	| "previousFrame"
	| "nextPage"
	| "previousPage"
	| "rename"
	| "foldAll"
	| "togglePins"
	| "togglePixelGrid"
	| "togglePixelSnap"
	| "toggleGuides"
	| "toggleRulers"
	| "togglePointers"
	| "zoomIn"
	| "zoomOut"
	| "zoomReset"
	| "fitAll"
	| "fitSelected"
	| "goIn"
	| "play"
	| "addFrame"
	| "addText"
	| "addBox"
	| "addEllipse"
	| "addShader"
	| "nudgeLeft"
	| "nudgeRight"
	| "nudgeUp"
	| "nudgeDown"
	| "narrower"
	| "wider"
	| "shorter"
	| "taller"
	| "align"
	| "opacity"
	| "showDesign"
	| "showTheme"
	| "showIcons"
	| "textStyle"

/** The modifiers exactly: those named held, the rest not. */
const held =
	(mod: boolean, shift: boolean, alt: boolean) =>
	(pressed: Pressed): boolean =>
		pressed.mod === mod && pressed.shift === shift && pressed.alt === alt

const plain = held(false, false, false)

/** The letter alt aligns by, how, and in words: the edges, then the middles. */
export const ALIGN_KEYS = [
	["a", "left", "Align left edges"],
	["d", "right", "Align right edges"],
	["w", "top", "Align top edges"],
	["s", "bottom", "Align bottom edges"],
	["h", "center", "Align centers, side to side"],
	["v", "middle", "Align middles, top to bottom"],
] as const

/**
 * The text keys: each sets one of the picked layers' text styles. A toggle (italic, underline)
 * goes back to its off word when the text has it already; a step makes the text a little bigger,
 * heavier, taller or wider, or less so. Matched by the key's place, so a layout or Shift does not change them.
 */
export const TEXT_KEYS = [
	{
		keys: "mod+i",
		mod: true,
		code: "KeyI",
		shift: false,
		alt: false,
		label: "Italic text, or upright again",
		prop: "font-style",
		on: "italic",
		off: "normal",
	},
	{
		keys: "mod+u",
		mod: true,
		code: "KeyU",
		shift: false,
		alt: false,
		label: "Underline text, or not",
		prop: "text-decoration-line",
		on: "underline",
		off: "none",
	},
	{
		keys: "mod+alt+l",
		mod: true,
		code: "KeyL",
		shift: false,
		alt: true,
		label: "Align text left",
		prop: "text-align",
		on: "left",
	},
	{
		keys: "mod+alt+t",
		mod: true,
		code: "KeyT",
		shift: false,
		alt: true,
		label: "Center text",
		prop: "text-align",
		on: "center",
	},
	{
		keys: "mod+alt+r",
		mod: true,
		code: "KeyR",
		shift: false,
		alt: true,
		label: "Align text right",
		prop: "text-align",
		on: "right",
	},
	{
		keys: "mod+shift+.",
		mod: true,
		code: "Period",
		shift: true,
		alt: false,
		label: "Make the text a pixel bigger",
		prop: "font-size",
		step: 1,
	},
	{
		keys: "mod+shift+,",
		mod: true,
		code: "Comma",
		shift: true,
		alt: false,
		label: "Make the text a pixel smaller",
		prop: "font-size",
		step: -1,
	},
	{
		keys: "mod+alt+j",
		mod: true,
		code: "KeyJ",
		shift: false,
		alt: true,
		label: "Justify text",
		prop: "text-align",
		on: "justify",
	},
	{
		keys: "mod+shift+x",
		mod: true,
		code: "KeyX",
		shift: true,
		alt: false,
		label: "Strike text through, or not",
		prop: "text-decoration-line",
		on: "line-through",
		off: "none",
	},
	{
		keys: "mod+alt+.",
		mod: true,
		code: "Period",
		shift: false,
		alt: true,
		label: "Make the text heavier",
		prop: "font-weight",
		step: 1,
	},
	{
		keys: "mod+alt+,",
		mod: true,
		code: "Comma",
		shift: false,
		alt: true,
		label: "Make the text lighter",
		prop: "font-weight",
		step: -1,
	},
	{
		keys: "shift+alt+.",
		mod: false,
		code: "Period",
		shift: true,
		alt: true,
		label: "Make the lines taller",
		prop: "line-height",
		step: 1,
	},
	{
		keys: "shift+alt+,",
		mod: false,
		code: "Comma",
		shift: true,
		alt: true,
		label: "Make the lines shorter",
		prop: "line-height",
		step: -1,
	},
	{
		keys: "alt+.",
		mod: false,
		code: "Period",
		shift: false,
		alt: true,
		label: "Space the letters out",
		prop: "letter-spacing",
		step: 1,
	},
	{
		keys: "alt+,",
		mod: false,
		code: "Comma",
		shift: false,
		alt: true,
		label: "Bring the letters closer",
		prop: "letter-spacing",
		step: -1,
	},
] as const

/** The text key pressed, if it is one. */
export const textKeyOf = (pressed: Pressed) =>
	TEXT_KEYS.find(
		(each) =>
			pressed.mod === each.mod &&
			pressed.shift === each.shift &&
			pressed.alt === each.alt &&
			pressed.code === each.code,
	)

const AMOUNT = /^(-?\d*\.?\d+)(px|em)?$/u
const WEIGHTS = new Map([
	["normal", 400],
	["bold", 700],
])

const rounded = (value: number) => Math.round(value * 1000) / 1000

/**
 * One step of a text's size, weight, line height or letter spacing, in the unit it is kept in, or
 * else the one it is drawn in. A line height or a spacing that nothing has set starts as a share of
 * the letters' size, so it follows them.
 */
const stepped = (
	prop: "font-size" | "font-weight" | "line-height" | "letter-spacing",
	step: number,
	stored: string | undefined,
	computed: string | undefined,
): string => {
	const [amount] = [stored, computed].flatMap((each) => {
		const [, number, unit = ""] = AMOUNT.exec(each ?? "") ?? []
		return number === undefined ? [] : [{ value: Number(number), unit }]
	})
	switch (prop) {
		case "font-size": {
			const px = [stored, computed].flatMap((each) => {
				const [, number, unit] = AMOUNT.exec(each ?? "") ?? []
				return unit === "px" ? [Number(number)] : []
			})[0]
			return `${Math.max(1, Math.round(px ?? 16) + step)}px`
		}
		case "font-weight": {
			const now = WEIGHTS.get(stored ?? computed ?? "") ?? amount?.value ?? 400
			return String(Math.min(900, Math.max(100, (Math.round(now / 100) + step) * 100)))
		}
		case "line-height":
			return amount?.unit === "px" || amount?.unit === "em"
				? `${Math.max(1, rounded(amount.value + (amount.unit === "px" ? step : step / 10)))}${amount.unit}`
				: String(Math.max(0.1, rounded((amount?.value ?? 1.2) + step / 10)))
		case "letter-spacing":
			return amount?.unit === "px" && amount.value !== 0
				? `${rounded(amount.value + step / 10)}px`
				: `${rounded((amount?.value ?? 0) + step / 100)}em`
	}
}

/**
 * What a text key sets a layer's style to, from what the layer keeps and what the browser
 * draws it with: null takes the kept style away, undefined changes nothing.
 */
export const textStyled = (
	text: (typeof TEXT_KEYS)[number],
	stored: string | undefined,
	computed: string | undefined,
): string | null | undefined => {
	if ("step" in text) {
		return stepped(text.prop, text.step, stored, computed)
	}
	const now = stored ?? computed
	if ("off" in text) {
		if (now !== text.on) {
			return text.on
		}
		return stored === text.on ? null : text.off
	}
	return now === text.on && stored === text.on ? undefined : text.on
}

const REGULAR = "400"
const BOLD = "700"
/** The weight from which text reads as bold: semibold and up. */
const BOLD_FROM = 600

/** Whether a font-weight is bold: a number, or one of the words for it. */
export const isBold = (weight: string | undefined): boolean =>
	weight === "bold" || weight === "bolder" || Number(weight) >= BOLD_FROM

/**
 * The weight ⌘B gives text, from what the layer keeps and what the browser draws it with. Regular
 * is written, not taken away: a text style or a frame around it may be bold itself.
 */
export const boldToggled = (
	stored: string | undefined,
	computed: string | undefined,
): typeof REGULAR | typeof BOLD => (isBold(stored ?? computed) ? REGULAR : BOLD)

interface Binding {
	/** as the shortcuts list spells them: "mod+alt+g" */
	readonly keys: string
	readonly label: string
	/** what the canvas does for it; none for keys said elsewhere (the browser's copy, the rows' F2) */
	readonly action?: DesignAction
	readonly matches?: (pressed: Pressed) => boolean
}

/**
 * Every key on a design, once: what the shortcuts list says of it and, for those the canvas
 * hears, how it is matched and what it asks. The list and the canvas read the same table, so
 * neither says a key the other doesn't do.
 */
const BINDINGS: ReadonlyArray<Binding> = [
	// the page's own, not the canvas's: see Steps.ts
	{ keys: "mod+z", label: "Undo the last change" },
	{ keys: "mod+shift+z", label: "Redo what Undo took back" },
	{ keys: "mod+d", label: "Duplicate the selected layer" },
	{ keys: "mod+c", label: "Copy the selected layers as HTML" },
	{ keys: "mod+x", label: "Cut the selected layers" },
	{ keys: "mod+v", label: "Paste HTML, pictures or words" },
	{
		keys: "mod+shift+v",
		label: "Paste the layers copied right over themselves",
		action: "pasteOnTop",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyV",
	},
	{
		keys: "mod+shift+r",
		label: "Paste the layers copied in place of the selected ones",
		action: "pasteInstead",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyR",
	},
	{ keys: "mod+shift+k", label: "Add pictures from your computer" },
	// the page's own too, as the frame's sidebar has this key while no text is picked
	{ keys: "mod+b", label: "Bold the selected text, or regular again" },
	{
		keys: "mod+alt+c",
		label: "Copy the selected layer's styles",
		action: "copyStyles",
		matches: (pressed) => held(true, false, true)(pressed) && pressed.code === "KeyC",
	},
	{
		keys: "mod+alt+v",
		label: "Paste styles onto the selected layers",
		action: "pasteStyles",
		matches: (pressed) => held(true, false, true)(pressed) && pressed.code === "KeyV",
	},
	{
		keys: "alt+r",
		label: "Copy the selected layer as React",
		action: "copyReact",
		matches: (pressed) => held(false, false, true)(pressed) && pressed.code === "KeyR",
	},
	{
		keys: "alt+t",
		label: "Copy the selected layer as Tailwind",
		action: "copyTailwind",
		matches: (pressed) => held(false, false, true)(pressed) && pressed.code === "KeyT",
	},
	{
		keys: "mod+shift+c",
		label: "Copy the selected layer as a PNG",
		action: "copyPng",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyC",
	},
	{
		keys: "mod+l",
		label: "Copy a link to the selected layer, or to the page with none",
		action: "copyLink",
		matches: (pressed) => held(true, false, false)(pressed) && pressed.code === "KeyL",
	},
	{
		keys: "mod+alt+s",
		label: "Save a version: give the design as it stands a label, so it is kept",
		action: "saveVersion",
		matches: (pressed) => held(true, false, true)(pressed) && pressed.code === "KeyS",
	},
	{
		keys: "mod+shift+e",
		label: "Go to Export for the selected layers",
		action: "toExport",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyE",
	},
	{
		keys: "mod+g",
		label: "Group the selected layers: put them in a frame, each where it is",
		action: "wrap",
		matches: (pressed) => held(true, false, false)(pressed) && pressed.code === "KeyG",
	},
	{
		keys: "mod+alt+g",
		label: "Put the selected layers in a frame, each where it is",
		action: "wrap",
		matches: (pressed) => held(true, false, true)(pressed) && pressed.code === "KeyG",
	},
	{
		keys: "shift+f",
		label: "Frame the selected layers, as large as they are together",
		action: "wrap",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "KeyF",
	},
	{
		keys: "shift+alt+u",
		label: "Combine the selected shapes into one: all they cover",
		action: "union",
		matches: (pressed) => held(false, true, true)(pressed) && pressed.code === "KeyU",
	},
	{
		keys: "shift+alt+s",
		label: "Take the shapes above from the bottom selected shape",
		action: "subtract",
		matches: (pressed) => held(false, true, true)(pressed) && pressed.code === "KeyS",
	},
	{
		keys: "shift+alt+i",
		label: "Combine the selected shapes into what they all cover",
		action: "intersect",
		matches: (pressed) => held(false, true, true)(pressed) && pressed.code === "KeyI",
	},
	{
		keys: "shift+alt+e",
		label: "Combine the selected shapes into what they cover but do not share",
		action: "exclude",
		matches: (pressed) => held(false, true, true)(pressed) && pressed.code === "KeyE",
	},
	{
		keys: "shift+a",
		label: "Add flex: the selected frame lays its layers out, or a new one around them does",
		action: "addFlex",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "KeyA",
	},
	{
		keys: "shift+alt+a",
		label: "Remove flex: each layer stays where it is",
		action: "removeFlex",
		matches: (pressed) => held(false, true, true)(pressed) && pressed.code === "KeyA",
	},
	{
		keys: "alt+1",
		label: "Show the pages and layers beside the canvas",
		action: "showDesign",
		matches: (pressed) => held(false, false, true)(pressed) && pressed.code === "Digit1",
	},
	{
		keys: "alt+2",
		label: "Show the theme beside the canvas: tokens, text styles and fonts",
		action: "showTheme",
		matches: (pressed) => held(false, false, true)(pressed) && pressed.code === "Digit2",
	},
	{
		keys: "alt+3",
		label: "Show the icons beside the canvas",
		action: "showIcons",
		matches: (pressed) => held(false, false, true)(pressed) && pressed.code === "Digit3",
	},
	// the page's own, while the theme is what is shown: the canvas leaves it to the browser
	{ keys: "mod+f", label: "Find in the theme, while it is shown" },
	...ALIGN_KEYS.map(([letter, , label]) => ({
		keys: `alt+${letter}`,
		label,
		action: "align" as const,
		matches: (pressed: Pressed) =>
			held(false, false, true)(pressed) && pressed.code === `Key${letter.toUpperCase()}`,
	})),
	...TEXT_KEYS.map(({ keys, label }) => ({
		keys,
		label,
		action: "textStyle" as const,
		matches: (pressed: Pressed) => textKeyOf(pressed)?.keys === keys,
	})),
	{
		keys: "1",
		label: "Opacity: 10%, and 2 to 9 for 20% to 90%",
		action: "opacity",
		matches: (pressed) => plain(pressed) && /^Digit[1-9]$/u.test(pressed.code),
	},
	{
		keys: "0",
		label: "Opacity: 100%",
		action: "opacity",
		matches: (pressed) => plain(pressed) && pressed.code === "Digit0",
	},
	{
		keys: "mod+shift+g",
		label: "Ungroup the selected frame",
		action: "ungroup",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyG",
	},
	{
		keys: "mod+shift+h",
		label: "Hide or show the selected layer",
		action: "toggleHidden",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyH",
	},
	{
		keys: "mod+alt+shift+r",
		label: "Size the selected layers to fit what is in them",
		action: "sizeToFit",
		matches: (pressed) => held(true, true, true)(pressed) && pressed.code === "KeyR",
	},
	{
		keys: "mod+alt+shift+f",
		label: "Size the selected layers to fill their frame",
		action: "sizeToFill",
		matches: (pressed) => held(true, true, true)(pressed) && pressed.code === "KeyF",
	},
	{
		keys: "alt+c",
		label: "Clip content: hide what runs over the selected frames' edges, or show it",
		action: "toggleClip",
		matches: (pressed) => held(false, false, true)(pressed) && pressed.code === "KeyC",
	},
	{
		keys: "alt+p",
		label:
			"Absolute position: take the selected layers out of their frame's flow, or put them back",
		action: "toggleAbsolute",
		matches: (pressed) => held(false, false, true)(pressed) && pressed.code === "KeyP",
	},
	{
		keys: "mod+alt+k",
		label: "Make the selected frame a component, or a plain frame again",
		action: "toggleComponent",
		matches: (pressed) => held(true, false, true)(pressed) && pressed.code === "KeyK",
	},
	{
		keys: "mod+alt+b",
		label: "Detach the selected instance: a plain frame that looks as it did",
		action: "detachInstance",
		matches: (pressed) => held(true, false, true)(pressed) && pressed.code === "KeyB",
	},
	{
		keys: "mod+shift+l",
		label: "Lock or unlock the selected layer",
		action: "toggleLocked",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyL",
	},
	{
		keys: "mod+alt+shift+l",
		label: "Unlock every layer on the page",
		action: "unlockAll",
		matches: (pressed) => held(true, true, true)(pressed) && pressed.code === "KeyL",
	},
	{
		keys: "f",
		label: "Add a frame",
		action: "addFrame",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyF",
	},
	{
		keys: "a",
		label: "Add a frame, as F does",
		action: "addFrame",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyA",
	},
	{
		keys: "t",
		label: "Add a text in the selected frame",
		action: "addText",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyT",
	},
	{
		keys: "r",
		label: "Add a rectangle in the selected frame",
		action: "addBox",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyR",
	},
	{
		keys: "o",
		label: "Add an ellipse in the selected frame",
		action: "addEllipse",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyO",
	},
	{
		keys: "s",
		label: "Add a shader, a moving effect, in the selected frame",
		action: "addShader",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyS",
	},
	{ keys: "p", label: "Draw a path with the pen" },
	{ keys: "v", label: "Move: put the tool in hand away" },
	{
		keys: "i",
		label: "Pick a color off the screen for what is selected, or copy it with nothing selected",
	},
	{
		keys: "enter",
		label:
			"Add with the tool in hand, select what is in the selected frame, or edit the selected text or drawing. With nothing selected, select the first frame",
		action: "goIn",
		matches: (pressed) => plain(pressed) && pressed.key === "Enter",
	},
	{
		keys: "mod+enter",
		label: "Play the frame in place: its states, links and controls. Escape goes back to editing",
		action: "play",
		matches: (pressed) => held(true, false, false)(pressed) && pressed.key === "Enter",
	},
	{
		keys: "shift+enter",
		label: "Select the frame the layer is in",
		action: "goOut",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.key === "Enter",
	},
	{
		keys: "\\",
		label: "Select the frame around the layer",
		action: "goOut",
		matches: (pressed) => plain(pressed) && pressed.code === "Backslash",
	},
	{
		keys: "tab",
		label: "Select the next layer beside the selected one",
		action: "nextBeside",
		matches: (pressed) => plain(pressed) && pressed.key === "Tab",
	},
	{
		keys: "shift+tab",
		label: "Select the layer before the selected one",
		action: "previousBeside",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.key === "Tab",
	},
	{
		keys: "n",
		label: "Select the next frame on the page",
		action: "nextFrame",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyN",
	},
	{
		keys: "shift+n",
		label: "Select the frame before it",
		action: "previousFrame",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "KeyN",
	},
	...(
		[
			["left", "nudgeLeft"],
			["right", "nudgeRight"],
			["up", "nudgeUp"],
			["down", "nudgeDown"],
		] as const
	).map(([way, action]) => ({
		keys: way,
		label: `Move the selected layer ${way} a pixel, or further with shift, when its Position is absolute`,
		action,
		matches: (pressed: Pressed) =>
			!pressed.mod &&
			!pressed.alt &&
			pressed.key === `Arrow${way[0]?.toUpperCase()}${way.slice(1)}`,
	})),
	...(
		[
			["left", "narrower"],
			["right", "wider"],
			["up", "shorter"],
			["down", "taller"],
		] as const
	).map(([way, action]) => ({
		keys: `mod+${way}`,
		label: `Make the selected layer a pixel ${action}, or more with shift`,
		action,
		matches: (pressed: Pressed) =>
			pressed.mod && !pressed.alt && pressed.key === `Arrow${way[0]?.toUpperCase()}${way.slice(1)}`,
	})),
	{
		keys: "]",
		label: "Bring the selected layer to the front of the layers beside it",
		action: "toFront",
		matches: (pressed) => !pressed.mod && pressed.key === "]",
	},
	{
		keys: "[",
		label: "Send the selected layer to the back of the layers beside it",
		action: "toBack",
		matches: (pressed) => !pressed.mod && pressed.key === "[",
	},
	{
		keys: "mod+]",
		label: "Bring it one step forward",
		action: "forward",
		matches: (pressed) => pressed.mod && !pressed.alt && pressed.key === "]",
	},
	{
		keys: "mod+[",
		label: "Send it one step backward",
		action: "back",
		matches: (pressed) => pressed.mod && !pressed.alt && pressed.key === "[",
	},
	{
		keys: "shift+x",
		label: "Swap the fill and stroke of the selected drawings",
		action: "swapLook",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "KeyX",
	},
	{
		keys: "backspace",
		label: "Delete the selected layers",
		action: "delete",
		matches: (pressed) =>
			plain(pressed) && (pressed.key === "Backspace" || pressed.key === "Delete"),
	},
	{
		keys: "mod+a",
		label: "Select every layer beside the selected one, or every frame",
		action: "selectAll",
		matches: (pressed) => held(true, false, false)(pressed) && pressed.code === "KeyA",
	},
	{
		keys: "mod+shift+a",
		label: "Select the layers beside it instead",
		action: "selectOthers",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyA",
	},
	{
		keys: "escape",
		label: "Select the frame the layer is in, or nothing from a frame on the page",
		action: "goOut",
		matches: (pressed) => plain(pressed) && pressed.key === "Escape",
	},
	{
		keys: "shift+escape",
		label: "Select nothing",
		action: "deselect",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.key === "Escape",
	},
	{
		keys: "pagedown",
		label: "Go to the next page",
		action: "nextPage",
		matches: (pressed) => plain(pressed) && pressed.key === "PageDown",
	},
	{
		keys: "pageup",
		label: "Go to the page before",
		action: "previousPage",
		matches: (pressed) => plain(pressed) && pressed.key === "PageUp",
	},
	{
		keys: "mod+=",
		label: "Zoom in",
		action: "zoomIn",
		matches: (pressed) =>
			pressed.mod && !pressed.alt && (pressed.key === "=" || pressed.key === "+"),
	},
	{
		keys: "mod+-",
		label: "Zoom out",
		action: "zoomOut",
		matches: (pressed) => pressed.mod && !pressed.alt && pressed.key === "-",
	},
	{
		keys: "mod+0",
		label: "Zoom to 100%",
		action: "zoomReset",
		matches: (pressed) => pressed.mod && !pressed.alt && pressed.key === "0",
	},
	{
		keys: "shift+1",
		label: "Fit every frame",
		action: "fitAll",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "Digit1",
	},
	{
		keys: "shift+2",
		label: "Fit the selected layers",
		action: "fitSelected",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "Digit2",
	},
	// the same, for a hand already on the keys; + is = with shift, or the number pad's own
	{
		keys: "=",
		label: "Zoom in",
		action: "zoomIn",
		matches: (pressed) =>
			!pressed.mod && !pressed.alt && (pressed.key === "=" || pressed.key === "+"),
	},
	{
		keys: "-",
		label: "Zoom out",
		action: "zoomOut",
		matches: (pressed) => plain(pressed) && pressed.key === "-",
	},
	{
		keys: "shift+0",
		label: "Zoom to 100%",
		action: "zoomReset",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "Digit0",
	},
	{
		keys: "shift+c",
		label: "Show or hide the comments' pins",
		action: "togglePins",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "KeyC",
	},
	{
		keys: "mod+'",
		label: "Show or hide the pixel grid, drawn from 600%",
		action: "togglePixelGrid",
		matches: (pressed) => held(true, false, false)(pressed) && pressed.code === "Quote",
	},
	{
		keys: "mod+shift+'",
		label: "Snap to whole pixels, or not",
		action: "togglePixelSnap",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "Quote",
	},
	{
		keys: "shift+m",
		label: "Show or hide the others' pointers",
		action: "togglePointers",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "KeyM",
	},
	{ keys: "/", label: "Say something at your pointer, to whoever is here: it fades" },
	{ keys: "mod+.", label: "Hide the lists, the tools and the inspector, or show them" },
	{
		keys: "mod+shift+\\",
		label: "Show only the file's name and the tools around the canvas, or everything",
	},
	{
		keys: "shift+g",
		label: "Show or hide layout guides",
		action: "toggleGuides",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "KeyG",
	},
	{
		keys: "shift+r",
		label: "Show or hide the rulers",
		action: "toggleRulers",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "KeyR",
	},
	{ keys: "c", label: "Comment: click a layer, or any point of the page" },
	{
		keys: "h",
		label: "Pan: drag the canvas, until another tool is picked; Space held does the same",
	},
	{ keys: "z", label: "Held, click to zoom in there, or out with alt" },
	{
		keys: "mod+r",
		label: "Rename the selected layer",
		action: "rename",
		matches: (pressed) => held(true, false, false)(pressed) && pressed.code === "KeyR",
	},
	{
		keys: "alt+l",
		label: "Collapse every frame in Layers, or expand them all",
		action: "foldAll",
		matches: (pressed) => held(false, false, true)(pressed) && pressed.code === "KeyL",
	},
	{ keys: "f2", label: "On a layer's row in Layers: rename it" },
]

/** Every key a design binds, each with what it does, as one list: the keys sheet shows them in parts. */
export const DESIGN_KEYS: ReadonlyArray<{ readonly keys: string; readonly label: string }> =
	BINDINGS.map(({ keys, label }) => ({
		keys,
		label,
	}))

/** The actions of the tools' letters: the page answers them, wherever focus is but a field. */
const TOOL_ACTIONS: ReadonlySet<string> = new Set([
	"addFrame",
	"addText",
	"addBox",
	"addEllipse",
	"addShader",
])

/** What these keys do in a list is the browser's: go to the next control, scroll the list. */
const NOT_ON_ROWS: ReadonlySet<DesignAction> = new Set<DesignAction>([
	"nextBeside",
	"previousBeside",
	"nextPage",
	"previousPage",
])

/**
 * Whether a layer's row answers a key itself, as the canvas would: the tools' letters it leaves
 * to the page, since a key a row answers is kept from the page.
 */
export const heardOnRow = (pressed: Pressed): boolean => {
	const action = actionOf(pressed)
	return action !== undefined && !TOOL_ACTIONS.has(action) && !NOT_ON_ROWS.has(action)
}

/** The key an action is bound to, as the keys sheet shows it: what a menu offering it says too. */
export const keysOf = (action: DesignAction): string | undefined =>
	BINDINGS.find((binding) => binding.action === action)?.keys

/** The names a key has when pressed, where they are not the letter itself. */
const NAMED = new Map(
	Object.entries({
		"]": { key: "]", code: "BracketRight" },
		"[": { key: "[", code: "BracketLeft" },
		"=": { key: "=", code: "Equal" },
		"-": { key: "-", code: "Minus" },
		enter: { key: "Enter", code: "Enter" },
		backspace: { key: "Backspace", code: "Backspace" },
	}),
)

/** The key an action is bound to, as pressed: what a menu offering it sends, to do what the key does. */
export const pressOf = (action: DesignAction): Pressed => {
	const parts = (keysOf(action) ?? "").split("+")
	const last = parts.at(-1) ?? ""
	return {
		...(NAMED.get(last) ?? {
			key: last,
			code: /^\d$/u.test(last) ? `Digit${last}` : `Key${last.toUpperCase()}`,
		}),
		mod: parts.includes("mod"),
		shift: parts.includes("shift"),
		alt: parts.includes("alt"),
	}
}

/** What a key pressed on the canvas asks for, if anything. */
export const actionOf = (pressed: Pressed): DesignAction | undefined =>
	BINDINGS.find((binding) => binding.matches?.(pressed) === true)?.action

/**
 * The tools' keys (those that add a layer, the pen's and the pointer's), and those that move around
 * the canvas: the rest act on layers.
 */
const ADDING: ReadonlySet<string> = new Set(["f", "a", "t", "r", "o", "s", "p", "v", "mod+shift+k"])
const VIEWING: ReadonlySet<DesignAction | undefined> = new Set<DesignAction | undefined>([
	"togglePins",
	"togglePixelGrid",
	"togglePixelSnap",
	"toggleGuides",
	"toggleRulers",
	"togglePointers",
	"showDesign",
	"showTheme",
	"showIcons",
	"zoomIn",
	"zoomOut",
	"zoomReset",
	"fitAll",
	"fitSelected",
	"nextPage",
	"previousPage",
])

/** Keys of the view that the canvas hears as they are held, or the page as a tool's. */
const VIEWING_KEYS: ReadonlySet<string> = new Set(["c", "/", "h", "z", "mod+.", "mod+shift+\\"])

const isViewing = (binding: Binding) =>
	VIEWING.has(binding.action) || VIEWING_KEYS.has(binding.keys)

/** The design's keys as ? shows them, in parts, read from the same table the canvas acts on. */
export const DESIGN_PARTS: ReadonlyArray<{
	readonly heading: string
	readonly entries: ReadonlyArray<KeymapEntry>
}> = [
	{ heading: "Add", test: (binding: Binding) => ADDING.has(binding.keys) },
	{
		heading: "Layers",
		test: (binding: Binding) => !ADDING.has(binding.keys) && !isViewing(binding),
	},
	{ heading: "The canvas", test: isViewing },
].map(({ heading, test }) => {
	const bound = BINDINGS.filter(test)
	return {
		heading,
		// two keys for one thing are one row: the sheet tells its rows apart by what they do
		entries: [...new Set(bound.map(({ label }) => label))].map((does): KeymapEntry => ({
			keys: bound.flatMap(({ keys, label }) => (label === does ? [keys] : [])),
			does,
		})),
	}
})
