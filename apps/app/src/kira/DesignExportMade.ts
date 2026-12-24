import { readVersion } from "@kira/board/CanvasStore"
import { PicturesHtml } from "@kira/board/CanvasHtml"
import { lookedAt } from "@kira/board/Looks"
import type { FontSource } from "@kira/board/FontFile"
import { shadersShot } from "../design/Shades.ts"
import { Effect } from "effect"
import { HttpClientResponse } from "effect/http"
import type { HttpClient } from "effect/http"
import { HtmlFiles } from "effect/ui/html"
import { zipSync } from "fflate"
import { appFacesIn, facesOf, groundOf, heldWithin, storedIn } from "@kira/board/LookDocument"
import { pageOf } from "../design/Export.ts"
import { picturesPdf } from "../design/ExportPdf.ts"
import { MIME, pixelsOf } from "../design/ExportSettings.ts"
import type { Pixels } from "../design/ExportSettings.ts"
import { fontsIn } from "../design/Fonts.ts"
import { lookPicture, measured, onPixels, scaleOf } from "../design/Look.ts"
import { notesOf, standIns, svgOf } from "../design/ExportSvg.ts"
import type { StandIn, SvgNotes } from "../design/ExportSvg.ts"
import { readForSvg, UNTURNED } from "../design/SvgRead.ts"
import { facesHere } from "../PageFaces.ts"
import { copyExport } from "../ui/uicontext/components/canvas/ExportFile.ts"
import { copyFailed } from "./CopyFailed.ts"
import type { Drawn, ExportFile } from "./DesignExport.ts"

// How what leaves a design is made (DesignExport.ts asks for it): its pictures, fonts, zips and
// PDFs. Fetched with a design's page, so no other page waits for it.

/** Bytes as a data address: what a picture can hold in itself. */
const asDataUrl = (type: string, bytes: Uint8Array) => {
	let text = ""
	for (const byte of bytes) {
		text += String.fromCharCode(byte)
	}
	return `data:${type};base64,${btoa(text)}`
}

/** How good a picture that loses detail is: a JPG, a WebP or an AVIF. */
const QUALITY = 0.92

/**
 * An SVG drawn onto a canvas at `scale` times its size, as a picture of one kind. A JPG has no
 * see-through, so it is drawn on white. A browser that can't write the kind answers with a PNG
 * instead: that is no picture of the kind, and is refused.
 */
export const asPicture = (
	picture: string,
	size: { readonly width: number; readonly height: number },
	scale: number,
	type: string,
) =>
	new Promise<{ readonly blob: Blob; readonly pixels: Pixels }>((resolve, reject) => {
		const image = new Image()
		image.addEventListener("load", () => {
			const canvas = document.createElement("canvas")
			const pixels = pixelsOf(size, scale)
			canvas.width = pixels.width
			canvas.height = pixels.height
			const pen = canvas.getContext("2d")
			if (pen === null) {
				reject(new Error("undrawn"))
				return
			}
			if (type === MIME.jpg) {
				pen.fillStyle = "#ffffff"
				pen.fillRect(0, 0, canvas.width, canvas.height)
			}
			pen.drawImage(image, 0, 0, canvas.width, canvas.height)
			canvas.toBlob(
				(blob) =>
					blob === null || blob.type !== type
						? reject(new Error("undrawn"))
						: resolve({ blob, pixels }),
				type,
				QUALITY,
			)
		})
		image.addEventListener("error", () => reject(new Error("undrawn")))
		image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(picture)}`
	})

/**
 * What a layer's HTML draws from this site, read as data so a picture or a page of it fetches
 * nothing: the stored files it shows, those of the design's fonts it names, and the app's own
 * fonts its words are in. A file that cannot be read is left out.
 */
const carriedBy = (http: HttpClient.HttpClient, html: string, fonts: ReadonlyArray<FontSource>) => {
	const dataOf = (src: string, kind?: string) =>
		http.get(src).pipe(
			Effect.flatMap(HttpClientResponse.filterStatusOk),
			Effect.flatMap((got) =>
				Effect.map(got.arrayBuffer, (bytes): ReadonlyArray<string> => [
					asDataUrl(
						kind ?? got.headers["content-type"] ?? "application/octet-stream",
						new Uint8Array(bytes),
					),
				]),
			),
			Effect.orElseSucceed((): ReadonlyArray<string> => []),
		)
	return Effect.gen(function* () {
		const read = yield* Effect.forEach(storedIn(html), (src) =>
			Effect.map(dataOf(src), (data) => data.map((each) => [src, each] as const)),
		)
		const held = yield* Effect.forEach(fontsIn(html, fonts), (font) =>
			Effect.map(dataOf(font.file), (data) => data.map((each) => ({ ...font, data: each }))),
		)
		const own = yield* Effect.forEach(
			appFacesIn(html, facesHere()),
			({ family, weight, style, range, url }) =>
				Effect.map(dataOf(url, "font/woff2"), (data) =>
					data.map((each) => ({
						family,
						weight,
						style: style === "italic" ? ("italic" as const) : ("normal" as const),
						...(range !== "" && { range }),
						data: each,
					})),
				),
		)
		return {
			complete: [...read, ...held, ...own].every((group) => group.length > 0),
			files: read.flat(),
			faces: [...own.flat(), ...held.flat()],
		}
	})
}

const bytesOf = (blob: Blob) =>
	Effect.tryPromise({
		try: async () => new Uint8Array(await blob.arrayBuffer()),
		catch: () => "undrawn" as const,
	})

/** The ground some HTML is laid on, with what it draws read in, and its fonts ready. */
export const groundFor = (
	http: HttpClient.HttpClient,
	asked: { readonly html: PicturesHtml; readonly fonts: ReadonlyArray<FontSource> },
	alone?: string,
) =>
	Effect.gen(function* () {
		const { files, faces, complete } = yield* carriedBy(http, asked.html, asked.fonts)
		const held = new Map(files)
		// the words are measured in the fonts they are drawn in
		yield* Effect.forEach(
			fontsIn(asked.html, asked.fonts),
			({ family, weight = "400", style = "normal" }) =>
				// one that can't be loaded leaves the next in its stack
				Effect.ignore(
					Effect.tryPromise({
						try: () => document.fonts.load(`${style} ${weight.split(" ").at(0)} 16px "${family}"`),
						catch: () => "undrawn" as const,
					}),
				),
			{ concurrency: "unbounded", discard: true },
		)
		// a shader is drawn as the still picture of it that is on this page now
		const html = PicturesHtml.make(shadersShot(asked.html))
		return {
			complete,
			ground: groundOf(html, held, alone),
			/** the same, with only one layer of it seen */
			showing: (layer: string) => groundOf(html, held, layer),
			faces,
		}
	})

/** A layer as an SVG that holds it alone, cut from the frame it is in, and the size that is. */
const alone = (
	http: HttpClient.HttpClient,
	fonts: ReadonlyArray<FontSource>,
	{ html, layer }: Drawn,
	scale: number,
) =>
	Effect.gen(function* () {
		const { ground, faces } = yield* groundFor(http, { html, fonts }, layer)
		const found = yield* Effect.tryPromise({
			try: () => measured(ground, layer),
			catch: () => "undrawn" as const,
		})
		if (found === undefined || found.width === 0 || found.height === 0) {
			return yield* Effect.fail("undrawn" as const)
		}
		const cut = onPixels(found, scale)
		return { svg: lookPicture(ground, cut, faces), width: cut.width, height: cut.height }
	})

/** A layer drawn as a picture, with the pictures and fonts it names read first. */
const drawn = (
	http: HttpClient.HttpClient,
	fonts: ReadonlyArray<FontSource>,
	page: Drawn,
	scale: number,
	type: string,
) =>
	Effect.gen(function* () {
		const { svg, ...size } = yield* alone(http, fonts, page, scale)
		return yield* Effect.tryPromise({
			try: () => asPicture(svg, size, scale, type),
			catch: () => "undrawn" as const,
		})
	})

/** What shows only a layer's box, or all of it, as it is before it fades or mixes with what is behind. */
const standInRules = ({ id, of }: StandIn) => {
	const it = `[data-layer=${JSON.stringify(id)}]`
	return (
		`${UNTURNED}<style>[data-ground] ${it} { opacity: 1 !important; mix-blend-mode: normal !important; backdrop-filter: none !important;${of === "box" ? " filter: none !important;" : ""} }` +
		`${of === "box" ? ` [data-ground] ${it} * { visibility: hidden !important; }` : ""}</style>`
	)
}

/** How many times its drawn size a picture in an SVG is. */
const STAND_IN_SCALE = 2

/** A layer as an SVG of shapes and words, and what of it that couldn't say. */
const drawnSvg = (
	http: HttpClient.HttpClient,
	fonts: ReadonlyArray<FontSource>,
	{ html, layer }: Pick<Drawn, "html" | "layer">,
) =>
	Effect.gen(function* () {
		const { ground, showing, faces } = yield* groundFor(http, { html, fonts })
		const read = yield* Effect.tryPromise({
			try: () => readForSvg(ground, layer),
			catch: () => "undrawn" as const,
		})
		if (read === undefined) {
			return yield* Effect.fail("undrawn" as const)
		}
		const pictures = yield* Effect.forEach(standIns(read), (standIn) =>
			Effect.gen(function* () {
				const shown = PicturesHtml.make(standInRules(standIn) + showing(standIn.id))
				const box = yield* Effect.tryPromise({
					try: () => measured(shown, standIn.id),
					catch: () => "undrawn" as const,
				})
				if (box === undefined || box.width === 0 || box.height === 0) {
					return []
				}
				const { past } = standIn
				const cut = {
					x: box.x - past,
					y: box.y - past,
					width: box.width + 2 * past,
					height: box.height + 2 * past,
				}
				const { blob } = yield* Effect.tryPromise({
					try: () =>
						asPicture(lookPicture(shown, cut, faces), cut, scaleOf(cut, STAND_IN_SCALE), MIME.png),
					catch: () => "undrawn" as const,
				})
				return [[standIn.id, asDataUrl(MIME.png, yield* bytesOf(blob))] as const]
			}),
		)
		return {
			svg: svgOf(read, new Map(pictures.flat()), facesOf(faces)),
			notes: notesOf(read),
		}
	})

const NOTHING_LOST: SvgNotes = { pictures: [], behind: [] }

/** One file asked for, as it is saved. */
const written = (http: HttpClient.HttpClient, fonts: ReadonlyArray<FontSource>, file: ExportFile) =>
	Effect.gen(function* () {
		switch (file.as) {
			case "svg": {
				const [first] = file.pages
				if (first === undefined) {
					return yield* Effect.fail("undrawn" as const)
				}
				if (file.markup !== null) {
					return { blob: new Blob([file.markup], { type: MIME.svg }), notes: NOTHING_LOST }
				}
				const { svg, notes } = yield* drawnSvg(http, fonts, first)
				return { blob: new Blob([svg], { type: MIME.svg }), notes }
			}
			case "html": {
				const [first] = file.pages
				if (first === undefined) {
					return yield* Effect.fail("undrawn" as const)
				}
				const carried = yield* carriedBy(http, first.html, fonts)
				const title = file.name.replace(/\.html$/u, "")
				const page = pageOf(
					shadersShot(first.html),
					title,
					heldWithin(carried.files),
					carried.faces,
					location.origin,
				)
				return { blob: new Blob([page], { type: MIME.html }), notes: NOTHING_LOST }
			}
			case "pdf": {
				const pages = yield* Effect.forEach(file.pages, (page) =>
					Effect.gen(function* () {
						const { blob, pixels } = yield* drawn(http, fonts, page, file.scale, MIME.jpg)
						return {
							jpeg: yield* bytesOf(blob),
							pixels,
							width: page.width,
							height: page.height,
						}
					}),
				)
				return {
					blob: new Blob([picturesPdf(pages)], { type: MIME.pdf }),
					notes: NOTHING_LOST,
				}
			}
			default: {
				const [first] = file.pages
				if (first === undefined) {
					return yield* Effect.fail("undrawn" as const)
				}
				const { blob } = yield* drawn(http, fonts, first, file.scale, MIME[file.as])
				return { blob, notes: NOTHING_LOST }
			}
		}
	})

/** Saves the layers asked for, as `ExportLayers` says. */
export const saved = (
	http: HttpClient.HttpClient,
	{
		name,
		files,
		fonts,
	}: {
		readonly name: string
		readonly files: ReadonlyArray<ExportFile>
		readonly fonts: ReadonlyArray<FontSource>
	},
) =>
	Effect.gen(function* () {
		const made = yield* Effect.forEach(files, (file) =>
			Effect.map(written(http, fonts, file), (made) => ({ name: file.name, ...made })),
		)
		const [only, ...more] = made
		if (only === undefined) {
			return null
		}
		const notes = {
			pictures: made.flatMap((each) => each.notes.pictures),
			behind: made.flatMap((each) => each.notes.behind),
		}
		if (more.length === 0) {
			yield* HtmlFiles.download(new File([only.blob], only.name, { type: only.blob.type }))
			return notes
		}
		const held = yield* Effect.forEach(made, (each) =>
			Effect.map(bytesOf(each.blob), (bytes) => [each.name, bytes] as const),
		)
		// pictures are already as small as they get: kept as they are, so a zip is quick
		const zip = zipSync(Object.fromEntries(held), { level: 0 })
		yield* HtmlFiles.download(new File([zip], `${name}.zip`, { type: "application/zip" }))
		return notes
	}).pipe(Effect.orElseSucceed(() => null))

/** How many times its drawn size a copied picture is. */
const COPIED_SCALE = 2

/** Puts a layer's picture on the clipboard, as `CopyLayerPng` says. */
export const copied = (
	http: HttpClient.HttpClient,
	{ fonts, ...page }: Drawn & { readonly fonts: ReadonlyArray<FontSource> },
) =>
	Effect.gen(function* () {
		const { svg, width, height } = yield* alone(http, fonts, page, COPIED_SCALE)
		return yield* copyExport({ svg, w: width, h: height, scale: COPIED_SCALE }).pipe(
			Effect.match({
				onSuccess: () => "copied" as const,
				onFailure: copyFailed,
			}),
		)
	})

/** Puts a layer on the clipboard as an SVG's text, as `CopyLayerSvg` says. */
export const copiedSvg = (
	http: HttpClient.HttpClient,
	{ fonts, ...layer }: Drawn & { readonly fonts: ReadonlyArray<FontSource> },
) =>
	Effect.gen(function* () {
		const { svg, notes } = yield* drawnSvg(http, fonts, layer)
		const how = yield* Effect.tryPromise({
			try: () => navigator.clipboard.writeText(svg),
			catch: () => "refused" as const,
		}).pipe(
			Effect.match({ onSuccess: () => "copied" as const, onFailure: () => "refused" as const }),
		)
		return { how, notes }
	})

export const comparisonImages = (
	http: HttpClient.HttpClient,
	asked: { readonly before: string; readonly after: string; readonly id: string },
) => {
	const draw = (text: string) =>
		Effect.gen(function* () {
			const canvas = readVersion(text)
			const layer = canvas.layers.get(asked.id)
			if (
				!layer ||
				layer.hidden ||
				layer.deleted ||
				layer.parent !== null ||
				layer.kind !== "frame" ||
				canvas.pages.get(layer.page ?? "")?.deleted
			) {
				return null
			}
			const look = lookedAt(canvas, asked.id)
			const { ground, faces, complete } = yield* groundFor(http, look)
			const box = yield* Effect.tryPromise({
				try: () => measured(ground, asked.id),
				catch: () => "undrawn" as const,
			})
			if (!complete || box === undefined || box.width < 1 || box.height < 1) {
				return yield* Effect.fail("undrawn" as const)
			}
			return { box, svg: lookPicture(ground, box, faces) }
		})
	return Effect.gen(function* () {
		const a = yield* draw(asked.before)
		const b = yield* draw(asked.after)
		const scale = Math.min(
			1,
			400 / Math.max(a?.box.width ?? 1, b?.box.width ?? 1),
			460 / Math.max(a?.box.height ?? 1, b?.box.height ?? 1),
		)
		const image = (side: typeof a) =>
			side === null
				? Effect.succeed(null)
				: Effect.gen(function* () {
						const { blob } = yield* Effect.tryPromise({
							try: () => asPicture(side.svg, side.box, scale, MIME.png),
							catch: () => "undrawn" as const,
						})
						return asDataUrl(MIME.png, yield* bytesOf(blob))
					})
		return { before: yield* image(a), after: yield* image(b) }
	})
}
