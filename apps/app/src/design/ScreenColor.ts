import { shaderIn, shaderText, SOLID } from "@kira/board/Shader"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { colorFromScreen } from "../ui/uicontext/components/canvas/Eyedropper.ts"
import { lookOf, withLook } from "./Drawing.ts"
import { paintedOver, readFills, writeFills } from "./Fills.ts"
import type { Change } from "./DesignPageRead.ts"
import type { Layer } from "./StageTypes.ts"

// The canvas's I: a color picked off the screen, put on what is selected.

/** What came of it. */
export const ScreenColorPicked = UiSchema.TaggedEnum({
	Found: { color: Schema.String },
	/** this browser can't pick from the screen */
	Unsupported: {},
	/** put away without a pick */
	PutAway: {},
})

export class PickScreenColor extends AppCommand.Service<PickScreenColor>()(
	"kira/design/PickScreenColor",
	{ args: {}, success: ScreenColorPicked },
) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			colorFromScreen.pipe(
				Effect.match({
					onSuccess: (color) => ScreenColorPicked.Found({ color: color.toLowerCase() }),
					onFailure: ({ unsupported }) =>
						unsupported ? ScreenColorPicked.Unsupported() : ScreenColorPicked.PutAway(),
				}),
			),
		),
	)
}

/**
 * The changes that give a layer this color: its fill on top, a text's words, or a drawing's inside
 * (its line, when it has no inside), or the first of a shader's.
 */
export const coloredBy = (layer: Layer, color: string): ReadonlyArray<Change> => {
	if (layer.kind === "vector") {
		const inner = lookOf(layer.content)?.fill ?? ""
		const value = withLook(layer.content, inner === "none" ? "stroke" : "fill", color)
		return value === layer.content
			? []
			: [{ _tag: "SetLayer" as const, layer: layer.id, slot: "content" as const, value }]
	}
	if (layer.kind === "shader") {
		const shader = shaderIn(layer.content)
		return shader === undefined || !SOLID.test(color.toLowerCase())
			? []
			: [
					{
						_tag: "SetLayer" as const,
						layer: layer.id,
						slot: "content" as const,
						value: shaderText({
							...shader,
							colors: [color.toLowerCase(), ...shader.colors.slice(1)],
						}),
					},
				]
	}
	const text = layer.kind === "text"
	return writeFills(paintedOver(readFills(layer.styles, text), color), text).map(
		([prop, value]) => ({
			_tag: "SetStyle" as const,
			layer: layer.id,
			prop,
			value: value === "" ? null : value,
		}),
	)
}
