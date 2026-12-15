import { Api } from "@kira/board/Api"
import {
	CanvasChange,
	CanvasEdited,
	CanvasHome,
	CanvasOutcome,
	CanvasPasted,
	mergeTold,
} from "@kira/board/Designs"
import { Id } from "@kira/board/Values"
import { pipe, Effect, Schema } from "effect"
import { Command, Query, UiRpc } from "effect/ui"
import { CopyLayerPng, ExportLayers } from "./DesignExport.ts"
import { BringPictures } from "./DesignPictures.ts"
import { KiraClient, withClient, Failure, and, held, refreshed } from "./Client.ts"

// A design file's canvas. The file itself is a doc of kind "design": it is listed, made,
// renamed and put away with the doc services (Docs.ts).

/** How many files' canvases are held between reads: the newest read. */
const HELD_CANVASES = 20

/**
 * A design file's whole canvas: its pages, the layers shown and its tokens. The canvas last
 * read of each file is held, and read again only from the count it was held at, so a screen
 * that refreshes on every change in the workspace is sent only what changed in this file. A
 * board whose count went back (a backup restored) is read whole again.
 */
export class Canvas extends Query.Service<Canvas>()("kira/Canvas", {
	args: { id: Id },
	success: CanvasEdited,
	error: UiRpc.schemas({ group: Api, tag: "DesignEdit" }).error,
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient((client) => {
			const held = new Map<string, CanvasEdited>()
			const read = (id: string, since: number) =>
				UiRpc.wrap(client.DesignEdit({ id, since, ops: [] }))
			return ({ id }: { readonly id: string }) => {
				const before = held.get(id)
				return (
					before === undefined
						? read(id, 0)
						: Effect.flatMap(read(id, before.seq), (told) =>
								told.seq < before.seq ? read(id, 0) : Effect.succeed(mergeTold(before, told)),
							)
				).pipe(
					Effect.tap((canvas) =>
						Effect.sync(() => {
							held.delete(id)
							held.set(id, canvas)
							for (const old of held.keys()) {
								if (held.size <= HELD_CANVASES) {
									break
								}
								held.delete(old)
							}
						}),
					),
				)
			}
		}),
	)
}

/** The versions of a canvas that can be shown again, newest first. */
export class CanvasVersions extends UiRpc.QueryService<CanvasVersions>()("kira/CanvasVersions", {
	group: Api,
	client: KiraClient,
	tag: "DesignVersions",
	staleTime: "30 seconds",
}) {}

/** The edits bots made to a canvas that this person hasn't marked seen, newest first. */
export class CanvasAgentEdits extends UiRpc.QueryService<CanvasAgentEdits>()(
	"kira/CanvasAgentEdits",
	{
		group: Api,
		client: KiraClient,
		tag: "DesignAgentEdits",
		staleTime: "30 seconds",
	},
) {}

/** Marks a canvas's bot edits seen up to the newest one shown: they leave this person's list. */
export class SeeAgentEdits extends Command.Service<SeeAgentEdits>()("kira/SeeAgentEdits", {
	args: { id: Id, at: Schema.Int },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ id }) => [CanvasAgentEdits.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, at }) =>
					UiRpc.wrap(client.DesignAgentEditsSeen({ id, at })),
		),
	)
}

const whole = (id: string) => Canvas.entry({ id })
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

/**
 * Puts layers in a new frame, as one edit: the frame is added where it is to stand and each
 * layer moves into it, so one undo takes the group apart again. The answer names the frame.
 */
export class GroupLayers extends Command.Service<GroupLayers>()("kira/GroupLayers", {
	args: {
		id: Id,
		home: CanvasHome,
		place: Schema.String,
		styles: Schema.Record(Schema.String, Schema.String),
		members: Schema.Array(Schema.Struct({ layer: Schema.String, place: Schema.String })),
	},
	success: Schema.Struct({ layer: Schema.String, outcome: CanvasOutcome }),
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ id, home, place, styles, members }) =>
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
											kind: "frame",
											home,
											place,
											name: "Group",
											styles,
										},
										...members.map((member, index) => ({
											_tag: "MoveLayer" as const,
											id: `group:${layer}:${index}`,
											layer: member.layer,
											home: { parent: layer },
											place: member.place,
										})),
									],
								}),
								(edited) => ({
									layer,
									outcome:
										edited.outcomes.find((outcome) => outcome !== "applied") ??
										edited.outcomes[0] ??
										"NotThere",
								}),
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

/**
 * Reads a design's canvas again, now: for a page nudged because someone else changed it, so
 * their layers show without waiting for the pulse's paced reading of everything.
 */
export class RereadCanvas extends Command.Service<RereadCanvas>()("kira/RereadCanvas", {
	args: { id: Id },
	success: Schema.Void,
}) {
	// its versions with it: what someone else did may be a version brought back
	static readonly layer = this.toLayer(
		Effect.succeed((args) =>
			Effect.all([Canvas.invalidate(args), CanvasVersions.invalidate(args)], { discard: true }),
		),
	)
}

/** This file's services, design files. */
export const DesignsData = pipe(
	// read again by a refresh
	refreshed(Canvas),
	and(refreshed(CanvasVersions)),
	and(refreshed(CanvasAgentEdits)),
	// the rest: commands
	and(held(EditCanvas)),
	and(held(RereadCanvas)),
	and(held(AddLayer)),
	and(held(GroupLayers)),
	and(held(AddPage)),
	and(held(RestoreCanvas)),
	and(held(SeeAgentEdits)),
	and(held(PasteCanvas)),
	and(held(BringPictures)),
	and(held(ExportLayers)),
	and(held(CopyLayerPng)),
)
