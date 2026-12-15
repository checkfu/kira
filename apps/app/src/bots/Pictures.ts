import { Effect } from "effect"
import { Base64 } from "effect/encoding"
import { HtmlFiles } from "effect/ui/html"

// Pictures sent to a bot with a message. The host takes PNG, JPEG, GIF and WebP, eight to a
// message and about a megabyte and a half in all. A big picture is drawn smaller and sent as
// JPEG, so one from a phone's camera goes as it is picked.

/** What one message takes: the server checks it again. */
export const PICTURES_MOST = 8
const BYTES_MOST = 1_400_000
/** A picture's longest side once drawn smaller: what a model reads at full detail. */
const SIDE_MOST = 1568
/** A picture this small, of a kind the host takes, goes as it is. */
const KEEP_UNDER = 300_000
const KINDS = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const
type Kind = (typeof KINDS)[number]

/** A picture as the server takes it. */
export interface Picture {
	readonly mediaType: Kind
	readonly data: string
}

const isKind = (type: string): type is Kind => KINDS.some((kind) => kind === type)

/** A picture's bytes as the host takes them; `name` is whose, for when they can't be read. */
const base64Of = (blob: Blob, name: string) =>
	HtmlFiles.readAsBytes(blob).pipe(
		Effect.mapBoth({
			onSuccess: Base64.encode,
			onFailure: () => `${name} couldn't be read. Pick it again.`,
		}),
	)

/** A picture drawn at most SIDE_MOST on its longest side, as JPEG. */
const smaller = (file: File) =>
	Effect.tryPromise({
		try: async () => {
			const bitmap = await createImageBitmap(file)
			const scale = Math.min(1, SIDE_MOST / Math.max(bitmap.width, bitmap.height))
			const canvas = new OffscreenCanvas(
				Math.max(1, Math.round(bitmap.width * scale)),
				Math.max(1, Math.round(bitmap.height * scale)),
			)
			const context = canvas.getContext("2d")
			if (context === null) {
				throw new Error("no canvas")
			}
			// a picture with see-through parts gets a white ground, as JPEG has none
			context.fillStyle = "#fff"
			context.fillRect(0, 0, canvas.width, canvas.height)
			context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
			bitmap.close()
			return canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 })
		},
		catch: () => `${file.name} couldn't be read as a picture.`,
	})

/** The picked files as pictures for a message; refused in words when one isn't a picture or they're too big. */
export const picturesOf = (
	files: ReadonlyArray<File>,
): Effect.Effect<ReadonlyArray<Picture>, string> =>
	Effect.gen(function* () {
		if (files.length > PICTURES_MOST) {
			return yield* Effect.fail(`A message takes at most ${PICTURES_MOST} pictures.`)
		}
		const pictures: Array<Picture> = []
		for (const file of files) {
			if (!file.type.startsWith("image/")) {
				return yield* Effect.fail(`${file.name} isn't a picture.`)
			}
			pictures.push(
				isKind(file.type) && file.size <= KEEP_UNDER
					? { mediaType: file.type, data: yield* base64Of(file, file.name) }
					: {
							mediaType: "image/jpeg",
							data: yield* Effect.flatMap(smaller(file), (made) => base64Of(made, file.name)),
						},
			)
		}
		if (pictures.reduce((sum, picture) => sum + picture.data.length, 0) > BYTES_MOST) {
			return yield* Effect.fail("Those pictures are too big together: send fewer at a time.")
		}
		return pictures
	})
