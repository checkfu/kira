import { Schema } from "effect"

// The fonts the app brings with it (entry.ts), as its style sheets say them: what a picture or a page
// made outside this one needs to write words as this page does.

/** One of the page's `@font-face` rules: the letters it has, and where its file is. */
export interface Face {
	readonly family: string
	readonly style: string
	readonly weight: string
	/** its `unicode-range`; empty for every letter */
	readonly range: string
	readonly url: string
}

/** Whether a `unicode-range` covers any of these letters. */
export const covers = (range: string, letters: ReadonlySet<number>) =>
	range.trim() === "" ||
	range.split(",").some((part) => {
		const [first = "", last = first] = part.trim().replace(/^u\+/iu, "").split("-")
		const from = Number.parseInt(first.replaceAll("?", "0"), 16)
		const to = Number.parseInt(last.replaceAll("?", "F"), 16)
		return [...letters].some((letter) => letter >= from && letter <= to)
	})

// read when it is asked: a test's page has no such class
const isFontFace = (rule: CSSRule): rule is CSSFontFaceRule =>
	Schema.is(Schema.instanceOf(CSSFontFaceRule))(rule)

/** The faces this page has, as its style sheets say them. */
export const facesHere = (): ReadonlyArray<Face> =>
	// a test's page has no style sheets
	(typeof document === "undefined" ? [] : [...document.styleSheets]).flatMap((sheet) => {
		try {
			return [...sheet.cssRules].flatMap((rule) => {
				if (!isFontFace(rule)) {
					return []
				}
				const said = (name: string) => rule.style.getPropertyValue(name)
				const file = /url\(\s*["']?([^"')]+\.woff2[^"')]*)["']?\s*\)/u.exec(said("src"))?.[1]
				return file === undefined
					? []
					: [
							{
								family: said("font-family").replaceAll(/["']/gu, ""),
								style: said("font-style") || "normal",
								weight: said("font-weight") || "400",
								range: said("unicode-range"),
								url: new URL(file, sheet.href ?? document.baseURI).href,
							},
						]
			})
		} catch {
			// another site's sheet can't be read, and none of these fonts is in one
			return []
		}
	})

/** These faces as rules for another page on this site: each file is read when a letter needs it. */
export const faceRules = (faces: ReadonlyArray<Face>): string =>
	faces
		.map(
			({ family, style, weight, range, url }) =>
				`@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};src:url("${url}") format("woff2");${range === "" ? "" : `unicode-range:${range};`}}`,
		)
		.join("")
