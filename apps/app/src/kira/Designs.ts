import { Api } from "@kira/board/Api"
import { CanvasEdited, CanvasHome, CanvasOp } from "@kira/board/Designs"
import { Id } from "@kira/board/Values"
import { pipe, Effect, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { KiraClient, withClient, Failure, and, held, refreshed } from "./Client.ts"

// A design file's canvas. The file itself is a doc of kind "design": it is listed, made,
// renamed and put away with the doc services (Docs.ts).

/** A design file's whole canvas: its pages and the layers shown. */
export class Canvas extends UiRpc.QueryService<Canvas>()("kira/Canvas", {
	group: Api,
	client: KiraClient,
	tag: "DesignEdit",
	staleTime: "30 seconds",
}) {}

/** Changes a canvas by ops; answers each op's outcome. The canvas is read again after. */
export class EditCanvas extends Command.Service<EditCanvas>()("kira/EditCanvas", {
	args: { id: Id, since: Schema.Int, ops: Schema.Array(CanvasOp) },
	success: CanvasEdited,
	error: Failure,
	invalidates: ({ id }) => [Canvas.entry({ id, since: 0, ops: [] })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, since, ops }) =>
					UiRpc.wrap(client.DesignEdit({ id, since, ops })),
		),
	)
}

/**
 * Adds a layer to a canvas: a frame on a page, or any layer in a frame. The layer's id and its
 * op's are made here, so sent again it is added once.
 */
export class AddLayer extends Command.Service<AddLayer>()("kira/AddLayer", {
	args: {
		id: Id,
		kind: Schema.Literals(["frame", "text", "image", "vector"]),
		home: CanvasHome,
		place: Schema.String,
		name: Schema.String,
		content: Schema.optional(Schema.String),
		styles: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	},
	success: CanvasEdited,
	error: Failure,
	invalidates: ({ id }) => [Canvas.entry({ id, since: 0, ops: [] })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ id, kind, home, place, name, content, styles }) =>
					Effect.flatMap(newId("layer"), (layer) =>
						UiRpc.wrap(
							client.DesignEdit({
								id,
								since: 0,
								ops: [
									{
										_tag: "AddLayer",
										id: `add:${layer}`,
										layer,
										kind,
										home,
										place,
										name,
										...(content === undefined ? {} : { content }),
										...(styles === undefined ? {} : { styles }),
									},
								],
							}),
						),
					),
		),
	)
}

/** This file's services, design files. */
export const DesignsData = pipe(
	// read again by a refresh
	refreshed(Canvas),
	// the rest: commands
	and(held(EditCanvas)),
	and(held(AddLayer)),
)
