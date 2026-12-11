import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { call } from "./Code.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { FileField } from "./ui/uicontext/components/upload/FileField.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

// Import: bring another Kira's projects and tasks into this one, from its export file. The file
// goes to the server's import door a page at a time, oldest task first, so each task keeps its
// number. Sending the same file again adds nothing.

/** A page of tasks per request: each is a command, and a page answers in seconds. */
const PAGE = 20

const Export = Schema.Struct({
	projects: Schema.Array(Schema.Unknown),
	// a task's other fields go to the server as they are: it checks them, so keep every key here
	tasks: Schema.Array(
		Schema.StructWithRest(Schema.Struct({ number: Schema.Int }), [
			Schema.Record(Schema.String, Schema.Unknown),
		]),
	),
})

const Summary = Schema.Struct({
	added: Schema.Int,
	skipped: Schema.Int,
	failed: Schema.Array(Schema.Struct({ item: Schema.String })),
})

export const Imported = Schema.TaggedStruct("Imported", {
	added: Schema.Int,
	skipped: Schema.Int,
	failed: Schema.Array(Schema.String),
	error: Schema.NullOr(Schema.String),
})

/** Send an export file to the import door, a page at a time. */
export class ImportFile extends Command.Service<ImportFile>()("kira/ImportFile", {
	args: { file: Schema.instanceOf(File) },
	success: Imported,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ file }) =>
					Effect.gen(function* () {
						const text = yield* Effect.tryPromise({
							try: () => file.text(),
							catch: () => "Couldn't read the file.",
						})
						const parsed = yield* Effect.mapError(
							Schema.decodeEffect(Schema.fromJsonString(Export))(text),
							() => "This isn't a Kira export: it needs projects and tasks.",
						)
						const tasks = parsed.tasks.toSorted((a, b) => a.number - b.number)
						let added = 0
						let skipped = 0
						const failed: Array<string> = []
						for (let start = 0; start === 0 || start < tasks.length; start += PAGE) {
							const page = yield* call(
								http,
								HttpClientRequest.post("/api/import/kira").pipe(
									HttpClientRequest.bodyJsonUnsafe({
										// projects go with the first page, so every task finds its project
										projects: start === 0 ? parsed.projects : [],
										tasks: tasks.slice(start, start + PAGE),
									}),
								),
								Summary,
							)
							added += page.added
							skipped += page.skipped
							failed.push(...page.failed.map((f) => f.item))
						}
						return Imported.make({ added, skipped, failed, error: null })
					}).pipe(
						Effect.catch((error: string) =>
							Effect.succeed(Imported.make({ added: 0, skipped: 0, failed: [], error })),
						),
					),
		),
	)
}

const ImportDataMessage = UiSchema.TaggedEnum({
	PickedFile: { file: Schema.instanceOf(File) },
	Imported: {
		added: Schema.Int,
		skipped: Schema.Int,
		failed: Schema.Array(Schema.String),
		error: Schema.NullOr(Schema.String),
	},
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.md },
	hint: { margin: 0, fontSize: font.sm, color: color.muted },
})

/** The Import section of Settings. */
export const ImportData = Html.component({
	name: "ImportData",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	model: Schema.Struct({
		name: Schema.NullOr(Schema.String),
		busy: Schema.Boolean,
		result: Schema.NullOr(
			Schema.Struct({
				added: Schema.Int,
				skipped: Schema.Int,
				failed: Schema.Array(Schema.String),
				error: Schema.NullOr(Schema.String),
			}),
		),
	}),
	message: ImportDataMessage,
})
	.make({
		init: () => ({ name: null, busy: false, result: null }),
		update: ($, message) =>
			ImportDataMessage.match(message, {
				PickedFile: ({ file }) =>
					$.model.busy
						? $.model
						: $.evolve({ name: file.name, busy: true, result: null }).run(
								ImportFile.make({ file }).pipe(
									Command.map((done) =>
										ImportDataMessage.Imported({
											added: done.added,
											skipped: done.skipped,
											failed: done.failed,
											error: done.error,
										}),
									),
								),
							),
				Imported: (result) => $.evolve({ busy: false, result }),
			}),
		view: (h, model) => {
			const result = model.result
			return h.div.attrs(sx(styles.root)).children(
				h.p
					.attrs(sx(styles.hint))
					.children(
						"Projects keep their ids and tasks keep their numbers, authors and dates. Sending the same file again adds nothing.",
					),
				FileField(h, {
					key: "export",
					props: {
						label: "Export file",
						accept: { types: [".json", "application/json"], typeLabel: "JSON" },
						value: [],
						placeholder: model.busy
							? `Importing ${model.name ?? ""}…`
							: "Drop a Kira export, or pick one",
						disabled: model.busy,
					},
					onEmit: only({
						RequestedPick: ({ files }) => {
							const [file] = files
							return file === undefined ? undefined : ImportDataMessage.PickedFile({ file })
						},
					}),
				}),
				result !== null &&
					(result.error === null
						? InlineNotice(h, {
								tone: result.failed.length === 0 ? "success" : "warning",
								text:
									`Added ${result.added}, already here ${result.skipped}` +
									(result.failed.length === 0 ? "." : `, failed: ${result.failed.join(", ")}.`),
							})
						: InlineNotice(h, { tone: "danger", text: result.error })),
			)
		},
	})
	.pipe(Component.provide(ImportFile.layer))
