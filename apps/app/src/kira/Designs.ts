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
import { HttpClient, HttpClientResponse } from "effect/http"
import { HtmlFiles } from "effect/ui/html"
import { heldWithin, pageOf, pictureOf, storedIn } from "../design/Export.ts"
import { fontsIn } from "../design/Fonts.ts"
import { copyExport } from "../ui/uicontext/components/canvas/ExportFile.ts"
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

/** Bytes as a data address: what a picture can hold in itself. */
const asDataUrl = (type: string, bytes: Uint8Array) => {
	let text = ""
	for (const byte of bytes) {
		text += String.fromCharCode(byte)
	}
	return `data:${type};base64,${btoa(text)}`
}

/** The pixels of a PNG of a layer drawn `width` by `height`, at `scale` times that size. */
export const pngSize = (width: number, height: number, scale: number) => ({
	width: Math.round(width * scale),
	height: Math.round(height * scale),
})

/** An SVG drawn onto a canvas at `scale` times its size, as a PNG. */
const asPng = (picture: string, width: number, height: number, scale: number) =>
	new Promise<Blob>((resolve, reject) => {
		const image = new Image()
		image.addEventListener("load", () => {
			const canvas = document.createElement("canvas")
			const size = pngSize(width, height, scale)
			canvas.width = size.width
			canvas.height = size.height
			const pen = canvas.getContext("2d")
			if (pen === null) {
				reject(new Error("undrawn"))
				return
			}
			pen.drawImage(image, 0, 0, canvas.width, canvas.height)
			canvas.toBlob(
				(blob) => (blob === null ? reject(new Error("undrawn")) : resolve(blob)),
				"image/png",
			)
		})
		image.addEventListener("error", () => reject(new Error("undrawn")))
		image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(picture)}`
	})

/**
 * What a layer's HTML draws from this site, read as data so a picture or a page of it fetches
 * nothing: the stored files it shows, and those of the design's fonts it names. A stored file
 * that cannot be read is left out.
 */
export const carriedBy = (
	http: HttpClient.HttpClient,
	html: string,
	fonts: ReadonlyArray<{ readonly family: string; readonly file: string }>,
) => {
	const dataOf = (src: string) =>
		http.get(src).pipe(
			Effect.flatMap(HttpClientResponse.filterStatusOk),
			Effect.flatMap((got) =>
				Effect.map(got.arrayBuffer, (bytes): ReadonlyArray<string> => [
					asDataUrl(
						got.headers["content-type"] ?? "application/octet-stream",
						new Uint8Array(bytes),
					),
				]),
			),
			Effect.orElseSucceed((): ReadonlyArray<string> => []),
		)
	return Effect.gen(function* () {
		const read = yield* Effect.forEach(storedIn(html), (src) =>
			Effect.map(dataOf(src), (data) => data.map((each) => [src, each] as const)),
		)
		const held = yield* Effect.forEach(fontsIn(html, fonts), (font) =>
			Effect.map(dataOf(font.file), (data) =>
				data.map((each) => ({ family: font.family, data: each })),
			),
		)
		return { files: read.flat(), faces: held.flat() }
	})
}

/**
 * Saves a layer as a file: its HTML at its drawn size as an SVG or a PNG picture, or as a page
 * of HTML and CSS of its own. The stored pictures it draws and the fonts it names are read here
 * first, since neither a picture nor the page fetches anything. Answers whether it was saved.
 */
export class ExportLayer extends Command.Service<ExportLayer>()("kira/ExportLayer", {
	args: {
		name: Schema.String,
		html: Schema.String,
		width: Schema.Finite,
		height: Schema.Finite,
		as: Schema.Literals(["png", "svg", "html"]),
		/** how many times its drawn size a PNG is: twice when not said */
		scale: Schema.optional(Schema.Literals([1, 2])),
		/** the fonts the design carries: those the HTML names are read and put in the picture */
		fonts: Schema.Array(Schema.Struct({ family: Schema.String, file: Schema.String })),
	},
	success: Schema.Boolean,
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.map(HttpClient.HttpClient, (http) => {
			return ({ name, html, width, height, as, fonts, scale = 2 }) =>
				Effect.gen(function* () {
					const { files, faces } = yield* carriedBy(http, html, fonts)
					if (as === "html") {
						const page = pageOf(html, name, heldWithin(files), faces, location.origin)
						yield* HtmlFiles.download(new File([page], `${name}.html`, { type: "text/html" }))
						return true
					}
					const picture = pictureOf(html, { width, height }, new Map(files), faces)
					const file =
						as === "svg"
							? new File([picture], `${name}.svg`, { type: "image/svg+xml" })
							: new File(
									[
										yield* Effect.tryPromise({
											try: () => asPng(picture, width, height, scale),
											catch: () => "undrawn" as const,
										}),
									],
									`${name}.png`,
									{ type: "image/png" },
								)
					yield* HtmlFiles.download(file)
					return true
				}).pipe(Effect.orElseSucceed(() => false))
		}),
	)
}

/** How putting a layer's picture on the clipboard went: there, or why not. */
export const PictureCopied = Schema.Literals(["copied", "unsupported", "refused", "undrawn"])

/** What the clipboard's helper says went wrong, as how the copy went. */
export const copyFailed = (why: string): typeof PictureCopied.Type =>
	why === "no clipboard" ? "unsupported" : why === "blocked" ? "refused" : "undrawn"

/**
 * Puts a layer's picture on the clipboard as a PNG at twice its drawn size, to paste into a chat
 * or a doc. What it draws from this site is read into it first, as for a saved one.
 */
export class CopyLayerPng extends Command.Service<CopyLayerPng>()("kira/CopyLayerPng", {
	args: {
		html: Schema.String,
		width: Schema.Finite,
		height: Schema.Finite,
		fonts: Schema.Array(Schema.Struct({ family: Schema.String, file: Schema.String })),
	},
	success: PictureCopied,
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			HttpClient.HttpClient,
			(http) =>
				({ html, width, height, fonts }) =>
					Effect.gen(function* () {
						const { files, faces } = yield* carriedBy(http, html, fonts)
						const svg = pictureOf(html, { width, height }, new Map(files), faces)
						return yield* copyExport({ svg, w: width, h: height, scale: 2 }).pipe(
							Effect.match({
								onSuccess: () => "copied" as const,
								onFailure: copyFailed,
							}),
						)
					}),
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
	and(held(ExportLayer)),
	and(held(CopyLayerPng)),
)
