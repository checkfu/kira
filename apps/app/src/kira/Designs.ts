import { Api } from "@kira/board/Api"
import { PastedFrom } from "@kira/board/CopiedWords"
import {
	CanvasChange,
	CanvasEdited,
	CanvasHome,
	CanvasOutcome,
	CanvasPasted,
	mergeTold,
	CanvasOp,
} from "@kira/board/Designs"
import { Id } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Query, UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { ahead } from "../design/Ahead.ts"
import { DrawComparison, CopyLayerPng, CopyLayerSvg, ExportLayers } from "./DesignExport.ts"
import { ListComputerFonts } from "./ComputerFonts.ts"
import { BringFonts, GoogleFonts } from "./DesignFonts.ts"
import { OpenDesignFile, ReadDesignFile } from "./DesignOpen.ts"
import { BringPictures } from "./DesignPictures.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"
import { InOrder } from "./InOrder.ts"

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
	error: UiRpc.schemas({ group: Api, tag: "DesignGet" }).error,
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient((client) => {
			const held = new Map<string, CanvasEdited>()
			const read = (id: string, since: number) => UiRpc.wrap(client.DesignGet({ id, since }))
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

/**
 * Changes a canvas. Answers each change's outcome; the canvas is read again after, and until then
 * shows the styles and parts set (Ahead.ts). Each change is under an id made here, so one sent
 * again is applied once.
 */
export class EditCanvas extends AppCommand.Service<EditCanvas>()("kira/EditCanvas", {
	args: { id: Id, changes: Schema.Array(CanvasChange) },
	success: Schema.Struct({
		outcomes: Schema.Array(CanvasOutcome),
		/** the layers that stand after it: what was changed on any other is kept out of sight */
		there: Schema.Array(Schema.String),
	}),
	error: Failure,
	// shown at once, so the next change is worked out from this one
	optimistic: ({ id, changes }) => [Canvas.patch({ id }, (canvas) => ahead(canvas, changes))],
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, _keyed, newId) =>
					({ id, changes }) =>
						Effect.flatMap(newId("op"), (op) =>
							landing(
								[id],
								Effect.map(
									client.DesignEdit({
										id,
										since: 0,
										ops: changes.map((change, index) => ({ ...change, id: `${op}:${index}` })),
									}),
									({ outcomes, layers }) => ({
										outcomes,
										there: layers.map((layer) => layer.id),
									}),
								),
							),
						),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/** Adds a page to a canvas. The page's id is made here; the answer names it, to show it. */
export class AddPage extends AppCommand.Service<AddPage>()("kira/AddPage", {
	args: { id: Id, name: Schema.String, place: Schema.String },
	success: Schema.Struct({ page: Schema.String, outcome: CanvasOutcome }),
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, _keyed, newId) =>
					({ id, name, place }) =>
						Effect.flatMap(newId("page"), (page) =>
							landing(
								[id],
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
		),
	).pipe(Layer.provide(InOrder.layer))
}

/** Draws HTML with inline styles at the end of a page or a frame: a paste, or a copy of a layer. */
export class PasteCanvas extends AppCommand.Service<PasteCanvas>()("kira/PasteCanvas", {
	args: { id: Id, home: CanvasHome, html: Schema.String },
	success: Schema.Struct({
		...CanvasPasted.fields,
		/** the layers that stand after it; null when that is not known: not asked, or not answered */
		there: Schema.NullOr(Schema.Array(Schema.String)),
	}),
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, keyed) =>
					({ id, home, html }) =>
						keyed((key) =>
							landing(
								[id],
								Effect.flatMap(client.DesignPaste({ id, home, html, key }), (pasted) =>
									"parent" in home
										? Effect.match(client.DesignGet({ id, since: 0 }), {
												onSuccess: ({ layers }) => ({
													...pasted,
													there: layers.map((layer) => layer.id),
												}),
												// it is on the board already: failing here would have it pasted twice
												onFailure: () => ({ ...pasted, there: null }),
											})
										: Effect.succeed({ ...pasted, there: null }),
								),
							),
						),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/**
 * Draws what is too much for one call, a call after another; answers how many changes were refused,
 * and the layers that stand after the last.
 */
export class DrawInParts extends AppCommand.Service<DrawInParts>()("kira/DrawInParts", {
	args: {
		id: Id,
		calls: Schema.Array(Schema.Array(CanvasOp)),
		/** where what is drawn was copied from, when it was */
		pasted: Schema.optional(PastedFrom),
	},
	success: Schema.Struct({
		refused: Schema.Finite,
		there: Schema.NullOr(Schema.Array(Schema.String)),
	}),
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client) =>
					({ id, calls, pasted }) =>
						landing(
							[id],
							Effect.map(
								Effect.forEach(calls, (ops, at) =>
									client.DesignEdit({
										id,
										since: at === calls.length - 1 ? 0 : Number.MAX_SAFE_INTEGER,
										ops,
										...(pasted === undefined ? {} : { pasted }),
									}),
								),
								(answers) => ({
									refused: answers
										.flatMap(({ outcomes }) => outcomes)
										.filter((outcome) => outcome !== "applied" && outcome !== "nothing").length,
									there: answers.at(-1)?.layers.map((layer) => layer.id) ?? null,
								}),
							),
						),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/** Shows an earlier version of a canvas again: one change, undone like any other. */
export class RestoreCanvas extends AppCommand.Service<RestoreCanvas>()("kira/RestoreCanvas", {
	args: { id: Id, mark: Schema.Int },
	error: Failure,
	invalidates: ({ id }) => edited(id),
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, keyed) =>
					({ id, mark }) =>
						keyed((key) => landing([id], client.DesignRestore({ id, mark, key }))),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/** Gives a version of a canvas a label, the one shown when no mark says which: it is then kept. */
export class NameVersion extends AppCommand.Service<NameVersion>()("kira/NameVersion", {
	args: { id: Id, label: Schema.String, mark: Schema.optional(Schema.Int) },
	error: Failure,
	invalidates: ({ id }) => [CanvasVersions.entry({ id })],
}) {
	// after the edits on their way: the version shown is the one the person sees
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client) =>
					({ id, label, mark }) =>
						landing([id], Effect.asVoid(client.DesignNameVersion({ id, label, mark }))),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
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
	refreshed(Canvas, "DesignGet"),
	refreshed(CanvasVersions, "DesignVersions"),
	refreshed(CanvasAgentEdits, "DesignAgentEdits"),
	// the rest: commands
	held(EditCanvas),
	held(RereadCanvas),
	held(AddPage),
	held(RestoreCanvas),
	held(NameVersion),
	together(held(SeeAgentEdits), held(CompareCanvas), held(DrawComparison)),
	held(PasteCanvas),
	together(held(BringPictures), held(DrawInParts)),
	held(BringFonts),
	held(GoogleFonts),
	held(ListComputerFonts),
	together(held(ReadDesignFile), held(OpenDesignFile)),
	held(ExportLayers),
	held(CopyLayerPng),
	held(CopyLayerSvg),
)
