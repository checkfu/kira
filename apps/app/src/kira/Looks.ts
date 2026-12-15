import { LOOK_PATH } from "@kira/board/Looks"
import { Effect, Schema } from "effect"
import { HttpClient } from "effect/http"
import { AppCommand } from "../AppCommand.ts"
import { held } from "./Client.ts"

/**
 * Answers what an agent asked of this page about the design or the whiteboard it has open: a
 * layer's or the board's picture, where layers are drawn, or what is selected. The server waits for it; a page that cannot says so, so
 * that another is asked at once. The person is told nothing: a look changes nothing of theirs.
 */
export class DrawLook extends AppCommand.Service<DrawLook>()("kira/DrawLook", {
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
			return Effect.tryPromise({
				try: () => import("./LooksDrawn.ts"),
				catch: () => "undrawn" as const,
			}).pipe(
				Effect.flatMap(({ answered }) => answered(http, at, selected)),
				Effect.catchCause(() => Effect.ignore(http.del(at))),
				Effect.asVoid,
			)
		}),
	)
}

/** This file's services: answering what an agent asked of an open design. */
export const LooksData = held(DrawLook)
