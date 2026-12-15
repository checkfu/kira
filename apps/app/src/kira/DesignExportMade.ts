import type { FontSource } from "@kira/board/FontFile"
import { Effect } from "effect"
import { HttpClientResponse } from "effect/http"
import type { HttpClient } from "effect/http"
import { HtmlFiles } from "effect/ui/html"
import { zipSync } from "fflate"
import { appFacesIn, heldWithin, pageOf, pictureOf, storedIn } from "../design/Export.ts"
import { picturesPdf } from "../design/ExportPdf.ts"
import { MIME, pixelsOf } from "../design/ExportSettings.ts"
import type { Pixels } from "../design/ExportSettings.ts"
import { fontsIn } from "../design/Fonts.ts"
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
const asPicture = (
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
export const carriedBy = (
	http: HttpClient.HttpClient,
	html: string,
	fonts: ReadonlyArray<FontSource>,
) => {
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
		return { files: read.flat(), faces: [...own.flat(), ...held.flat()] }
	})
}

const bytesOf = (blob: Blob) =>
	Effect.tryPromise({
		try: async () => new Uint8Array(await blob.arrayBuffer()),
		catch: () => "undrawn" as const,
	})

/** A page drawn as a picture, with the pictures and fonts it names read first. */
const drawn = (
	http: HttpClient.HttpClient,
	fonts: Parameters<typeof carriedBy>[2],
	page: Drawn,
	scale: number,
	type: string,
) =>
	Effect.gen(function* () {
		const carried = yield* carriedBy(http, page.html, fonts)
		const picture = pictureOf(page.html, page, new Map(carried.files), carried.faces)
		return yield* Effect.tryPromise({
			try: () => asPicture(picture, page, scale, type),
			catch: () => "undrawn" as const,
		})
	})

/** One file asked for, as it is saved. */
const written = (
	http: HttpClient.HttpClient,
	fonts: Parameters<typeof carriedBy>[2],
	file: ExportFile,
) =>
	Effect.gen(function* () {
		const [first] = file.pages
		if (first === undefined) {
			return yield* Effect.fail("undrawn" as const)
		}
		switch (file.as) {
			case "svg":
				return new Blob([first.html], { type: MIME.svg })
			case "html": {
				const carried = yield* carriedBy(http, first.html, fonts)
				const title = file.name.replace(/\.html$/u, "")
				return new Blob(
					[pageOf(first.html, title, heldWithin(carried.files), carried.faces, location.origin)],
					{ type: MIME.html },
				)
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
				return new Blob([picturesPdf(pages)], { type: MIME.pdf })
			}
			default:
				return (yield* drawn(http, fonts, first, file.scale, MIME[file.as])).blob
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
			Effect.map(written(http, fonts, file), (blob) => ({ name: file.name, blob })),
		)
		const [only, ...more] = made
		if (only === undefined) {
			return false
		}
		if (more.length === 0) {
			yield* HtmlFiles.download(new File([only.blob], only.name, { type: only.blob.type }))
			return true
		}
		const held = yield* Effect.forEach(made, (each) =>
			Effect.map(bytesOf(each.blob), (bytes) => [each.name, bytes] as const),
		)
		// pictures are already as small as they get: kept as they are, so a zip is quick
		const zip = zipSync(Object.fromEntries(held), { level: 0 })
		yield* HtmlFiles.download(new File([zip], `${name}.zip`, { type: "application/zip" }))
		return true
	}).pipe(Effect.orElseSucceed(() => false))

/** Puts a layer's picture on the clipboard, as `CopyLayerPng` says. */
export const copied = (
	http: HttpClient.HttpClient,
	{ html, width, height, fonts }: Drawn & { readonly fonts: ReadonlyArray<FontSource> },
) =>
	Effect.gen(function* () {
		const { files, faces } = yield* carriedBy(http, html, fonts)
		const svg = pictureOf(html, { width, height }, new Map(files), faces)
		return yield* copyExport({ svg, w: width, h: height, scale: 2 }).pipe(
			Effect.match({
				onSuccess: () => "copied" as const,
				onFailure: copyFailed,
			}),
		)
	})
