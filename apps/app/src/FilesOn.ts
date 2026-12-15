import type { File } from "@kira/board/Files"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { ArchiveFile, AttachFiles, failureText, FilesOf, settledAs } from "./Kira.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { RecordFiles } from "./ui/uicontext/components/RecordFiles.ts"
import { quiet } from "./QuietRow.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import * as stylex from "@stylexjs/stylex"
import { HeldFile } from "./kira/Messages.ts"

/** The most a file may weigh, whatever it is: the board holds pictures and fonts to less, and says so. */
const MAX_BYTES = 100 * 1024 * 1024

const Stored = Schema.Struct({ id: Schema.String, name: Schema.String, type: Schema.String })

const FilesOnMessage = UiSchema.TaggedEnum({
	Add: {
		request: Schema.String,
		files: Schema.Array(HeldFile),
	},
	Remove: { request: Schema.String, id: Schema.String },
	Settled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	Attached: { request: Schema.String, files: Schema.Array(Stored) },
})

/** What the page hears: files were stored and attached, so a description can name a picture. */
export const FilesOnEvents = UiSchema.TaggedEnum({
	/** files were taken and are going up: a page can say so where they will go */
	Adding: {
		request: Schema.String,
		files: Schema.Array(Schema.Struct({ name: Schema.String, type: Schema.String })),
	},
	/** `request` is the one `Adding` told of; `files` are in the order it gave them */
	Attached: { request: Schema.String, files: Schema.Array(Stored) },
	/** the files of an `Adding` did not go up */
	Refused: { request: Schema.String },
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column" },
	heading: { margin: 0, marginBlockEnd: 4, fontSize: text.base, fontWeight: 500, color: color.fg },
})

/** A file as the kit's list shows it: its bytes are where the board serves them. */
const shownOf = (file: File) => ({
	id: file.id,
	name: file.name,
	type: file.kind,
	size: file.size,
	uri: `/api/files/${file.id}`,
})

/**
 * The files on an issue, a project or a message: each opens, a picture shows
 * its thumbnail, and Remove takes one off. Add, a drop anywhere on the page
 * or a pasted screenshot uploads more.
 */
export const FilesOn = Html.component({
	name: "FilesOn",
	props: Schema.Struct({
		homeType: Schema.Literals(["issue", "project", "message"]),
		home: Schema.String,
		/** in a row of small controls until it holds a file */
		quiet: Schema.optional(Schema.Boolean),
		/** the record is archived: its files are shown, none added or removed */
		readOnly: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({ outcome: Schema.NullOr(Outcome) }),
	message: FilesOnMessage,
	events: FilesOnEvents,
	queries: {
		files: {
			query: FilesOf,
			args: ({ props }) => ({ homeType: props.homeType, home: props.home }),
		},
	},
}).make({
	init: () => ({ outcome: null }),
	update: ($, message) => {
		const settle = (request: string) =>
			settledAs((reason) => FilesOnMessage.Settled({ request, reason }))
		return FilesOnMessage.match(message, {
			Add: ({ request, files }) =>
				$.evolve({ outcome: pending(request) })
					.emit(
						FilesOnEvents.Adding({
							request,
							files: files.map((file) => ({ name: file.name, type: file.type })),
						}),
					)
					.run(
						AttachFiles.make({ homeType: $.props.homeType, home: $.props.home, files }).pipe(
							Command.match({
								onSuccess: (stored) => FilesOnMessage.Attached({ request, files: stored }),
								onFailure: (failure) =>
									FilesOnMessage.Settled({ request, reason: failureText(failure) }),
							}),
						),
					),
			Remove: ({ request, id }) =>
				$.evolve({ outcome: pending(request) }).run(
					ArchiveFile.make({
						id,
						homeType: $.props.homeType,
						home: $.props.home,
						archived: true,
					}).pipe(settle(request)),
				),
			Attached: ({ request, files }) =>
				$.evolve({ outcome: accepted(request) }).emit(FilesOnEvents.Attached({ request, files })),
			Settled: ({ request, reason }) =>
				reason === null
					? $.evolve({ outcome: accepted(request) })
					: $.evolve({ outcome: refused(request, reason) }).emit(
							FilesOnEvents.Refused({ request }),
						),
		})
	},
	view: (h, model) => {
		const files = Option.getOrElse(
			AsyncResult.value(h.queries.files),
			(): ReadonlyArray<File> => [],
		)
		const shown = files.filter((file) => !file.archived)
		return h.section
			.attrs({ "aria-label": "Files", ...sx(styles.root, h.props.quiet === true && quiet.part) })
			.children(
				// named like the parts below it once there is something in it
				shown.length > 0 && h.h3.attrs(sx(styles.heading)).children("Files"),
				RecordFiles(h, {
					key: `files:${h.props.homeType}:${h.props.home}`,
					props: {
						id: h.props.home,
						files: shown.map(shownOf),
						can: h.props.readOnly === true ? [] : ["add", "remove"],
						outcome: model.outcome,
						accept: { maxSize: MAX_BYTES },
						...(h.props.quiet === true ? { quiet: true } : {}),
					},
					onEmit: only({
						RequestedAdd: ({ request, files: added }) =>
							FilesOnMessage.Add({
								request,
								files: added.map((file) => ({ name: file.name, type: file.type, uri: file.uri })),
							}),
						RequestedRemove: ({ request, file }) => FilesOnMessage.Remove({ request, id: file }),
					}),
				}),
			)
	},
})
