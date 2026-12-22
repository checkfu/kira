import { Effect, Queue, Schema, Stream } from "effect"
import { Command } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { AttachFiles, failureText } from "../Kira.ts"
import { HeldFile } from "../kira/Messages.ts"
import { SHEET } from "../ui/uicontext/components/canvas/Color.ts"
import { sceneToSvg } from "../ui/uicontext/components/canvas/Export.ts"
import { copyExport, downloadExport } from "../ui/uicontext/components/canvas/ExportFile.ts"
import type { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { BoardMessage } from "./BoardMessages.ts"
import { carrying } from "./BoardFonts.ts"

// The work a whiteboard's editor sends out for pictures: one put on the board is kept with the
// whiteboard and measured, and the board itself is saved or copied as a picture.

/** A file's name from a whiteboard's title: its letters and digits, dashes between. */
export const fileName = (title: string) =>
	title
		.trim()
		.toLowerCase()
		.replaceAll(/[^\p{L}\p{N}]+/gu, "-")
		.replaceAll(/^-|-$/gu, "") || "whiteboard"

const isData = (shape: Shape) => shape.kind === "image" && shape.src?.startsWith("data:") === true

/** The pictures among shapes that came as data, each once, as files to keep. */
export const dataIn = (shapes: ReadonlyArray<Shape>) => [
	...new Map(
		shapes.flatMap((shape) =>
			isData(shape) && shape.src !== undefined
				? [
						[
							shape.src,
							{
								name: shape.name,
								type: /^data:([^;,]+)/u.exec(shape.src)?.[1] ?? "image/png",
								uri: shape.src,
							},
						] as const,
					]
				: [],
		),
	).values(),
]

/** The shapes with each such picture waiting to be kept: shown here, and not yet the board's. */
export const waiting = (shapes: ReadonlyArray<Shape>): ReadonlyArray<Shape> =>
	shapes.map((shape) => (isData(shape) ? { ...shape, uploading: true } : shape))

/** Keeps a picture with the whiteboard and answers where it is kept. */
export const storePicture = (id: string, file: HeldFile, upload: number | null = null) =>
	AttachFiles.make({ homeType: "doc", home: id, files: [file] }).pipe(
		Command.match({
			onSuccess: (stored) =>
				BoardMessage.Stored({
					upload,
					preview: file.uri,
					file: stored[0]?.id ?? null,
					reason: null,
				}),
			onFailure: (failure) =>
				BoardMessage.Stored({
					upload,
					preview: file.uri,
					file: null,
					reason: failureText(failure),
				}),
		}),
	)

const measure = (uri: string) =>
	Effect.callback<{ readonly w: number; readonly h: number } | null>((resume) => {
		const image = new Image()
		const clear = () => {
			image.removeEventListener("load", loaded)
			image.removeEventListener("error", failed)
		}
		const loaded = () => {
			clear()
			resume(Effect.succeed({ w: image.naturalWidth || 320, h: image.naturalHeight || 240 }))
		}
		const failed = () => {
			clear()
			resume(Effect.succeed(null))
		}
		try {
			image.addEventListener("load", loaded)
			image.addEventListener("error", failed)
			image.src = uri
		} catch {
			failed()
		}
		return Effect.sync(clear)
	})

/** The stream owns the preview until Stored interrupts this upload or the board closes.
 * A dropped picture is already measured and placed by the canvas. */
export const MeasurePicture = AppCommand.make(
	"whiteboard/MeasurePicture",
	{
		args: {
			upload: Schema.Int,
			file: Schema.Union([Schema.instanceOf(globalThis.File), HeldFile]),
		},
		stream: true,
		group: ["upload"],
	},
	({ file, upload }) =>
		Stream.callback<typeof BoardMessage.Type>((queue) =>
			Effect.gen(function* () {
				const uri = yield* Effect.acquireRelease(
					Effect.sync(() => ("uri" in file ? file.uri : URL.createObjectURL(file))),
					(uri) =>
						Effect.sync(() => {
							if (uri.startsWith("blob:")) {
								URL.revokeObjectURL(uri)
							}
						}),
				)
				const size = "uri" in file ? "placed" : yield* measure(uri)
				yield* Queue.offer(
					queue,
					BoardMessage.ReadPicture({ upload, name: file.name, type: file.type, uri, size }),
				)
				if (size === null) {
					yield* Queue.end(queue)
				}
			}),
		),
)

/** The longest side of a picture, in pixels: past it a browser draws none at all. */
const SIDE = 16_000

/** How a picture of the board is drawn. */
export const PictureLook = Schema.Struct({
	/** only what is picked, when something is */
	only: Schema.Boolean,
	/** the board behind the shapes, or nothing, so it lies on whatever it is put over */
	background: Schema.Boolean,
	dark: Schema.Boolean,
	/** pixels to one of the board's own */
	scale: Schema.Literals([1, 2, 3]),
})
export type PictureLook = typeof PictureLook.Type

/** What a picture is until its person says otherwise: the board behind it, in the light. */
export const PLAIN: PictureLook = { only: true, background: true, dark: false, scale: 2 }

/**
 * A picture of the shapes picked, or of the whole board when none are: its drawing, its size, and
 * the scale it is drawn at, which is less than asked where a side would pass what a browser draws.
 * Null with nothing to draw. One frame picked is drawn to its edges, without its name or outline.
 */
export const drawingOf = (
	shapes: ReadonlyArray<Shape>,
	selection: ReadonlyArray<string>,
	look: PictureLook,
	/** what the board is drawn on, as its color in the light */
	sheet: string = SHEET.light,
) => {
	const out = sceneToSvg(
		shapes,
		{
			sketch: true,
			background: look.background ? sheet : null,
			dark: look.dark,
			padding: 24,
		},
		look.only && selection.length > 0 ? selection : undefined,
	)
	return out === null
		? null
		: { ...out, scale: Math.min(look.scale, SIDE / Math.max(out.w, out.h)) }
}

/** A picture of the board to save or copy: its drawing and size. */
export const Snapshot = {
	svg: Schema.String,
	w: Schema.Finite,
	h: Schema.Finite,
	scale: Schema.Finite,
}

/** Saves the picture as a PNG or an SVG file. */
export const SavePicture = AppCommand.make(
	"whiteboard/SavePicture",
	{
		args: { ...Snapshot, format: Schema.Literals(["png", "svg"]), file: Schema.String },
		mode: "switch",
	},
	(args) =>
		carrying(args.svg).pipe(
			Effect.flatMap((svg) => downloadExport({ ...args, svg })),
			Effect.match({
				onSuccess: () => BoardMessage.Pictured({ how: "saved", ok: true }),
				onFailure: () => BoardMessage.Pictured({ how: "saved", ok: false }),
			}),
		),
)

/** Puts the picture on the clipboard as a PNG. */
export const CopyPicture = AppCommand.make(
	"whiteboard/CopyPicture",
	{ args: Snapshot, mode: "switch" },
	(args) =>
		carrying(args.svg).pipe(
			Effect.flatMap((svg) => copyExport({ ...args, svg })),
			Effect.match({
				onSuccess: () => BoardMessage.Pictured({ how: "copied", ok: true }),
				onFailure: () => BoardMessage.Pictured({ how: "copied", ok: false }),
			}),
		),
)

/** Puts the drawing on the clipboard as an SVG's text, which drawing apps and editors paste. */
export const CopySvg = AppCommand.make(
	"whiteboard/CopySvg",
	{ args: { svg: Schema.String }, mode: "switch" },
	({ svg }) =>
		Effect.tryPromise({
			try: () => navigator.clipboard.writeText(svg),
			catch: () => "clipboard refused" as const,
		}).pipe(
			Effect.match({
				onSuccess: () => BoardMessage.Pictured({ how: "copied", ok: true }),
				onFailure: () => BoardMessage.Pictured({ how: "copied", ok: false }),
			}),
		),
)
