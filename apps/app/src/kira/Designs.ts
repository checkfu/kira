import { Api } from "@kira/board/Api"
import { KINDS } from "@kira/board/Canvas"
import {
	CanvasChange,
	CanvasEdited,
	CanvasHome,
	CanvasOutcome,
	CanvasPasted,
	mergeTold,
} from "@kira/board/Designs"
import { Id } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Query, UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { ahead } from "../design/Ahead.ts"
import { DrawComparison, CopyLayerPng, ExportLayers } from "./DesignExport.ts"
import { ListComputerFonts } from "./ComputerFonts.ts"
import { BringFonts, GoogleFonts } from "./DesignFonts.ts"
import { BringPictures } from "./DesignPictures.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"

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

export class CompareCanvas extends UiRpc.CommandService<CompareCanvas>()("kira/CompareCanvas", {
	group: Api,
	client: KiraClient,
	tag: "DesignCompare",
	invalidates: () => [],
}) {}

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
export class SeeAgentEdits extends UiRpc.CommandService<SeeAgentEdits>()("kira/SeeAgentEdits", {
	group: Api,
	client: KiraClient,
	tag: "DesignAgentEditsSeen",
	invalidates: ({ id }) => [CanvasAgentEdits.entry({ id })],
}) {}

const whole = (id: string) => Canvas.entry({ id })
/** What an edit of a canvas makes stale: the canvas and its list of versions. */
const edited = (id: string) => [whole(id), CanvasVersions.entry({ id })]

/** What both ways of changing a canvas are: the changes, shown at once, and each one's outcome. */
const changing = {
	args: { id: Id, changes: Schema.Array(CanvasChange) },
	success: Schema.Array(CanvasOutcome),
	error: Failure,
	// shown at once, so the next change is worked out from this one
	optimistic: ({
		id,
		changes,
	}: {
		id: string
		changes: ReadonlyArray<typeof CanvasChange.Type>
	}) => [Canvas.patch({ id }, (canvas) => ahead(canvas, changes))],
	invalidates: ({ id }: { id: string }) => edited(id),
}

/** Sends the changes, each under an id made here, so one sent again is applied once. */
const sendsChanges = withClient(
	(client, _keyed, newId) =>
		({ id, changes }: { id: string; changes: ReadonlyArray<typeof CanvasChange.Type> }) =>
			Effect.flatMap(newId("op"), (op) =>
				UiRpc.wrap(
					Effect.map(
						client.DesignEdit({
							id,
							since: 0,
							ops: changes.map((change, index) => ({ ...change, id: `${op}:${index}` })),
						}),
						(answer) => answer.outcomes,
					),
				),
			),
)

/**
 * Changes a canvas. Answers each change's outcome; the canvas is read again after, and until then
 * shows the styles and parts set (Ahead.ts).
 */
export class EditCanvas extends AppCommand.Service<EditCanvas>()("kira/EditCanvas", changing) {
	static readonly layer = this.toLayer(sendsChanges)
}

/**
 * Changes a canvas by adding layers, or by changing ones whose add has not been answered: one at a
 * time, in order. Sent side by side, a change could reach the board before the add it is about,
 * and be refused. SEEN: the words typed for a new text were lost so.
 */
export class EditNewLayers extends AppCommand.Service<EditNewLayers>()("kira/EditNewLayers", {
	...changing,
	mode: "queue",
	group: ["id"],
}) {
	static readonly layer = this.toLayer(sendsChanges)
}

/**
 * Adds a layer to a canvas: a frame on a page, or any layer in a frame. The layer's id is made
 * here; the answer names it, so the screen can select what it added.
 */
export class AddLayer extends AppCommand.Service<AddLayer>()("kira/AddLayer", {
	args: {
		id: Id,
		kind: Schema.Literals(KINDS),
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
export class AddPage extends AppCommand.Service<AddPage>()("kira/AddPage", {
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
export class PasteCanvas extends AppCommand.Service<PasteCanvas>()("kira/PasteCanvas", {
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
export class RestoreCanvas extends AppCommand.Service<RestoreCanvas>()("kira/RestoreCanvas", {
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
export class RereadCanvas extends AppCommand.Service<RereadCanvas>()("kira/RereadCanvas", {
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
export const DesignsData = together(
	// read again by a refresh
	refreshed(Canvas),
	refreshed(CanvasVersions),
	refreshed(CanvasAgentEdits),
	// the rest: commands
	held(EditCanvas),
	held(EditNewLayers),
	held(RereadCanvas),
	held(AddLayer),
	held(AddPage),
	held(RestoreCanvas),
	together(held(SeeAgentEdits), held(CompareCanvas), held(DrawComparison)),
	held(PasteCanvas),
	held(BringPictures),
	held(BringFonts),
	held(GoogleFonts),
	held(ListComputerFonts),
	held(ExportLayers),
	held(CopyLayerPng),
)
