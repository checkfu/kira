import type { State } from "./States.ts"

// What Tailwind v4 calls things: read by what writes a layer in its classes (CanvasTailwind.ts) and
// by what reads classes back (TailwindRead.ts), so the two can't come to disagree.

/** Parts of what holds it. */
export const PARTS: ReadonlyMap<string, string> = new Map([
	["50%", "1/2"],
	["25%", "1/4"],
	["75%", "3/4"],
	["20%", "1/5"],
	["40%", "2/5"],
	["60%", "3/5"],
	["80%", "4/5"],
	["100%", "full"],
])

export const SIZES: ReadonlyMap<string, string> = new Map([
	["auto", "auto"],
	["none", "none"],
	["fit-content", "fit"],
	["min-content", "min"],
	["max-content", "max"],
])

/** Properties whose every common value has a class of its own. */
export const NAMED: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map([
	["position", { static: "static", relative: "relative", absolute: "absolute" }],
	[
		"display",
		{
			flex: "flex",
			"inline-flex": "inline-flex",
			block: "block",
			"inline-block": "inline-block",
			inline: "inline",
			grid: "grid",
			none: "hidden",
		},
	],
	["visibility", { visible: "visible", hidden: "invisible" }],
	[
		"flex-direction",
		{
			row: "flex-row",
			column: "flex-col",
			"row-reverse": "flex-row-reverse",
			"column-reverse": "flex-col-reverse",
		},
	],
	["flex-wrap", { wrap: "flex-wrap", nowrap: "flex-nowrap", "wrap-reverse": "flex-wrap-reverse" }],
	[
		"justify-content",
		{
			"flex-start": "justify-start",
			"flex-end": "justify-end",
			center: "justify-center",
			"space-between": "justify-between",
			"space-around": "justify-around",
			"space-evenly": "justify-evenly",
			stretch: "justify-stretch",
		},
	],
	[
		"align-items",
		{
			"flex-start": "items-start",
			"flex-end": "items-end",
			center: "items-center",
			baseline: "items-baseline",
			stretch: "items-stretch",
		},
	],
	[
		"align-content",
		{
			"flex-start": "content-start",
			"flex-end": "content-end",
			center: "content-center",
			"space-between": "content-between",
			"space-around": "content-around",
			"space-evenly": "content-evenly",
			stretch: "content-stretch",
		},
	],
	[
		"align-self",
		{
			auto: "self-auto",
			"flex-start": "self-start",
			"flex-end": "self-end",
			center: "self-center",
			baseline: "self-baseline",
			stretch: "self-stretch",
		},
	],
	["grid-auto-flow", { row: "grid-flow-row", column: "grid-flow-col", dense: "grid-flow-dense" }],
	["box-sizing", { "border-box": "box-border", "content-box": "box-content" }],
	["background-size", { auto: "bg-auto", cover: "bg-cover", contain: "bg-contain" }],
	["background-position", { center: "bg-center", top: "bg-top", bottom: "bg-bottom" }],
	[
		"background-repeat",
		{
			repeat: "bg-repeat",
			"no-repeat": "bg-no-repeat",
			"repeat-x": "bg-repeat-x",
			"repeat-y": "bg-repeat-y",
		},
	],
	[
		"background-clip",
		{
			"border-box": "bg-clip-border",
			"padding-box": "bg-clip-padding",
			"content-box": "bg-clip-content",
			text: "bg-clip-text",
		},
	],
	["isolation", { isolate: "isolate", auto: "isolation-auto" }],
	[
		"font-weight",
		{
			"100": "font-thin",
			"200": "font-extralight",
			"300": "font-light",
			"400": "font-normal",
			normal: "font-normal",
			"500": "font-medium",
			"600": "font-semibold",
			"700": "font-bold",
			bold: "font-bold",
			"800": "font-extrabold",
			"900": "font-black",
		},
	],
	["font-style", { italic: "italic", normal: "not-italic" }],
	[
		"text-align",
		{
			left: "text-left",
			center: "text-center",
			right: "text-right",
			justify: "text-justify",
			start: "text-start",
			end: "text-end",
		},
	],
	[
		"text-decoration-line",
		{
			underline: "underline",
			overline: "overline",
			"line-through": "line-through",
			none: "no-underline",
		},
	],
	[
		"text-transform",
		{
			uppercase: "uppercase",
			lowercase: "lowercase",
			capitalize: "capitalize",
			none: "normal-case",
		},
	],
	["text-overflow", { ellipsis: "text-ellipsis", clip: "text-clip" }],
	[
		"text-wrap",
		{ wrap: "text-wrap", nowrap: "text-nowrap", balance: "text-balance", pretty: "text-pretty" },
	],
	[
		"white-space",
		{
			normal: "whitespace-normal",
			nowrap: "whitespace-nowrap",
			pre: "whitespace-pre",
			"pre-line": "whitespace-pre-line",
			"pre-wrap": "whitespace-pre-wrap",
			"break-spaces": "whitespace-break-spaces",
		},
	],
	["word-break", { "break-all": "break-all", "keep-all": "break-keep" }],
	[
		"object-fit",
		{
			contain: "object-contain",
			cover: "object-cover",
			fill: "object-fill",
			none: "object-none",
			"scale-down": "object-scale-down",
		},
	],
	["object-position", { center: "object-center", top: "object-top", bottom: "object-bottom" }],
])

export const RADII: ReadonlyMap<string, string> = new Map([
	["0", "none"],
	["0px", "none"],
	["2px", "xs"],
	["4px", "sm"],
	["6px", "md"],
	["8px", "lg"],
	["12px", "xl"],
	["16px", "2xl"],
	["24px", "3xl"],
	["32px", "4xl"],
	["9999px", "full"],
])

/** The named text sizes: each sets a line height too, so a name is used only where one is set. */
export const TEXT_SIZES: ReadonlyMap<string, string> = new Map([
	["12px", "xs"],
	["14px", "sm"],
	["16px", "base"],
	["18px", "lg"],
	["20px", "xl"],
	["24px", "2xl"],
	["30px", "3xl"],
	["36px", "4xl"],
	["48px", "5xl"],
	["60px", "6xl"],
	["72px", "7xl"],
	["96px", "8xl"],
	["128px", "9xl"],
])

export const LEADINGS: ReadonlyMap<string, string> = new Map([
	["1", "none"],
	["1.25", "tight"],
	["1.375", "snug"],
	["1.5", "normal"],
	["1.625", "relaxed"],
	["2", "loose"],
])

export const TRACKINGS: ReadonlyMap<string, string> = new Map([
	["-0.05em", "tighter"],
	["-0.025em", "tight"],
	["0em", "normal"],
	["0.025em", "wide"],
	["0.05em", "wider"],
	["0.1em", "widest"],
])

/** What Tailwind calls each state: of a layer's own, of a button, and of the button a layer is in. */
export const VARIANTS = {
	placeholder: { own: "placeholder:", button: "placeholder:", within: "placeholder:" },
	checked: { own: "checked:", button: "checked:", within: "group-checked:" },
	hover: { own: "hover:", button: "enabled:hover:", within: "group-enabled:group-hover:" },
	focus: { own: "focus-visible:", button: "focus-visible:", within: "group-focus-visible:" },
	pressed: { own: "active:", button: "enabled:active:", within: "group-enabled:group-active:" },
	disabled: { own: "disabled:", button: "disabled:", within: "group-disabled:" },
} as const satisfies Record<State, Readonly<Record<"own" | "button" | "within", string>>>
