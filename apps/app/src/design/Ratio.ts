/** What the inspector's Keep proportions button is called, and how the page remembers it is on. */
export const KEEP_PROPORTIONS = "Keep proportions"

/** A size written as pixels alone: its number. */
const pixels = (value: string | undefined): number | undefined => {
	const found = /^(\d+(?:\.\d+)?)px$/u.exec(value ?? "")?.[1]
	return found === undefined ? undefined : Number(found)
}

/**
 * The size the other side takes when one side is typed, so the layer keeps its proportions: the
 * other side's property and value. Nothing when the layer's sides are not both in pixels, or what
 * is typed is not a number of them.
 */
export const proportional = (
	styles: Readonly<Record<string, string>>,
	axis: "width" | "height",
	typed: string,
): { readonly prop: "width" | "height"; readonly value: string } | undefined => {
	const other = axis === "width" ? "height" : "width"
	const near = pixels(styles[axis])
	const far = pixels(styles[other])
	const to = pixels(/^\d+(?:\.\d+)?$/u.test(typed.trim()) ? `${typed.trim()}px` : typed.trim())
	if (near === undefined || far === undefined || to === undefined || near === 0) {
		return undefined
	}
	return { prop: other, value: `${Math.round((to * far) / near)}px` }
}
