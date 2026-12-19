/**
 * What a browser's own sheet gives a tag, as far as a design would miss it, written as a style
 * attribute is: both readers of HTML (a design's DesignDraw, and a paste on a canvas) read a tag's
 * look from here, each as it reads a style, so one snippet looks the same drawn or pasted.
 */
const LOOKS = {
	h1: "font-size: 32px; font-weight: 700",
	h2: "font-size: 24px; font-weight: 700",
	h3: "font-size: 20px; font-weight: 700",
	h4: "font-size: 16px; font-weight: 700",
	h5: "font-size: 14px; font-weight: 700",
	h6: "font-size: 12px; font-weight: 700",
	strong: "font-weight: 700",
	b: "font-weight: 700",
	th: "font-weight: 700",
	em: "font-style: italic",
	i: "font-style: italic",
	small: "font-size: 13px",
	code: "font-family: monospace",
	a: "text-decoration: underline",
	u: "text-decoration: underline",
	// its words in its middle, as a browser draws a button
	button:
		"padding: 6px 12px; border: 1px solid #767676; border-radius: 4px; background: #EFEFEF; text-align: center; align-content: center",
} satisfies Readonly<Record<string, string>>

/** A tag's look, as a style attribute writes it; none for a tag the sheet gives nothing. */
export const tagLooks = (tag: string): string =>
	Object.entries(LOOKS).find(([named]) => named === tag)?.[1] ?? ""
