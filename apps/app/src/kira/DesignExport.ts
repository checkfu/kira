import { PicturesHtml } from "@kira/board/CanvasHtml"
import { FontSource } from "@kira/board/FontFile"
import { Effect, Schema } from "effect"
import { HttpClient } from "effect/http"
import { AppCommand } from "../AppCommand.ts"
import { PictureCopied } from "./CopyFailed.ts"
import { Format, MIME } from "../design/ExportSettings.ts"

export { copyFailed, PictureCopied } from "./CopyFailed.ts"

// What leaves a design as a file or on the clipboard: its layers as pictures, documents and pages.

/** What makes them: app.ts fetches it with a design's page, so it is here when asked for. */
const made = Effect.tryPromise({
	try: () => import("./DesignExportMade.ts"),
	catch: () => "undrawn" as const,
})

/** One layer to draw, at its drawn size, with the HTML it is made of. */
const drawnFrom = <Html extends typeof Schema.String | typeof PicturesHtml>(html: Html) =>
	Schema.Struct({ html, layer: Schema.String, width: Schema.Finite, height: Schema.Finite })

/** A picture's HTML is that of the whole top frame its layer is in, which gives it its place and type. */
const Drawn = drawnFrom(PicturesHtml)
export type Drawn = typeof Drawn.Type

const saved = {
	/** what it is called, with its ending */
	name: Schema.String,
	/** how many times its drawn size a picture is */
	scale: Schema.Finite,
}

/**
 * One file to save, and the layers it holds: one, or a PDF's pages. A page's HTML is the layer's
 * own, and a drawing's SVG is its markup: neither is ever laid out in kira's own page.
 */
export const ExportFile = Schema.Union([
	Schema.Struct({
		...saved,
		as: Schema.Literal("html"),
		pages: Schema.Array(drawnFrom(Schema.String)),
	}),
	Schema.Struct({
		...saved,
		as: Schema.Literal("svg"),
		/** a drawing's own markup; null for any other layer, which is written from its page */
		markup: Schema.NullOr(Schema.String),
		pages: Schema.Array(Drawn),
	}),
	Schema.Struct({
		...saved,
		as: Format.pick(["png", "jpg", "webp", "avif", "pdf"]),
		pages: Schema.Array(Drawn),
	}),
])
export type ExportFile = typeof ExportFile.Type

/** What of the layers saved an SVG couldn't say, by name (design/ExportSvg.ts). */
export const SvgNotes = Schema.Struct({
	pictures: Schema.Array(Schema.String),
	behind: Schema.Array(Schema.String),
})
export type SvgNotes = typeof SvgNotes.Type

/**
 * Saves layers as files: pictures at their drawn size times a scale, a PDF of a page each, an SVG,
 * or a page of HTML and CSS of its own. The stored pictures they draw and the
 * fonts they name are read here first, since no file fetches anything. One file is saved as it
 * is, several in one zip called `name`. Answers what an
 * SVG among them couldn't say, or null when they were not saved: all are, or none.
 */
export class ExportLayers extends AppCommand.Service<ExportLayers>()("kira/ExportLayers", {
	args: {
		name: Schema.String,
		files: Schema.Array(ExportFile),
		/** the fonts the design carries: those the HTML names are read and put in the picture */
		fonts: Schema.Array(FontSource),
	},
	success: Schema.NullOr(SvgNotes),
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.map(HttpClient.HttpClient, (http) => {
			return (asked) =>
				Effect.flatMap(made, ({ saved }) => saved(http, asked)).pipe(
					Effect.orElseSucceed(() => null),
				)
		}),
	)
}

/**
 * Which of the kinds not every browser writes this one does. Asked by writing one pixel: a
 * browser that can't answers with a PNG.
 */
export const formatsMade = Effect.sync((): ReadonlyArray<Format> => {
	try {
		const canvas = document.createElement("canvas")
		canvas.width = 1
		canvas.height = 1
		return (["webp", "avif"] as const).filter((each) =>
			canvas.toDataURL(MIME[each]).startsWith(`data:${MIME[each]}`),
		)
	} catch {
		return []
	}
})

/**
 * Puts a layer's picture on the clipboard as a PNG at twice its drawn size, to paste into a chat
 * or a doc. What it draws from this site is read into it first, as for a saved one.
 */
export class CopyLayerPng extends AppCommand.Service<CopyLayerPng>()("kira/CopyLayerPng", {
	args: {
		...Drawn.fields,
		fonts: Schema.Array(FontSource),
	},
	success: PictureCopied,
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			HttpClient.HttpClient,
			(http) => (picture) =>
				Effect.flatMap(made, ({ copied }) => copied(http, picture)).pipe(
					Effect.orElseSucceed(() => "undrawn" as const),
				),
		),
	)
}

/** Puts a layer on the clipboard as the text of an SVG. */
export class CopyLayerSvg extends AppCommand.Service<CopyLayerSvg>()("kira/CopyLayerSvg", {
	args: {
		...Drawn.fields,
		fonts: Schema.Array(FontSource),
	},
	success: Schema.Struct({ how: PictureCopied, notes: SvgNotes }),
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			HttpClient.HttpClient,
			(http) => (layer) =>
				Effect.flatMap(made, ({ copiedSvg }) => copiedSvg(http, layer)).pipe(
					Effect.orElseSucceed(() => ({
						how: "undrawn" as const,
						notes: { pictures: [], behind: [] },
					})),
				),
		),
	)
}

export const PairImages = Schema.Struct({
	before: Schema.NullOr(Schema.String),
	after: Schema.NullOr(Schema.String),
})
export class DrawComparison extends AppCommand.Service<DrawComparison>()("kira/DrawComparison", {
	args: { before: Schema.String, after: Schema.String, id: Schema.String },
	success: Schema.NullOr(PairImages),
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			HttpClient.HttpClient,
			(http) => (asked) =>
				Effect.flatMap(made, ({ comparisonImages }) => comparisonImages(http, asked)).pipe(
					Effect.orElseSucceed(() => null),
				),
		),
	)
}
