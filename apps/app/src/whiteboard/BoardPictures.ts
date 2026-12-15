import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import { AttachFiles, failureText } from "../Kira.ts"
import { sceneToSvg } from "../ui/uicontext/components/canvas/Export.ts"
import { copyExport, downloadExport } from "../ui/uicontext/components/canvas/ExportFile.ts"
import type { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { BoardMessage } from "./BoardMessages.ts"
import type { PictureWay } from "./BoardMessages.ts"
import { HeldFile } from "../kira/Messages.ts"
import { withFonts } from "./BoardFonts.ts"

// The work a whiteboard's editor sends out for pictures: one put on the board is kept with the
// whiteboard and measured, and the board itself is saved or copied as a picture.

/** A file's name from a whiteboard's title: its letters and digits, dashes between. */
export const fileName = (title: string) =>
	title
		.trim()
		.toLowerCase()
		.replaceAll(/[^\p{L}\p{N}]+/gu, "-")
		.replaceAll(/^-|-$/gu, "") || "whiteboard"

/** Keeps a picture with the whiteboard and answers where it is kept. */
export const storePicture = (
	id: string,
	file: { readonly name: string; readonly type: string; readonly uri: string },
) =>
	AttachFiles.make({ homeType: "doc", home: id, files: [file] }).pipe(
		Command.match({
			onSuccess: (stored) =>
				BoardMessage.Stored({ preview: file.uri, file: stored[0]?.id ?? null, reason: null }),
			onFailure: (failure) =>
				BoardMessage.Stored({ preview: file.uri, file: null, reason: failureText(failure) }),
		}),
	)

/** Opens a picture to learn its own size. */
export const MeasurePicture = Command.make(
	"whiteboard/MeasurePicture",
	{ args: HeldFile.fields },
	(args) =>
		Effect.callback<typeof BoardMessage.Type>((resume) => {
			const image = new Image()
			image.addEventListener("load", () =>
				resume(
					Effect.succeed(
						BoardMessage.ReadPicture({
							...args,
							size: { w: image.naturalWidth || 320, h: image.naturalHeight || 240 },
						}),
					),
				),
			)
			image.addEventListener("error", () =>
				resume(Effect.succeed(BoardMessage.ReadPicture({ ...args, size: null }))),
			)
			image.src = args.uri
		}),
)

/** Where a picture goes: a PNG file, an SVG file, or the clipboard, as a PNG or as an SVG's text. */
type PictureTo = "png" | "svg" | "clipboard" | "clipboard-svg"

/**
 * Each way to ask for a picture of the board: its words, where it goes, and what is behind its
 * shapes: white, as ink is drawn for, or nothing, so it lies on whatever it is put over.
 */
export const PICTURE_WAYS: Readonly<
	Record<
		PictureWay,
		{ readonly label: string; readonly to: PictureTo; readonly background: string | null }
	>
> = {
	saved: { label: "Save as picture", to: "png", background: "#FFFFFF" },
	"saved-clear": { label: "Save as picture, no background", to: "png", background: null },
	svg: { label: "Save as SVG", to: "svg", background: "#FFFFFF" },
	copied: { label: "Copy as picture", to: "clipboard", background: "#FFFFFF" },
	"copied-clear": { label: "Copy as picture, no background", to: "clipboard", background: null },
	"copied-svg": { label: "Copy as SVG", to: "clipboard-svg", background: "#FFFFFF" },
}

/**
 * A picture of the shapes picked, or of the whole board when none are, the way asked: where it
 * goes, its drawing and its size. Null with nothing to draw.
 */
export const pictureOf = (
	way: PictureWay,
	shapes: ReadonlyArray<Shape>,
	selection: ReadonlyArray<string>,
) => {
	const { to, background } = PICTURE_WAYS[way]
	const out = sceneToSvg(
		shapes,
		{ sketch: true, background, padding: 24 },
		selection.length === 0 ? undefined : selection,
	)
	return out === null ? null : { to, svg: out.svg, w: out.w, h: out.h, scale: 2 }
}

/** A picture of the board to save or copy: its drawing and size. */
const Snapshot = { svg: Schema.String, w: Schema.Finite, h: Schema.Finite, scale: Schema.Finite }

/** Saves the picture as a PNG or an SVG file. */
export const SavePicture = Command.make(
	"whiteboard/SavePicture",
	{
		args: { ...Snapshot, format: Schema.Literals(["png", "svg"]), file: Schema.String },
		mode: "switch",
	},
	(args) =>
		withFonts(args.svg).pipe(
			Effect.flatMap((svg) => downloadExport({ ...args, svg })),
			Effect.match({
				onSuccess: () => BoardMessage.Pictured({ how: "saved", ok: true }),
				onFailure: () => BoardMessage.Pictured({ how: "saved", ok: false }),
			}),
		),
)

/** Puts the picture on the clipboard as a PNG. */
export const CopyPicture = Command.make(
	"whiteboard/CopyPicture",
	{ args: Snapshot, mode: "switch" },
	(args) =>
		withFonts(args.svg).pipe(
			Effect.flatMap((svg) => copyExport({ ...args, svg })),
			Effect.match({
				onSuccess: () => BoardMessage.Pictured({ how: "copied", ok: true }),
				onFailure: () => BoardMessage.Pictured({ how: "copied", ok: false }),
			}),
		),
)

/** Puts the drawing on the clipboard as an SVG's text, which drawing apps and editors paste. */
export const CopySvg = Command.make(
	"whiteboard/CopySvg",
	{ args: { svg: Schema.String }, mode: "switch" },
	({ svg }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(svg)).pipe(
			Effect.match({
				onSuccess: () => BoardMessage.Pictured({ how: "copied", ok: true }),
				onFailure: () => BoardMessage.Pictured({ how: "copied", ok: false }),
			}),
		),
)
