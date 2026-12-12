import { Api } from "@kira/board/Api"
import { CanvasChange, CanvasHome, CanvasOutcome, CanvasPasted } from "@kira/board/Designs"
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

/** The versions of a canvas that can be shown again, newest first. */
export class CanvasVersions extends UiRpc.QueryService<CanvasVersions>()("kira/CanvasVersions", {
	group: Api,
	client: KiraClient,
	tag: "DesignVersions",
	staleTime: "30 seconds",
}) {}

const whole = (id: string) => Canvas.entry({ id, since: 0, ops: [] })
/** What an edit of a canvas makes stale: the canvas and its list of versions. */
const edited = (id: string) => [whole(id), CanvasVersions.entry({ id })]

/**
 * Changes a canvas: each change is sent under an id made here, so sent again it is applied
 * once. Answers each change's outcome; the canvas is read again after.
 */
export class EditCanvas extends Command.Service<EditCanvas>()("kira/EditCanvas", {
	args: { id: Id, changes: Schema.Array(CanvasChange) },
	success: Schema.Array(CanvasOutcome),
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ id, changes }) =>
					Effect.flatMap(newId("op"), (op) =>
						UiRpc.wrap(
							Effect.map(
								client.DesignEdit({
									id,
									since: 0,
									ops: changes.map((change, index) => ({ ...change, id: `${op}:${index}` })),
								}),
								(edited) => edited.outcomes,
							),
						),
					),
		),
	)
}

/**
 * Adds a layer to a canvas: a frame on a page, or any layer in a frame. The layer's id is made
 * here; the answer names it, so the screen can select what it added.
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
	success: Schema.Struct({ layer: Schema.String, outcome: CanvasOutcome }),
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ id, kind, home, place, name, content, styles }) =>
					Effect.flatMap(newId("layer"), (layer) =>
						UiRpc.wrap(
							Effect.map(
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
								(edited) => ({ layer, outcome: edited.outcomes[0] ?? "NotThere" }),
							),
						),
					),
		),
	)
}

/** Adds a page to a canvas. The page's id is made here; the answer names it, to show it. */
export class AddPage extends Command.Service<AddPage>()("kira/AddPage", {
	args: { id: Id, name: Schema.String, place: Schema.String },
	success: Schema.Struct({ page: Schema.String, outcome: CanvasOutcome }),
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ id, name, place }) =>
					Effect.flatMap(newId("page"), (page) =>
						UiRpc.wrap(
							Effect.map(
								client.DesignEdit({
									id,
									since: 0,
									ops: [{ _tag: "AddPage", id: `add:${page}`, page, name, place }],
								}),
								(edited) => ({ page, outcome: edited.outcomes[0] ?? "NotThere" }),
							),
						),
					),
		),
	)
}

/** Draws HTML with inline styles at the end of a page or a frame: a paste, or a copy of a layer. */
export class PasteCanvas extends Command.Service<PasteCanvas>()("kira/PasteCanvas", {
	args: { id: Id, home: CanvasHome, html: Schema.String },
	success: CanvasPasted,
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, home, html }) =>
					UiRpc.wrap(keyed((key) => client.DesignPaste({ id, home, html, key }))),
		),
	)
}

/** Shows an earlier version of a canvas again: one change, undone like any other. */
export class RestoreCanvas extends Command.Service<RestoreCanvas>()("kira/RestoreCanvas", {
	args: { id: Id, mark: Schema.Int },
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, mark }) =>
					UiRpc.wrap(keyed((key) => client.DesignRestore({ id, mark, key }))),
		),
	)
}

/** This file's services, design files. */
export const DesignsData = pipe(
	// read again by a refresh
	refreshed(Canvas),
	and(refreshed(CanvasVersions)),
	// the rest: commands
	and(held(EditCanvas)),
	and(held(AddLayer)),
	and(held(AddPage)),
	and(held(RestoreCanvas)),
	and(held(PasteCanvas)),
)
