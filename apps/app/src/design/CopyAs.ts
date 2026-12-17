import { layerReact } from "@kira/board/CanvasReact"
import { layerTailwind } from "@kira/board/CanvasTailwind"
import type { Canvas, Layer } from "@kira/board/Canvas"
import { standing } from "./Drawing.ts"

/**
 * The ways to copy the selected layer to use outside kira, once: what each menu offers, the key
 * each has, and what is written. The picture is drawn by the page (CopyLayerPng).
 */
export type Code = "react" | "tailwind" | "svg"

const COPIES = [
	{ value: "copy-react", label: "Copy as React", shortcut: "alt+r", as: "react" },
	{ value: "copy-tailwind", label: "Copy as Tailwind", shortcut: "alt+t", as: "tailwind" },
	{ value: "copy-svg", label: "Copy as SVG", shortcut: undefined, as: "svg" },
	{ value: "copy-png", label: "Copy as PNG", shortcut: "mod+shift+c", as: "png" },
] as const

/** A menu's rows for a layer of this kind: only a drawing is an SVG, and a picture needs it drawn. */
export const copyRows = (kind: string | undefined, drawn: boolean) =>
	COPIES.flatMap(({ value, label, shortcut, as }) =>
		as === "svg" && kind !== "vector"
			? []
			: [
					{
						_tag: "Item" as const,
						value,
						label,
						...(shortcut === undefined ? {} : { shortcut }),
						disabled: as === "png" && !drawn,
					},
				],
	)

/** What a menu's pick copies the layer as, if it names a copy. */
export const copyOf = (value: string) => COPIES.find((each) => each.value === value)?.as

/** What the page says once it is on the clipboard. */
export const CODE_COPIED: Readonly<Record<Code, string>> = {
	react: "Copied as React",
	tailwind: "Copied as Tailwind",
	svg: "Copied as SVG",
}

/** A layer as code, its pictures read from `origin`; nothing for an SVG of what isn't a drawing. */
export const codeOf = (
	canvas: Canvas,
	layer: Layer,
	as: Code,
	origin: string,
): string | undefined => {
	switch (as) {
		case "react":
			return layerReact(canvas, layer, origin)
		case "tailwind":
			return layerTailwind(canvas, layer, origin)
		case "svg":
			return layer.kind === "vector" ? standing(layer.content) : undefined
	}
}
