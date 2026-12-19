import { Command, Component, UiSchema } from "effect/ui"
import { Schema } from "effect"
import { Outcome, outcomeFor } from "./domain/Outcome.ts"
import { Can } from "./domain/Permission.ts"
import { checkFiles, UploadAccept, UploadRefusal } from "./domain/Upload.ts"
import { PickedFile, PickFailure, PickFiles } from "./FilePicker.core.ts"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"

// Files on a record: the screenshots, PDFs and recordings an issue, ticket or deal carries. Pictures
// show as thumbnails, everything else by its kind; each can be removed, and opens in a browser. The reader adds
// some (chosen, dropped or pasted in a browser; from photos or files on a phone); the app stores
// them and answers each request through `outcome`. While a request travels the new files show
// faded and a removed one goes; a refusal puts things back with the reason. The browser draws it in
// ./RecordFiles.ts, a phone in ./native/RecordFiles.ts.

export const RecordFile = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	/** its MIME type, "" when unknown */
	type: Schema.String,
	/** in bytes */
	size: Schema.Finite,
	/** where it is: opens it, and shows a picture's thumbnail */
	uri: Schema.String,
	/** a recording's length, in seconds */
	seconds: Schema.optional(Schema.Finite),
})
export type RecordFile = typeof RecordFile.Type

/** The largest file a record takes unless `accept` says otherwise. */
export const RECORD_FILE_MAX_BYTES = 25 * 1024 * 1024

export const RecordFilesProps = /* @__PURE__ */ Schema.Struct({
	/** the record the files are on, which keys the request ids */
	id: Schema.String,
	files: Schema.Array(RecordFile),
	/** add files, remove one */
	can: Can(["add", "remove"]),
	/** the app's answer to the last request, by its `request` */
	outcome: Schema.optional(Schema.NullOr(Outcome)),
	/** which files it takes; any type up to 25 MB by default */
	accept: Schema.optional(UploadAccept),
	locale: Schema.optional(Schema.String),
	/** nothing to show yet is one small control, without the words that say so */
	quiet: Schema.optional(Schema.Boolean),
})
export type RecordFilesProps = typeof RecordFilesProps.Type

const Sent = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("Add", { request: Schema.String, files: Schema.Array(RecordFile) }),
	Schema.TaggedStruct("Remove", { request: Schema.String, file: Schema.String }),
])

export const RecordFilesModel = /* @__PURE__ */ Schema.Struct({
	/** requests sent so far, for fresh request ids */
	seq: Schema.Finite,
	/** the last request, held while it travels and put back if refused */
	sent: Schema.NullOr(Sent),
	/** files are being dragged over the page */
	over: Schema.Boolean,
	/** a phone's picker is open */
	picking: Schema.Boolean,
	/** files turned away last time, each with why */
	refused: Schema.Array(UploadRefusal),
	/** a phone's picker couldn't open */
	pickFailed: Schema.Boolean,
})
export type RecordFilesModel = typeof RecordFilesModel.Type

export const RecordFilesMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** chosen, dropped or pasted in a browser */
	Received: { files: Schema.Array(RecordFile) },
	MovedDrag: { over: Schema.Boolean },
	/** a phone's Add: photos or files */
	PressedPick: { from: Schema.Literals(["photos", "files"]) },
	Picked: { files: Schema.Array(PickedFile) },
	FailedPick: { reason: PickFailure },
	ClickedRemove: { file: Schema.String },
	ClickedDismiss: {},
})
export type RecordFilesMessage = typeof RecordFilesMessage.Type

export const RecordFilesEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** store these on the record; each `uri` is where the file is now */
	RequestedAdd: { request: Schema.String, files: Schema.Array(RecordFile) },
	RequestedRemove: { request: Schema.String, file: Schema.String },
})
export type RecordFilesEvents = typeof RecordFilesEvents.Type

const answerTo = (props: RecordFilesProps, model: RecordFilesModel) =>
	model.sent === null
		? undefined
		: outcomeFor(
				props.outcome === undefined || props.outcome === null ? [] : [props.outcome],
				model.sent.request,
			)

/** The request in flight, if the app hasn't answered it yet. */
export const inFlight = (props: RecordFilesProps, model: RecordFilesModel) => {
	const outcome = answerTo(props, model)
	return model.sent !== null && (outcome === undefined || outcome._tag === "Pending")
		? model.sent
		: null
}

/** Why the last request was refused, if it was. */
export const refusal = (props: RecordFilesProps, model: RecordFilesModel) => {
	const outcome = answerTo(props, model)
	return outcome?._tag === "Refused" ? outcome.reason : null
}

/** The files as the reader sees them: new ones show (pending) until stored, a removed one is gone at once. */
export const shownFiles = (
	props: RecordFilesProps,
	model: RecordFilesModel,
): ReadonlyArray<RecordFile & { readonly pending?: boolean }> => {
	const sent = inFlight(props, model)
	if (sent === null) {
		return props.files
	}
	if (sent._tag === "Remove") {
		return props.files.filter((f) => f.id !== sent.file)
	}
	return [
		...props.files,
		...sent.files
			.filter((f) => !props.files.some((s) => s.id === f.id))
			.map((f) => ({ ...f, pending: true })),
	]
}

/** Whether a file is a picture a thumbnail can show. */
export const isPicture = (file: Pick<RecordFile, "type" | "name">) =>
	file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|heic|svg)$/iu.test(file.name)

const RecordFilesDefinition = /* @__PURE__ */ Component.define({
	name: "RecordFiles",
	props: RecordFilesProps,
	model: RecordFilesModel,
	message: RecordFilesMessage,
	events: RecordFilesEvents,
	reads: { locale: localeSource, theme: themeSource },
	restore: false,
})

/** Record files with no view: hosts finish them with `Html.component(RecordFilesLogic)` or `Native.component(RecordFilesLogic)`. */
export const RecordFilesLogic = /* @__PURE__ */ RecordFilesDefinition.logic({
	init: () => ({ seq: 0, sent: null, over: false, picking: false, refused: [], pickFailed: false }),
	update: ($, message) => {
		const { props, model } = $
		const busy = inFlight(props, model) !== null
		const adds = props.can.includes("add")
		const take = (files: ReadonlyArray<RecordFile>) => {
			const { accepted, refused } = checkFiles(
				files,
				props.accept ?? { maxSize: RECORD_FILE_MAX_BYTES },
				props.files.length,
				props.locale,
			)
			const next = { over: false, picking: false, refused, pickFailed: false }
			if (accepted.length === 0 || !adds || busy) {
				return $.evolve(next)
			}
			const request = `${props.id}:add:${model.seq + 1}`
			return $.evolve({
				...next,
				seq: model.seq + 1,
				sent: { _tag: "Add", request, files: accepted },
			}).emit(RecordFilesEvents.RequestedAdd({ request, files: accepted }))
		}
		switch (message._tag) {
			case "Received":
				return take(message.files)
			case "MovedDrag":
				return model.over === message.over ? model : $.evolve({ over: message.over })
			case "PressedPick": {
				if (!adds || busy || model.picking) {
					return model
				}
				return $.evolve({ picking: true, refused: [], pickFailed: false }).run(
					PickFiles.make({ from: message.from, multiple: true }).pipe(
						Command.match({
							onSuccess: (files) => RecordFilesMessage.Picked({ files }),
							onFailure: ({ reason }) => RecordFilesMessage.FailedPick({ reason }),
						}),
					),
				)
			}
			case "Picked":
				return take(
					message.files.map((f) => ({
						id: f.id,
						name: f.name,
						type: f.type,
						size: f.size,
						uri: f.uri,
					})),
				)
			case "FailedPick":
				return $.evolve({ picking: false, pickFailed: true })
			case "ClickedRemove": {
				if (
					!props.can.includes("remove") ||
					busy ||
					!props.files.some((f) => f.id === message.file)
				) {
					return model
				}
				const request = `${props.id}:remove:${model.seq + 1}`
				return $.evolve({
					seq: model.seq + 1,
					sent: { _tag: "Remove", request, file: message.file },
					refused: [],
				}).emit(RecordFilesEvents.RequestedRemove({ request, file: message.file }))
			}
			case "ClickedDismiss":
				return $.evolve({
					refused: [],
					pickFailed: false,
					sent: refusal(props, model) === null ? model.sent : null,
				})
		}
	},
})
