import { Effect } from "effect"

/** Letters of many widths: few fonts draw all of them as wide as another does. */
const SAMPLE = "mmmmmmmmmmlliWQ@&0123456789"
const FALLBACKS = ["serif", "sans-serif", "monospace"]

/**
 * The families, of those given, that this browser draws in another font. One it has draws the
 * sample its own width, whatever is named after it; one it lacks is as wide as each fallback.
 * `document.fonts.check` can't say: some browsers answer true for a name they don't know.
 */
export const notInstalled = (families: ReadonlyArray<string>) =>
	Effect.sync((): ReadonlyArray<string> => {
		const context = globalThis.document?.createElement("canvas").getContext("2d") ?? null
		if (context === null) {
			return families
		}
		const widthIn = (stack: string) => {
			context.font = `72px ${stack}`
			return context.measureText(SAMPLE).width
		}
		return families.filter((family) =>
			FALLBACKS.every(
				(fallback) =>
					widthIn(`"${family.replaceAll(/["\\]/gu, "")}", ${fallback}`) === widthIn(fallback),
			),
		)
	})
