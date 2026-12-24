import { layerReact } from "@kira/board/CanvasReact"
import { layerTailwind } from "@kira/board/CanvasTailwind"
import type { Canvas, Layer } from "@kira/board/Canvas"
import { standing } from "./Drawing.ts"
import type { SvgNotes } from "./ExportSvg.ts"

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

/** A menu's rows: a picture needs the layer drawn, and so does an SVG of anything but a drawing. */
export const copyRows = (kind: string | undefined, drawn: boolean) =>
	COPIES.map(({ value, label, shortcut, as }) => ({
		_tag: "Item" as const,
		value,
		label,
		...(shortcut === undefined ? {} : { shortcut }),
		disabled: !drawn && (as === "png" || (as === "svg" && kind !== "vector")),
	}))

/** What a menu's pick copies the layer as, if it names a copy. */
export const copyOf = (value: string) => COPIES.find((each) => each.value === value)?.as

/** What the page says once it is on the clipboard. */
export const CODE_COPIED: Readonly<Record<Code, string>> = {
	react: "Copied as React",
	tailwind: "Copied as Tailwind",
	svg: "Copied as SVG",
}

/** A layer as code, its pictures read from `origin`; an SVG of what isn't a drawing is drawn instead (CopyLayerSvg). */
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

const listed = (names: ReadonlyArray<string>) => {
	const [first = "", ...more] = names
	return more.length === 0
		? first
		: more.length === 1
			? `${first} and ${more[0] ?? ""}`
			: `${first} and ${more.length} more layers`
}

/** What is said of an SVG that isn't all shapes and words; undefined when it is. */
export const svgSaid = ({ pictures, behind }: SvgNotes): string | undefined => {
	const said = [
		...(pictures.length === 0
			? []
			: [
					pictures.length === 1
						? `${listed(pictures)} is a picture in the SVG, which can't draw it as shapes.`
						: `${listed(pictures)} are pictures in the SVG, which can't draw them as shapes.`,
				]),
		...(behind.length === 0
			? []
			: [
					`${listed(behind)} may look different: few apps blur or blend what is behind a layer in an SVG.`,
				]),
	]
	return said.length === 0 ? undefined : said.join(" ")
}
