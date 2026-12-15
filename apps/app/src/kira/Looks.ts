import { LOOK_BYTES, LOOK_PATH, LookAsked } from "@kira/board/Looks"
import { shadersShot } from "../design/Shades.ts"
import type { LookTold } from "@kira/board/Looks"
import type { BoardLook, LayoutLook, PictureLook } from "@kira/board/Looks"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Command } from "effect/ui"
import { fontsIn } from "../design/Fonts.ts"
import { cutOf, groundOf, layoutOf, lookPicture, measured, scaleOf } from "../design/Look.ts"
import { rasterize } from "../ui/uicontext/components/canvas/ExportFile.ts"
import { held } from "./Client.ts"
import { carriedBy } from "./DesignExport.ts"

/** How many times a picture too large to send is drawn again at half its scale. */
const SMALLER = 3

/** Why a look fails: this page can't draw what was asked for. */
const undrawn = () => "undrawn" as const

/** The ground a look's layers are laid on, with what it draws read in, and its fonts ready. */
const groundFor = (
	http: HttpClient.HttpClient,
	asked: Pick<PictureLook | LayoutLook, "html" | "fonts">,
) =>
	Effect.gen(function* () {
		const { files, faces } = yield* carriedBy(http, asked.html, asked.fonts)
		// the words are measured in the fonts they are drawn in
		yield* Effect.forEach(
			fontsIn(asked.html, asked.fonts),
			({ family, weight = "400", style = "normal" }) =>
				// one that can't be loaded leaves the next in its stack
				Effect.ignore(
					Effect.tryPromise({
						try: () => document.fonts.load(`${style} ${weight.split(" ").at(0)} 16px "${family}"`),
						catch: undrawn,
					}),
				),
			{ concurrency: "unbounded", discard: true },
		)
		return { ground: groundOf(shadersShot(asked.html), new Map(files)), faces }
	})

/** A drawing as a PNG small enough to send, and how many times its drawn size that is. */
const sendable = (drawing: {
	readonly svg: string
	readonly w: number
	readonly h: number
	readonly scale: number
}) =>
	Effect.gen(function* () {
		const draw = (scale: number) => rasterize({ ...drawing, scale, format: "png" })
		let scale = drawing.scale
		let picture = yield* draw(scale)
		for (let tries = 0; tries < SMALLER && picture.size > LOOK_BYTES; tries += 1) {
			scale /= 2
			picture = yield* draw(scale)
		}
		return { scale, bytes: new Uint8Array(yield* Effect.promise(() => picture.arrayBuffer())) }
	})

/** The picture asked for, as a PNG small enough to send, and how many times its drawn size it is. */
const pictured = (http: HttpClient.HttpClient, asked: PictureLook) =>
	Effect.gen(function* () {
		const { ground, faces } = yield* groundFor(http, asked)
		const layer = yield* Effect.tryPromise({
			try: () => measured(ground, asked.layer),
			catch: undrawn,
		})
		const cut = layer === undefined ? undefined : cutOf(layer, asked.region)
		if (cut === undefined) {
			return yield* Effect.fail("undrawn" as const)
		}
		const svg = lookPicture(ground, cut, faces)
		return yield* sendable({
			svg,
			w: cut.width,
			h: cut.height,
			scale: scaleOf(cut, asked.scale),
		})
	})

/** The whiteboard asked for, as a PNG. What draws one is read in when first asked: few pages are. */
const boardPictured = (asked: BoardLook) =>
	Effect.gen(function* () {
		const { boardLook } = yield* Effect.tryPromise({
			try: () => import("../whiteboard/BoardLook.ts"),
			catch: undrawn,
		})
		const { carrying } = yield* Effect.tryPromise({
			try: () => import("../whiteboard/BoardFonts.ts"),
			catch: undrawn,
		})
		const drawing = boardLook(asked)
		if (drawing === null) {
			return yield* Effect.fail("undrawn" as const)
		}
		return yield* sendable({ ...drawing, svg: yield* carrying(drawing.svg) })
	})

/** Sends a request; an answer that isn't a success fails. */
const sendBy = (http: HttpClient.HttpClient, request: HttpClientRequest.HttpClientRequest) =>
	http.execute(request).pipe(Effect.flatMap(HttpClientResponse.filterStatusOk))

/**
 * Answers what an agent asked of this page about the design or the whiteboard it has open: a
 * layer's or the board's picture, where layers are drawn, or what is selected. The server waits for it; a page that cannot says so, so
 * that another is asked at once. The person is told nothing: a look changes nothing of theirs.
 */
export class DrawLook extends Command.Service<DrawLook>()("kira/DrawLook", {
	args: {
		look: Schema.String,
		/** the layers selected here now */
		selected: Schema.Array(Schema.String),
	},
	success: Schema.Void,
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.map(HttpClient.HttpClient, (http) => ({ look, selected }) => {
			const at = `${LOOK_PATH}${look}`
			const tell = (told: LookTold) =>
				sendBy(
					http,
					HttpClientRequest.put(at).pipe(
						HttpClientRequest.bodyText(JSON.stringify(told), "application/json"),
					),
				)
			return Effect.gen(function* () {
				const asked = yield* http
					.get(at)
					.pipe(
						Effect.flatMap(HttpClientResponse.filterStatusOk),
						Effect.flatMap(HttpClientResponse.schemaBodyJson(LookAsked)),
					)
				switch (asked._tag) {
					case "Selection":
						return yield* tell({ _tag: "Selection", layers: selected })
					case "Layout": {
						const { ground } = yield* groundFor(http, asked)
						const layers = yield* Effect.tryPromise({
							try: () => layoutOf(ground, asked.layers, asked.styles),
							catch: undrawn,
						})
						return yield* tell({ _tag: "Layout", layers })
					}
					case "Board":
					case "Picture": {
						const { bytes, scale } = yield* asked._tag === "Board"
							? boardPictured(asked)
							: pictured(http, asked)
						return yield* sendBy(
							http,
							HttpClientRequest.put(`${at}?scale=${scale}`).pipe(
								HttpClientRequest.bodyUint8Array(bytes, "image/png"),
							),
						)
					}
				}
			}).pipe(
				Effect.catchCause(() => Effect.ignore(http.del(at))),
				Effect.asVoid,
			)
		}),
	)
}

/** This file's services: answering what an agent asked of an open design. */
export const LooksData = held(DrawLook)
