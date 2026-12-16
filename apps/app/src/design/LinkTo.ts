import { Schema } from "effect"

// What a link from a design can be to: the whole file, the page shown, or the layer picked.

export const LinkTo = Schema.Literals(["file", "page", "layer"])
export type LinkTo = typeof LinkTo.Type

/** The words a link's copy is told in: whose link it is. */
export const LINK_OF = {
	file: "this design",
	page: "this page",
	layer: "this layer",
} as const satisfies { readonly [Of in LinkTo]: string }

/** Share's rows in a design: the layer's is off while none is picked. */
export const designLinks = (layerPicked: boolean) => [
	{ value: "file", label: "Copy link to file", disabled: false },
	{ value: "page", label: "Copy link to page", disabled: false },
	{ value: "layer", label: "Copy link to layer", shortcut: "mod+l", disabled: !layerPicked },
]

/** What a row's value names, or nothing for one that is not a link. */
export const linkToOf = (value: string): LinkTo | undefined =>
	value === "file" || value === "page" || value === "layer" ? value : undefined
