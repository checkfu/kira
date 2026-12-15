import { Command, Component, UiSchema } from "effect/ui"
import { Effect, Layer, Schema } from "effect"
import { matchesType } from "./domain/Upload.ts"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"

// File Picker: choosing files and photos on a phone, on any host. The system's pickers live in the
// app's native modules, so picking is a Command service, `PickFiles`, and the app gives it a source:
//
//   FilePicker.pipe(Component.provide(filePickerLayer({
//     files: async ({ accept, multiple }) => {
//       const picked = await documents.pick({ type: accept, multiple })
//       return picked.canceled ? null : picked.assets
//     },
//     photos: async ({ multiple }) => {
//       const picked = await photoLibrary.pick({ allowsMultipleSelection: multiple })
//       return picked.canceled ? null : picked.assets
//     },
//     readText: (uri) => fileSystem.readAsString(uri),
//     readBytes: (uri) => fileSystem.readAsString(uri, { encoding: "base64" }),
//   })))
//
// Each source function answers with what the person chose (`uri`, `name`, `mimeType`, `size`, and a
// photo's `width` and `height`), null when they cancel, or "denied" when the app may not look. Tests,
// demos and the docs use `sampleFilePicker()`, which answers at once from a few sample files.
//
// The picked files are plain data (`PickedFile`), so they can sit in a Model. A screen runs
// `PickFiles` itself, or draws the `FilePicker` button (native/FilePicker.ts), which runs it and emits
// `Picked`.

/** A file the person chose: plain facts, and where it is. */
export const PickedFile = /* @__PURE__ */ Schema.Struct({
	/** unique among the files this source has handed out */
	id: Schema.String,
	name: Schema.String,
	/** the MIME type: "text/csv", "image/jpeg"; "" when the system doesn't say */
	type: Schema.String,
	/** in bytes; 0 when the system doesn't say */
	size: Schema.Number,
	/** where the file is: a file, content or data address that an Image can show and the app can upload */
	uri: Schema.String,
	/** a photo's size in pixels */
	width: Schema.optional(Schema.Number),
	height: Schema.optional(Schema.Number),
	/** its contents, when the pick asked to read it as text */
	text: Schema.optional(Schema.String),
	/** its bytes in base64, when the pick asked for bytes: `bytesOf` turns them back */
	base64: Schema.optional(Schema.String),
})
export type PickedFile = typeof PickedFile.Type

/** Where to pick from: any file, or the photo library. */
export const PickFrom = /* @__PURE__ */ Schema.Literals(["files", "photos"])
export type PickFrom = typeof PickFrom.Type

/** How to read what was picked: `text` fills `text`, `bytes` fills `base64` (a zip, a photo to upload). */
export const PickRead = /* @__PURE__ */ Schema.Literals(["text", "bytes"])
export type PickRead = typeof PickRead.Type

/** Why a pick failed: no permission, no picker, a file that couldn't be read, or none of the right type. */
export const PickFailure = /* @__PURE__ */ Schema.Literals([
	"denied",
	"unavailable",
	"unreadable",
	"refused",
])
export type PickFailure = typeof PickFailure.Type

export class PickFailed extends Schema.TaggedError<PickFailed, { readonly brand: unique symbol }>()(
	"PickFailed",
	{
		reason: PickFailure,
		/** the name of the file it's about, for "unreadable" and "refused" */
		file: Schema.optional(Schema.String),
	},
) {}

/**
 * Opens the system's picker and succeeds with what the person chose: an empty list when they
 * cancel. `accept` takes MIME types and extensions ("image/*", ".csv"); files of other types are
 * left out. `read: "text"` reads each file into `text`, `read: "bytes"` into `base64`. A new pick
 * replaces one still open.
 */
export class PickFiles extends Command.Service<PickFiles>()("uicontext/PickFiles", {
	args: {
		from: PickFrom,
		accept: Schema.optional(Schema.Array(Schema.String)),
		multiple: Schema.optional(Schema.Boolean),
		read: Schema.optional(PickRead),
	},
	success: Schema.Array(PickedFile),
	error: PickFailed,
	mode: "switch",
}) {}

/** What a source hands back for one file. Only `uri` is required: the rest is filled in. */
export interface SourceFile {
	readonly uri: string
	readonly name?: string | null | undefined
	readonly mimeType?: string | null | undefined
	readonly size?: number | null | undefined
	readonly width?: number | null | undefined
	readonly height?: number | null | undefined
}

/** A pick's answer: the files, null when cancelled, or "denied" without permission. */
export type SourceAnswer = ReadonlyArray<SourceFile> | null | undefined | "denied"

/** The app's pickers, wrapped from whatever native modules it bundles. */
export interface FileSource {
	/** the system's document picker */
	readonly files?: (options: {
		readonly accept: ReadonlyArray<string>
		readonly multiple: boolean
	}) => Promise<SourceAnswer>
	/** the photo library */
	readonly photos?: (options: { readonly multiple: boolean }) => Promise<SourceAnswer>
	/** a file's contents as text, for picks with `read: "text"` */
	readonly readText?: (uri: string) => Promise<string>
	/** a file's bytes, for picks with `read: "bytes"`: as base64 (what file system modules give) or raw */
	readonly readBytes?: (uri: string) => Promise<string | Uint8Array>
}

const MIME: Readonly<Record<string, string>> = {
	md: "text/markdown",
	markdown: "text/markdown",
	txt: "text/plain",
	csv: "text/csv",
	tsv: "text/tab-separated-values",
	json: "application/json",
	pdf: "application/pdf",
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	heic: "image/heic",
	gif: "image/gif",
	webp: "image/webp",
	svg: "image/svg+xml",
}

/** A file's last path segment, decoded: "file:///tmp/Q3%20plan.md" is "Q3 plan.md". */
export const nameOfUri = (uri: string): string => {
	const last = uri.split(/[?#]/u)[0]!.split("/").filter(Boolean).at(-1) ?? "file"
	try {
		return decodeURIComponent(last)
	} catch {
		return last
	}
}

/** A MIME type from a file's extension, for sources that don't say: "" when unknown. */
export const typeOfName = (name: string): string =>
	MIME[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? ""

/** Whether a picked file is a picture an Image can show. */
export const isImage = (file: Pick<PickedFile, "type" | "name">) =>
	(file.type || typeOfName(file.name)).startsWith("image/")

/** Bytes as base64. */
export const toBase64 = (bytes: Uint8Array): string => {
	let out = ""
	for (let i = 0; i < bytes.length; i += 0x80_00) {
		out += String.fromCharCode(...bytes.subarray(i, i + 0x80_00))
	}
	return btoa(out)
}

/** Base64 as bytes. */
export const fromBase64 = (base64: string): Uint8Array<ArrayBuffer> =>
	Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))

/** A picked file's bytes, from a pick with `read: "bytes"`: empty when it wasn't read. */
export const bytesOf = (file: Pick<PickedFile, "base64">): Uint8Array<ArrayBuffer> =>
	fromBase64(file.base64 ?? "")

/** The bytes of a data address: what a sample file holds. */
const dataUriBytes = (uri: string): Uint8Array<ArrayBuffer> => {
	const comma = uri.indexOf(",")
	const body = uri.slice(comma + 1)
	return uri.slice(0, comma).endsWith(";base64")
		? fromBase64(body)
		: new TextEncoder().encode(decodeURIComponent(body))
}

const readDataUri = (uri: string): string => new TextDecoder().decode(dataUriBytes(uri))

/**
 * `PickFiles` over the app's pickers. A source without `files` or `photos` fails the pick as
 * "unavailable"; a rejection fails it too, and "denied" says the person said no.
 */
export const filePickerLayer = (source: FileSource): Layer.Layer<PickFiles> => {
	let made = 0
	return PickFiles.toLayer(({ from, accept = [], multiple = false, read }) =>
		Effect.gen(function* () {
			const open =
				from === "photos" ? source.photos?.({ multiple }) : source.files?.({ accept, multiple })
			if (open === undefined) {
				return yield* new PickFailed({ reason: "unavailable" })
			}
			const answer = yield* Effect.tryPromise({
				try: () => open,
				catch: () => new PickFailed({ reason: "unavailable" }),
			})
			if (answer === "denied") {
				return yield* new PickFailed({ reason: "denied" })
			}
			const chosen = (answer ?? []).slice(0, multiple ? undefined : 1).map((file): PickedFile => {
				const name = file.name || nameOfUri(file.uri)
				return {
					id: `picked-${++made}`,
					name,
					type: file.mimeType || typeOfName(name),
					size: file.size ?? 0,
					uri: file.uri,
					...(file.width === undefined || file.width === null ? {} : { width: file.width }),
					...(file.height === undefined || file.height === null ? {} : { height: file.height }),
				}
			})
			const kept = accept.length === 0 ? chosen : chosen.filter((file) => matchesType(file, accept))
			if (kept.length === 0 && chosen.length > 0) {
				return yield* new PickFailed({ reason: "refused", file: chosen[0]!.name })
			}
			if (read === undefined) {
				return kept
			}
			const unreadable = (file: PickedFile) => () =>
				new PickFailed({ reason: "unreadable", file: file.name })
			if (read === "bytes") {
				return yield* Effect.forEach(kept, (file) =>
					Effect.tryPromise({
						try: async () => {
							if (file.uri.startsWith("data:")) {
								return toBase64(dataUriBytes(file.uri))
							}
							if (source.readBytes === undefined) {
								throw new Error("no reader")
							}
							const bytes = await source.readBytes(file.uri)
							return typeof bytes === "string" ? bytes : toBase64(bytes)
						},
						catch: unreadable(file),
					}).pipe(Effect.map((base64) => ({ ...file, base64 }))),
				)
			}
			return yield* Effect.forEach(kept, (file) =>
				Effect.tryPromise({
					try: () =>
						file.uri.startsWith("data:")
							? Promise.resolve(readDataUri(file.uri))
							: source.readText === undefined
								? Promise.reject(new Error("no reader"))
								: source.readText(file.uri),
					catch: unreadable(file),
				}).pipe(Effect.map((text) => ({ ...file, text }))),
			)
		}),
	)
}

// ---- The sample source ------------------------------------------------------------------------

/** A file the sample picker offers. */
export interface SampleFile {
	readonly name: string
	readonly type: string
	/** shown as the file's size */
	readonly size: number
	readonly uri: string
	readonly width?: number
	readonly height?: number
}

/** A sample file holding `bytes`, for `sampleFilePicker`: a zip, a document. */
export const sampleBytesFile = (name: string, type: string, bytes: Uint8Array): SampleFile => ({
	name,
	type,
	size: bytes.length,
	uri: `data:${type};base64,${toBase64(bytes)}`,
})

/** A sample file holding `text`, for `sampleFilePicker`. */
export const sampleTextFile = (name: string, type: string, text: string): SampleFile => ({
	name,
	type,
	size: new TextEncoder().encode(text).length,
	uri: `data:${type};charset=utf-8,${encodeURIComponent(text)}`,
})

// a photo: a soft sky, a table and one object on it, in the given colors
const photo = (
	name: string,
	sky: string,
	table: string,
	thing: string,
	shape: string,
): SampleFile => ({
	name,
	type: "image/svg+xml",
	size: 1_800_000 + name.length * 91_000,
	width: 1200,
	height: 900,
	uri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><rect width="120" height="90" fill="${sky}"/><rect y="62" width="120" height="28" fill="${table}"/><g fill="${thing}">${shape}</g></svg>`,
	)}`,
})

/** What `sampleFilePicker` offers by default: two notes, a table and three photos. */
export const sampleFiles: ReadonlyArray<SampleFile> = [
	sampleTextFile(
		"Launch plan.md",
		"text/markdown",
		"# Launch plan\n\nShip the beta to the first ten teams on Monday.\n\n## Before launch\n\n- [x] Pricing page\n- [ ] Onboarding emails\n- [ ] Status page\n\n## After launch\n\nCall each team in the first week and write down what got in their way.\n",
	),
	sampleTextFile(
		"Tasks.csv",
		"text/csv",
		"Title,Status,Owner,Due\nWrite release notes,In progress,Ana,2026-12-12\nRecord the demo,Not started,Tariq,2026-12-15\nInvite beta teams,Done,Mei,2026-12-03\nFix sign-in redirect,In progress,Ana,2026-12-10\n",
	),
	sampleTextFile(
		"Meeting notes.md",
		"text/markdown",
		"# Weekly sync\n\n**Decided:** move the launch to Monday.\n\n- Ana writes the release notes\n- Tariq records the demo\n",
	),
	photo(
		"IMG_2041.jpg",
		"#e9e4dc",
		"#b8a58c",
		"#3d6b5a",
		`<rect x="48" y="34" width="24" height="30" rx="3"/><rect x="70" y="40" width="8" height="12" rx="4" fill="none" stroke="#3d6b5a" stroke-width="3"/>`,
	),
	photo(
		"IMG_2042.jpg",
		"#dfe7ec",
		"#8f9ba6",
		"#c0583c",
		`<circle cx="60" cy="46" r="17"/><rect x="57" y="22" width="6" height="10" fill="#4f7a3a"/>`,
	),
	photo(
		"IMG_2047.jpg",
		"#efe6d2",
		"#a6896a",
		"#2f4a6d",
		`<path d="M44 64 50 30h20l6 34Z"/><rect x="50" y="22" width="20" height="9" rx="2"/>`,
	),
]

/**
 * `PickFiles` over sample files, for tests, demos and the docs: each pick answers at once with the
 * next files of the right kind, so picking again gives another. `answer` replaces what it does:
 * return null to cancel, or "denied".
 */
export const sampleFilePicker = (
	files: ReadonlyArray<SampleFile> = sampleFiles,
	answer?: (from: PickFrom) => SourceAnswer,
): Layer.Layer<PickFiles> =>
	// each app that provides it starts over from the first file
	Layer.unwrap(Effect.sync(() => samplePicker(files, answer)))

const samplePicker = (
	files: ReadonlyArray<SampleFile>,
	answer: ((from: PickFrom) => SourceAnswer) | undefined,
) => {
	const turns = { files: 0, photos: 0 }
	const next = (from: PickFrom, accept: ReadonlyArray<string>, multiple: boolean): SourceAnswer => {
		if (answer !== undefined) {
			return answer(from)
		}
		const pool = files.filter(
			(file) =>
				(from === "photos" ? isImage(file) : true) &&
				(accept.length === 0 || matchesType(file, accept)),
		)
		if (pool.length === 0) {
			return null
		}
		const count = multiple ? Math.min(2, pool.length) : 1
		const start = turns[from]
		turns[from] += count
		return Array.from({ length: count }, (_, i) => {
			const file = pool[(start + i) % pool.length]!
			return {
				uri: file.uri,
				name: file.name,
				mimeType: file.type,
				size: file.size,
				width: file.width,
				height: file.height,
			}
		})
	}
	return filePickerLayer({
		files: ({ accept, multiple }) => Promise.resolve(next("files", accept, multiple)),
		photos: ({ multiple }) => Promise.resolve(next("photos", [], multiple)),
	})
}

// ---- The pick button --------------------------------------------------------------------------

export const FilePickerProps = /* @__PURE__ */ Schema.Struct({
	/** the button's words: "Import a file", "Add photos" */
	label: Schema.String,
	/** files by default */
	from: Schema.optional(PickFrom),
	/** MIME types and extensions it takes: ["text/csv", ".md"] */
	accept: Schema.optional(Schema.Array(Schema.String)),
	/** take several at once; one by default */
	multiple: Schema.optional(Schema.Boolean),
	/** "text" reads each file into `text`, for an import; "bytes" into `base64`, for a zip or an upload */
	read: Schema.optional(PickRead),
	/** why it can't be pressed now, said under it */
	disabledReason: Schema.optional(Schema.String),
})
export type FilePickerProps = typeof FilePickerProps.Type

export const FilePickerModel = /* @__PURE__ */ Schema.Struct({
	picking: Schema.Boolean,
	failed: Schema.NullOr(
		Schema.Struct({ reason: PickFailure, file: Schema.optional(Schema.String) }),
	),
})
export type FilePickerModel = typeof FilePickerModel.Type

export const FilePickerMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	PressedPick: {},
	PickedFiles: { files: Schema.Array(PickedFile) },
	FailedPick: { reason: PickFailure, file: Schema.optional(Schema.String) },
	PressedDismiss: {},
})

export const FilePickerEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the person chose these; never empty */
	Picked: { files: Schema.Array(PickedFile) },
})

/** The Command a pick runs, from the button's props. */
export const pickCommand = (props: FilePickerProps) =>
	PickFiles.make({
		from: props.from ?? "files",
		...(props.accept === undefined ? {} : { accept: props.accept }),
		...(props.multiple === undefined ? {} : { multiple: props.multiple }),
		...(props.read === undefined ? {} : { read: props.read }),
	}).pipe(
		Command.match({
			onSuccess: (files) => FilePickerMessage.PickedFiles({ files }),
			onFailure: ({ reason, file }) =>
				FilePickerMessage.FailedPick(file === undefined ? { reason } : { reason, file }),
		}),
	)

const FilePickerDefinition = /* @__PURE__ */ Component.define({
	name: "FilePicker",
	props: FilePickerProps,
	model: FilePickerModel,
	message: FilePickerMessage,
	events: FilePickerEvents,
	reads: { locale: localeSource, theme: themeSource },
	restore: false,
})

/**
 * A button that opens the picker and emits `Picked` with what the person chose. While the picker is
 * open the button waits; a failure says why under it until the next press. Cancelling does nothing.
 */
export const FilePickerLogic = /* @__PURE__ */ FilePickerDefinition.logic({
	init: () => ({ picking: false, failed: null }),
	update: ($, message) =>
		FilePickerMessage.match(message, {
			PressedPick: () =>
				$.model.picking || $.props.disabledReason !== undefined
					? $.model
					: $.evolve({ picking: true, failed: null }).run(pickCommand($.props)),
			PickedFiles: ({ files }) =>
				files.length === 0
					? $.evolve({ picking: false })
					: $.evolve({ picking: false }).emit(FilePickerEvents.Picked({ files })),
			FailedPick: ({ reason, file }) =>
				$.evolve({ picking: false, failed: file === undefined ? { reason } : { reason, file } }),
			PressedDismiss: () => $.evolve({ failed: null }),
		}),
})
