import { Effect, Queue, Schema, Stream } from "effect"
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http"
import { forgetMeasures } from "../ui/uicontext/components/canvas/Measure.ts"
import type { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { sketchFonts } from "../ui/uicontext/components/canvas/Sketch.ts"

// The three fonts a whiteboard writes in come with the app (entry.ts), so a board looks the same
// on every machine. Here: boards kept before they did, the moment a font arrives, and the fonts a
// picture of the board takes with it.

/** What "Normal" and "Code" were kept as before the app brought its own fonts for them. */
const BEFORE: ReadonlyMap<string, string> = new Map([
	["Inter, ui-sans-serif, system-ui, sans-serif", sketchFonts.sans],
	['ui-monospace, "SF Mono", Menlo, Consolas, monospace', sketchFonts.mono],
])

/** The shapes with "Normal" and "Code" in the fonts they go by now. The same array when all were. */
export const inBoardFonts = (shapes: ReadonlyArray<Shape>): ReadonlyArray<Shape> => {
	const old = shapes.some((shape) => BEFORE.has(shape.font?.family ?? ""))
	return old
		? shapes.map((shape) => {
				const family = BEFORE.get(shape.font?.family ?? "")
				return shape.font === undefined || family === undefined
					? shape
					: { ...shape, font: { ...shape.font, family } }
			})
		: shapes
}

/**
 * Asks for the board's fonts, and says each time one has arrived. Words are measured in whatever
 * stood in for a font until then, so what was measured is forgotten first.
 */
export const fontsArrive = Stream.callback<void>((queue) => {
	const arrived = () => {
		forgetMeasures()
		Queue.offerUnsafe(queue, undefined)
	}
	return Effect.acquireRelease(
		Effect.sync(() => {
			// a browser without the font list, and a test's page, draw in what they have
			const fonts: FontFaceSet | undefined =
				typeof document === "undefined" ? undefined : document.fonts
			fonts?.addEventListener("loadingdone", arrived)
			for (const family of Object.values(sketchFonts)) {
				// one that can't be fetched leaves the next in its stack: nothing to say
				void fonts?.load(`400 16px ${family}`).catch(() => undefined)
			}
			return fonts
		}),
		(fonts) => Effect.sync(() => fonts?.removeEventListener("loadingdone", arrived)),
	)
})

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
const covers = (range: string, letters: ReadonlySet<number>) =>
	range.trim() === "" ||
	range.split(",").some((part) => {
		const [first = "", last = first] = part.trim().replace(/^u\+/iu, "").split("-")
		const from = Number.parseInt(first.replaceAll("?", "0"), 16)
		const to = Number.parseInt(last.replaceAll("?", "F"), 16)
		return [...letters].some((letter) => letter >= from && letter <= to)
	})

/** The faces a drawing is written in: those of a font it names that have a letter it uses. */
export const facesFor = (svg: string, faces: ReadonlyArray<Face>): ReadonlyArray<Face> => {
	const letters = new Set(
		[...svg.matchAll(/<tspan[^>]*>([^<]*)</gu)].flatMap(([, words = ""]) =>
			Array.from(words, (letter) => letter.codePointAt(0) ?? 0),
		),
	)
	const families = [...svg.matchAll(/font-family="([^"]*)"/gu)].map(([, stack = ""]) => stack)
	return faces.filter(
		(face) => families.some((stack) => stack.includes(face.family)) && covers(face.range, letters),
	)
}

/** A drawing with its fonts in it: each face and its file, held as data. */
export const withFaces = (
	svg: string,
	held: ReadonlyArray<{ readonly face: Face; readonly data: string }>,
) => {
	if (held.length === 0) {
		return svg
	}
	const rules = held.map(
		({ face, data }) =>
			`@font-face{font-family:"${face.family}";font-style:${face.style};font-weight:${face.weight};src:url(${data}) format("woff2");${face.range === "" ? "" : `unicode-range:${face.range};`}}`,
	)
	return svg.replace(/^<svg[^>]*>/u, (open) => `${open}<style>${rules.join("")}</style>`)
}

// read when it is asked: a test's page has no such class
const isFontFace = (rule: CSSRule): rule is CSSFontFaceRule =>
	Schema.is(Schema.instanceOf(CSSFontFaceRule))(rule)

/** The faces this page has, as its style sheets say them. */
const facesHere = (): ReadonlyArray<Face> =>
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

/** A file as data an SVG can hold: of the kind named, or the one it is sent as. */
export const dataOf = (url: string, kind?: string) =>
	HttpClient.get(url).pipe(
		Effect.flatMap(HttpClientResponse.filterStatusOk),
		Effect.flatMap((answer) =>
			Effect.map(answer.arrayBuffer, (held) => {
				const type = kind ?? answer.headers["content-type"] ?? "application/octet-stream"
				const bytes = Array.from(new Uint8Array(held), (byte) => String.fromCharCode(byte))
				return `data:${type};base64,${btoa(bytes.join(""))}`
			}),
		),
		// another site may refuse a request with a header it doesn't know
		Effect.provideService(HttpClient.TracerPropagationEnabled, false),
		Effect.provide(FetchHttpClient.layer),
	)

/**
 * A drawing that carries the fonts it is written in, so it looks the same wherever it is opened,
 * and when it is drawn onto a PNG, which sees none of the page's. A font that can't be read is
 * left out: the drawing falls back to the next in its stack.
 */
export const withFonts = (svg: string): Effect.Effect<string> =>
	Effect.suspend(() =>
		Effect.forEach(
			facesFor(svg, facesHere()),
			(face) =>
				dataOf(face.url, "font/woff2").pipe(
					Effect.map((data) => [{ face, data }]),
					Effect.orElseSucceed(() => []),
				),
			{ concurrency: 4 },
		),
	).pipe(Effect.map((held) => withFaces(svg, held.flat())))

/** Where a drawing's pictures are kept, each once: those not already in it as data. */
export const picturesIn = (svg: string): ReadonlyArray<string> => [
	...new Set(
		[...svg.matchAll(/<image href="([^"]+)"/gu)].flatMap(([, href = ""]) =>
			href.startsWith("data:") ? [] : [href],
		),
	),
]

/** A drawing with these pictures in it, each where its address was. */
export const withPictures = (svg: string, held: ReadonlyMap<string, string>): string =>
	svg.replaceAll(/<image href="([^"]+)"/gu, (whole, href: string) => {
		const data = held.get(href)
		return data === undefined ? whole : `<image href="${data}"`
	})

/**
 * A drawing that carries all it draws with, its pictures and its fonts: what is drawn onto a PNG,
 * or opened on its own, fetches nothing. A picture that can't be read is left out.
 */
export const carrying = (svg: string): Effect.Effect<string> =>
	Effect.forEach(
		picturesIn(svg),
		(href) =>
			dataOf(href.replaceAll("&amp;", "&")).pipe(
				Effect.map((data) => [[href, data] as const]),
				Effect.orElseSucceed(() => []),
			),
		{ concurrency: 4 },
	).pipe(Effect.flatMap((held) => withFonts(withPictures(svg, new Map(held.flat())))))
