// What the browser draws a layer with, for the properties the inspector shows: read where the
// layer is drawn, and shown greyed in a property's field when nothing stores it, so the field
// says what the layer is. A value that only restates what the property is when nothing sets it
// is left out: a greyed "none" or "normal" says nothing.

/** The properties the inspector shows that are worth reading as drawn. */
export const COMPUTED_PROPS = [
	"width",
	"height",
	"min-width",
	"min-height",
	"max-width",
	"max-height",
	"position",
	"align-self",
	"left",
	"top",
	"rotate",
	"flex-grow",
	"grid-column-end",
	"grid-row-end",
	"display",
	"flex-direction",
	"align-items",
	"justify-content",
	"row-gap",
	"column-gap",
	"flex-wrap",
	"grid-auto-flow",
	"grid-template-columns",
	"grid-template-rows",
	"padding-top",
	"padding-right",
	"padding-bottom",
	"padding-left",
	"object-fit",
	"object-position",
	"border-top-left-radius",
	"border-top-right-radius",
	"border-bottom-right-radius",
	"border-bottom-left-radius",
	"opacity",
	"filter",
	"backdrop-filter",
	"mix-blend-mode",
	"overflow-x",
	"overflow-y",
	"box-shadow",
	"background-color",
	"color",
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"line-height",
	"letter-spacing",
	"text-align",
	"text-transform",
	"text-decoration-line",
	"text-wrap",
] as const

/** What any property reads as when nothing sets it. */
const NOTHING = new Set(["", "none", "normal", "auto", "0px"])

/** What one property reads as when nothing sets it, beyond those any property does. */
const UNSET = new Map<string, ReadonlyArray<string>>([
	["position", ["static"]],
	["flex-grow", ["0"]],
	["display", ["block", "inline"]],
	["flex-direction", ["row"]],
	["flex-wrap", ["nowrap"]],
	["grid-auto-flow", ["row"]],
	["object-fit", ["fill"]],
	["object-position", ["50% 50%"]],
	["opacity", ["1"]],
	["overflow-x", ["visible"]],
	["overflow-y", ["visible"]],
	["background-color", ["rgba(0, 0, 0, 0)", "transparent"]],
	["text-align", ["start"]],
	["text-wrap", ["wrap"]],
])

/** A number the browser worked out to many places, to two: 123.4567px reads 123.46px. */
const tidy = (value: string) =>
	value.replaceAll(/-?\d+\.\d{3,}/gu, (number) => String(Math.round(Number(number) * 100) / 100))

/** The inspector's properties as `style` draws them, leaving out those that say nothing. */
export const computedOf = (
	style: Pick<CSSStyleDeclaration, "getPropertyValue">,
): Record<string, string> =>
	Object.fromEntries(
		COMPUTED_PROPS.flatMap((prop) => {
			const value = tidy(style.getPropertyValue(prop).trim())
			return NOTHING.has(value) || (UNSET.get(prop) ?? []).includes(value) ? [] : [[prop, value]]
		}),
	)
