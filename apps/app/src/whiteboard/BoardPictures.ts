import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import { AttachFiles, failureText } from "../Kira.ts"
import { copyExport, downloadExport } from "../ui/uicontext/components/canvas/ExportFile.ts"
import { BoardMessage } from "./BoardMessages.ts"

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
	{ args: { name: Schema.String, type: Schema.String, uri: Schema.String } },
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

/** A picture of the board to save or copy: its drawing and size. */
const Snapshot = { svg: Schema.String, w: Schema.Finite, h: Schema.Finite, scale: Schema.Finite }

/** Saves the picture as a PNG file. */
export const SavePicture = Command.make(
	"whiteboard/SavePicture",
	{ args: { ...Snapshot, file: Schema.String }, mode: "switch" },
	(args) =>
		downloadExport({ ...args, format: "png" }).pipe(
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
		copyExport(args).pipe(
			Effect.match({
				onSuccess: () => BoardMessage.Pictured({ how: "copied", ok: true }),
				onFailure: () => BoardMessage.Pictured({ how: "copied", ok: false }),
			}),
		),
)
