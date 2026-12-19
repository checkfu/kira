import { Effect } from "effect"
import { svgDataUrl } from "./Export.ts"
import { isElement, isSvgGraphics } from "../Nodes.ts"
import type { BlurredPicture, GlyphPainter, PdfImage } from "./VectorPdf.ts"

// Saves an export (`sceneToSvg` in Export.ts) as a file in the browser: the SVG as it is, or painted
// onto a PNG, JPEG or WebP at a scale, or a one-page vector PDF; or copies it to the clipboard as a PNG. It also puts copied
// layers on the system clipboard. The canvas's export dialogs and copy run these as Commands.

const saveBlob = (blob: Blob, file: string) => {
	const url = URL.createObjectURL(blob)
	const a = document.createElement("a")
	a.href = url
	a.download = file
	document.body.append(a)
	a.click()
	a.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type ExportFormat = "png" | "jpeg" | "webp" | "svg" | "pdf"
/** The file extension a format saves with. */
export const extensionOf = (format: ExportFormat) => (format === "jpeg" ? "jpg" : format)

/**
 * Paints `svg` (`w` by `h`) onto an image `scale` times its size, in a raster format. A JPEG has no
 * transparency, so it goes onto `background` (white unless given). Fails with why.
 */
export const rasterize = (options: {
	readonly svg: string
	readonly w: number
	readonly h: number
	readonly scale: number
	readonly format: Exclude<ExportFormat, "svg" | "pdf">
	readonly background?: string | undefined
}): Effect.Effect<Blob, string> =>
	Effect.callback<Blob, string>((resume) => {
		const { svg, w, h, scale, format } = options
		const image = new Image()
		image.onload = () => {
			const canvas = document.createElement("canvas")
			canvas.width = Math.round(w * scale)
			canvas.height = Math.round(h * scale)
			const ctx = canvas.getContext("2d")
			if (ctx === null) {
				return resume(Effect.fail("no canvas"))
			}
			if (format === "jpeg") {
				ctx.fillStyle = options.background ?? "#FFFFFF"
				ctx.fillRect(0, 0, canvas.width, canvas.height)
			}
			ctx.scale(scale, scale)
			ctx.drawImage(image, 0, 0, w, h)
			canvas.toBlob(
				(blob) => (blob === null ? resume(Effect.fail("no image")) : resume(Effect.succeed(blob))),
				`image/${format}`,
				0.92,
			)
		}
		image.onerror = () => resume(Effect.fail("unreadable"))
		image.src = svgDataUrl(svg)
	})

const zlib = (bytes: Uint8Array): Effect.Effect<Uint8Array, string> =>
	Effect.tryPromise({
		try: () =>
			new Response(new Blob([bytes.slice()]).stream().pipeThrough(new CompressionStream("deflate")))
				.arrayBuffer()
				.then((b) => new Uint8Array(b)),
		catch: () => "unreadable",
	})

/** A picture's pixels for a PDF, at most 2048 on a side: RGB, and alpha when any pixel shows through. */
const readPicture = (src: string): Effect.Effect<PdfImage | null, string> =>
	Effect.callback<ImageData | null>((resume) => {
		const image = new Image()
		image.onload = () => {
			const fit = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight, 1))
			const canvas = document.createElement("canvas")
			canvas.width = Math.max(1, Math.round(image.naturalWidth * fit))
			canvas.height = Math.max(1, Math.round(image.naturalHeight * fit))
			const ctx = canvas.getContext("2d")
			if (ctx === null) {
				return resume(Effect.succeed(null))
			}
			ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
			try {
				resume(Effect.succeed(ctx.getImageData(0, 0, canvas.width, canvas.height)))
			} catch {
				resume(Effect.succeed(null))
			}
		}
		// a picture that can't be read is left out of the page, not the whole export
		image.onerror = () => resume(Effect.succeed(null))
		image.crossOrigin = "anonymous"
		image.src = src
	}).pipe(Effect.flatMap(pixelsOf))

/** A canvas's pixels for a PDF: RGB, and alpha when any pixel shows through, each compressed. */
const pixelsOf = (data: ImageData | null): Effect.Effect<PdfImage | null, string> => {
	if (data === null) {
		return Effect.succeed(null)
	}
	const px = data.width * data.height
	const rgb = new Uint8Array(px * 3),
		alpha = new Uint8Array(px)
	let clear = false
	for (let i = 0; i < px; i++) {
		rgb[i * 3] = data.data[i * 4] ?? 0
		rgb[i * 3 + 1] = data.data[i * 4 + 1] ?? 0
		rgb[i * 3 + 2] = data.data[i * 4 + 2] ?? 0
		const a = data.data[i * 4 + 3] ?? 0
		alpha[i] = a
		if (a < 255) {
			clear = true
		}
	}
	return Effect.all([zlib(rgb), clear ? zlib(alpha) : Effect.undefined]).pipe(
		Effect.map(([r, a]) => ({ width: data.width, height: data.height, rgb: r, alpha: a })),
	)
}

/** How sharp a blurred layer's picture is: two pixels to the point, at most 2048 on a side. A blur needs no more. */
const BLUR_SCALE = 2

const filterOf = (g: Element) =>
	/^url\(\s*#([^)\s]+)\s*\)$/u.exec(g.getAttribute("filter") ?? "")?.[1]

/**
 * Each blurred layer of `svg` (a group whose filter blurs, in document order) drawn alone by the browser over the
 * region its filter covers, in the group's own units; null for one it can't draw.
 */
const blurredPictures = (
	svg: string,
): Effect.Effect<ReadonlyArray<BlurredPicture | null>, string> =>
	Effect.suspend(() => {
		const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
		const root = doc.documentElement
		if (root.nodeName !== "svg") {
			return Effect.succeed([])
		}
		const groups = [...root.querySelectorAll("g[filter]")].filter(
			(g) =>
				([...root.querySelectorAll("filter")]
					.find((f) => f.id === filterOf(g))
					?.querySelector("feGaussianBlur") ?? null) !== null,
		)
		if (groups.length === 0) {
			return Effect.succeed([])
		}
		const defs = [...root.querySelectorAll("defs")]
		return Effect.forEach(
			groups,
			(g) => {
				// the layer alone, without its place on the page, beside the definitions it uses
				const alone = root.cloneNode(false)
				const layer = g.cloneNode(true)
				if (!isElement(alone) || !isElement(layer)) {
					return Effect.succeed(null)
				}
				for (const d of defs) {
					alone.append(d.cloneNode(true))
				}
				layer.removeAttribute("transform")
				alone.append(layer)
				// the box the browser measures, grown by half on each side as the export's filters' regions are
				const host = document.createElementNS("http://www.w3.org/2000/svg", "svg")
				host.setAttribute(
					"style",
					"position:fixed;left:-99999px;top:0;width:1px;height:1px;visibility:hidden",
				)
				const measured = layer.cloneNode(true)
				if (!isSvgGraphics(measured)) {
					return Effect.succeed(null)
				}
				host.append(measured)
				document.body.append(host)
				const bb = measured.getBBox()
				host.remove()
				if (!(bb.width > 0 && bb.height > 0)) {
					return Effect.succeed(null)
				}
				const box = {
					x: bb.x - bb.width / 2,
					y: bb.y - bb.height / 2,
					w: bb.width * 2,
					h: bb.height * 2,
				}
				const scale = Math.min(BLUR_SCALE, 2048 / Math.max(box.w, box.h))
				const pw = Math.max(1, Math.round(box.w * scale)),
					ph = Math.max(1, Math.round(box.h * scale))
				alone.setAttribute("viewBox", `${box.x} ${box.y} ${box.w} ${box.h}`)
				alone.setAttribute("width", String(pw))
				alone.setAttribute("height", String(ph))
				return Effect.callback<ImageData | null>((resume) => {
					const image = new Image()
					image.onload = () => {
						const canvas = document.createElement("canvas")
						canvas.width = pw
						canvas.height = ph
						const ctx = canvas.getContext("2d")
						if (ctx === null) {
							return resume(Effect.succeed(null))
						}
						ctx.drawImage(image, 0, 0, pw, ph)
						try {
							resume(Effect.succeed(ctx.getImageData(0, 0, pw, ph)))
						} catch {
							resume(Effect.succeed(null))
						}
					}
					image.onerror = () => resume(Effect.succeed(null))
					image.src = svgDataUrl(new XMLSerializer().serializeToString(alone))
				}).pipe(
					Effect.flatMap(pixelsOf),
					Effect.map((image) => (image === null ? null : { image, ...box })),
				)
			},
			{ concurrency: 2 },
		)
	})

/**
 * A one-page vector PDF of `svg`: shapes stay shapes and text stays text. Says how many characters the
 * PDF's standard faces couldn't set.
 */
/** How sharp a drawn run is: four pixels to the point, so it prints clean. */
const GLYPH_SCALE = 4

/** Draws text the PDF's fonts can't set (symbols, other scripts, emoji) on a canvas, for the PDF to place as a picture. */
const glyphPainter = (zlib: (data: Uint8Array) => Uint8Array): GlyphPainter | undefined => {
	const ctx =
		typeof document === "undefined"
			? null
			: document.createElement("canvas").getContext("2d", { willReadFrequently: true })
	if (ctx === null) {
		return undefined
	}
	return (run) => {
		const font = `${run.italic ? "italic " : ""}${run.weight} ${run.size * GLYPH_SCALE}px ${run.family === "" ? "sans-serif" : run.family}`
		ctx.font = font
		const m = ctx.measureText(run.text)
		const ascent = Math.ceil(m.fontBoundingBoxAscent || run.size * GLYPH_SCALE * 0.9)
		const descent = Math.ceil(m.fontBoundingBoxDescent || run.size * GLYPH_SCALE * 0.25)
		const w = Math.ceil(m.width),
			h = ascent + descent
		if (w <= 0 || h <= 0 || w > 8192 || h > 8192) {
			return null
		}
		ctx.canvas.width = w
		ctx.canvas.height = h
		ctx.font = font
		ctx.fillStyle = run.color
		ctx.textBaseline = "alphabetic"
		ctx.fillText(run.text, 0, ascent)
		const data = ctx.getImageData(0, 0, w, h).data
		const rgb = new Uint8Array(w * h * 3),
			alpha = new Uint8Array(w * h)
		for (let i = 0; i < w * h; i++) {
			// the canvas hands back unpremultiplied color; the alpha becomes the picture's mask
			rgb[i * 3] = data[i * 4] ?? 0
			rgb[i * 3 + 1] = data[i * 4 + 1] ?? 0
			rgb[i * 3 + 2] = data[i * 4 + 2] ?? 0
			alpha[i] = data[i * 4 + 3] ?? 0
		}
		return {
			image: { width: w, height: h, rgb: zlib(rgb), alpha: zlib(alpha) },
			width: m.width / GLYPH_SCALE,
			height: h / GLYPH_SCALE,
			top: ascent / GLYPH_SCALE,
		}
	}
}

export const pdfExport = (options: {
	readonly svg: string
}): Effect.Effect<{ readonly blob: Blob; readonly missing: number }, string> =>
	Effect.gen(function* () {
		const { svgImages, svgToPdf, zlibSync } = yield* Effect.tryPromise({
			try: () => import("./VectorPdf.ts"),
			catch: () => "unavailable",
		})
		const pictures = yield* Effect.forEach(
			svgImages(options.svg),
			(src) => readPicture(src).pipe(Effect.map((img) => [src, img] as const)),
			{ concurrency: 4 },
		)
		const blurred = yield* blurredPictures(options.svg)
		const out = svgToPdf(
			options.svg,
			new Map(pictures.flatMap(([src, img]) => (img === null ? [] : [[src, img] as const]))),
			glyphPainter(zlibSync),
			blurred,
		)
		if (out === null) {
			return yield* Effect.fail("unreadable")
		}
		return {
			blob: new Blob([out.bytes.slice()], { type: "application/pdf" }),
			missing: out.missing,
		}
	})

/**
 * Downloads `svg` (`w` by `h`) as `file`: the SVG as it is, a PNG, JPEG or WebP `scale` times its size (a JPEG on
 * `background`), or a vector PDF. Says how many characters a PDF couldn't set. Fails with why.
 */
export const downloadExport = (options: {
	readonly svg: string
	readonly w: number
	readonly h: number
	readonly scale: number
	readonly format: ExportFormat
	readonly file: string
	readonly background?: string | undefined
}): Effect.Effect<{ readonly missing: number }, string> => {
	const { svg, format, file } = options
	return format === "svg"
		? Effect.sync(() => {
				saveBlob(new Blob([svg], { type: "image/svg+xml" }), file)
				return { missing: 0 }
			})
		: format === "pdf"
			? pdfExport(options).pipe(
					Effect.map(({ blob, missing }) => {
						saveBlob(blob, file)
						return { missing }
					}),
				)
			: rasterize({ ...options, format }).pipe(
					Effect.map((blob) => {
						saveBlob(blob, file)
						return { missing: 0 }
					}),
				)
}

/** Downloads text as `file`: code, a page, tokens. */
export const downloadText = (
	text: string,
	file: string,
	type = "text/plain",
): Effect.Effect<void> =>
	Effect.sync(() => saveBlob(new Blob([text], { type: `${type};charset=utf-8` }), file))

/** Puts `svg` on the clipboard as a PNG `scale` times its size, to paste into a chat or a doc. Fails with why. */
export const copyExport = (options: {
	readonly svg: string
	readonly w: number
	readonly h: number
	readonly scale: number
}): Effect.Effect<void, string> =>
	Effect.gen(function* () {
		if (typeof ClipboardItem === "undefined" || navigator.clipboard?.write === undefined) {
			return yield* Effect.fail("no clipboard")
		}
		const blob = yield* rasterize({ ...options, format: "png" })
		yield* Effect.tryPromise({
			try: () => navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]),
			catch: () => "blocked",
		})
	})

/**
 * Puts copied layers on the system clipboard: HTML (a picture with the layers inside) and JSON text,
 * from `layersHtml` and `layersJson` in Clipboard.ts. Falls back to the text alone. Fails with why.
 */
export const copyLayers = (options: {
	readonly html: string
	readonly json: string
}): Effect.Effect<void, string> =>
	Effect.gen(function* () {
		if (navigator.clipboard === undefined) {
			return yield* Effect.fail("no clipboard")
		}
		const rich = typeof ClipboardItem !== "undefined" && navigator.clipboard.write !== undefined
		yield* Effect.tryPromise({
			try: () =>
				rich
					? navigator.clipboard.write([
							new ClipboardItem({
								"text/html": new Blob([options.html], { type: "text/html" }),
								"text/plain": new Blob([options.json], { type: "text/plain" }),
							}),
						])
					: navigator.clipboard.writeText(options.json),
			catch: () => "blocked",
		}).pipe(
			Effect.catch(() =>
				Effect.tryPromise({
					try: () => navigator.clipboard.writeText(options.json),
					catch: () => "blocked",
				}),
			),
		)
	})
