import { LOOK_BYTES, LOOK_PATH, LookAsked, LookTold } from "@kira/board/Looks"
import type { LayoutLook, PictureLook } from "@kira/board/Looks"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Command } from "effect/ui"
import { fontsIn } from "../design/Fonts.ts"
import { cutOf, groundOf, layoutOf, lookPicture, measured, scaleOf } from "../design/Look.ts"
import { rasterize } from "../ui/uicontext/components/canvas/ExportFile.ts"
import { held } from "./Client.ts"
import { carriedBy } from "./Designs.ts"

/** How many times a picture too large to send is drawn again at half its scale. */
const SMALLER = 3

/** The ground a look's layers are laid on, with what it draws read in, and its fonts ready. */
const groundFor = (
	http: HttpClient.HttpClient,
	asked: Pick<PictureLook | LayoutLook, "html" | "fonts">,
) =>
	Effect.gen(function* () {
		const { files, faces } = yield* carriedBy(http, asked.html, asked.fonts)
		// the words are measured in the fonts they are drawn in
		yield* Effect.promise(() =>
			Promise.all(
				fontsIn(asked.html, asked.fonts).map(({ family }) =>
					document.fonts.load(`16px "${family}"`).catch(() => []),
				),
			),
		)
		return { ground: groundOf(asked.html, new Map(files)), faces }
	})

/** The picture asked for, as a PNG small enough to send, and how many times its drawn size it is. */
const pictured = (http: HttpClient.HttpClient, asked: PictureLook) =>
	Effect.gen(function* () {
		const { ground, faces } = yield* groundFor(http, asked)
		const layer = yield* Effect.tryPromise(() => measured(ground, asked.layer))
		const cut = layer === undefined ? undefined : cutOf(layer, asked.region)
		if (cut === undefined) {
			return yield* Effect.fail("undrawn" as const)
		}
		const svg = lookPicture(ground, cut, faces)
		const draw = (scale: number) =>
			rasterize({ svg, w: cut.width, h: cut.height, scale, format: "png" })
		let scale = scaleOf(cut, asked.scale)
		let picture = yield* draw(scale)
		for (let tries = 0; tries < SMALLER && picture.size > LOOK_BYTES; tries += 1) {
			scale /= 2
			picture = yield* draw(scale)
		}
		return { scale, bytes: new Uint8Array(yield* Effect.promise(() => picture.arrayBuffer())) }
	})

/**
 * Answers what an agent asked of this page about the design it has open: a layer's picture, where
 * layers are drawn, or what is selected. The server waits for it; a page that cannot says so, so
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
			const send = (request: HttpClientRequest.HttpClientRequest) =>
				http.execute(request).pipe(Effect.flatMap(HttpClientResponse.filterStatusOk))
			const tell = (told: LookTold) =>
				send(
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
						const layers = yield* Effect.tryPromise(() =>
							layoutOf(ground, asked.layers, asked.styles),
						)
						return yield* tell({ _tag: "Layout", layers })
					}
					case "Picture": {
						const { bytes, scale } = yield* pictured(http, asked)
						return yield* send(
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
