import { LOOK_BYTES, LOOK_PATH, LookAsked } from "@kira/board/Looks"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Command } from "effect/ui"
import { fontsIn } from "../design/Fonts.ts"
import { cutOf, groundOf, lookPicture, measured, scaleOf } from "../design/Look.ts"
import { rasterize } from "../ui/uicontext/components/canvas/ExportFile.ts"
import { held } from "./Client.ts"
import { carriedBy } from "./Designs.ts"

/** How many times a picture too large to send is drawn again at half its scale. */
const SMALLER = 3

/**
 * Draws a layer an agent asked to see, and sends the picture to the server, which waits for it. A
 * page that cannot says so, so that another is asked at once. The person is told nothing: a
 * look changes nothing of theirs.
 */
export class DrawLook extends Command.Service<DrawLook>()("kira/DrawLook", {
	args: { look: Schema.String },
	success: Schema.Void,
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.map(HttpClient.HttpClient, (http) => ({ look }) => {
			const at = `${LOOK_PATH}${look}`
			return Effect.gen(function* () {
				const asked = yield* http
					.get(at)
					.pipe(
						Effect.flatMap(HttpClientResponse.filterStatusOk),
						Effect.flatMap(HttpClientResponse.schemaBodyJson(LookAsked)),
					)
				const { files, faces } = yield* carriedBy(http, asked.html, asked.fonts)
				// the words are measured in the fonts they are drawn in
				yield* Effect.promise(() =>
					Promise.all(
						fontsIn(asked.html, asked.fonts).map(({ family }) =>
							document.fonts.load(`16px "${family}"`).catch(() => []),
						),
					),
				)
				const ground = groundOf(asked.html, new Map(files))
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
				const bytes = new Uint8Array(yield* Effect.promise(() => picture.arrayBuffer()))
				yield* HttpClientRequest.put(`${at}?scale=${scale}`).pipe(
					HttpClientRequest.bodyUint8Array(bytes, "image/png"),
					http.execute,
					Effect.flatMap(HttpClientResponse.filterStatusOk),
				)
			}).pipe(Effect.catchCause(() => Effect.ignore(http.del(at))))
		}),
	)
}

/** This file's services: drawing what an agent asked to see. */
export const LooksData = held(DrawLook)
