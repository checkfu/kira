import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import type { RpcClientError } from "effect/rpc"
import { NewProject } from "@kira/board/Projects"
import { Refused } from "@kira/board/Refused"
import { ImportedIssue } from "@kira/board/Issues"
import { AppCommand } from "./AppCommand.ts"
import { KiraClient } from "./Kira.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { FileField } from "./ui/uicontext/components/upload/FileField.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

// Import: bring another Kira's projects and issues into this one, from its export file. Each
// project and issue goes over the RPC on its own, oldest issue first, so each keeps its number.
// Sending the same file again adds nothing: a project or issue already here is skipped.

const Export = Schema.Struct({
	projects: Schema.Array(NewProject),
	issues: Schema.Array(ImportedIssue),
})

export const Imported = Schema.TaggedStruct("Imported", {
	added: Schema.Int,
	skipped: Schema.Int,
	failed: Schema.Array(Schema.String),
	error: Schema.NullOr(Schema.String),
})

const NOT_AN_EXPORT = "This isn't a Kira export: it needs projects and issues."
const UNREACHABLE = "Couldn't reach the workspace. Try again."

/** What became of one row: added, already here, or refused with the board's reason. */
type Outcome = "added" | "skipped" | { readonly failed: string }

const outcomeOf = <A>(
	sent: Effect.Effect<A, Refused | RpcClientError.RpcClientError>,
	added: (answer: A) => boolean,
	what: string,
	/** a project already here answers IdTaken: importing twice skips it */
	takenIsHere: boolean,
): Effect.Effect<Outcome, string> =>
	sent.pipe(
		Effect.map((answer): Outcome => (added(answer) ? "added" : "skipped")),
		Effect.catch((error) =>
			Schema.is(Refused)(error)
				? Effect.succeed<Outcome>(
						takenIsHere && error.tag === "IdTaken"
							? "skipped"
							: { failed: `${what}: ${error.message}` },
					)
				: Effect.fail(UNREACHABLE),
		),
	)

/** Sends an export file's projects, then its issues, one at a time. */
export class ImportFile extends AppCommand.Service<ImportFile>()("kira/ImportFile", {
	args: { file: Schema.instanceOf(File) },
	success: Imported,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(KiraClient),
			(client) =>
				({ file }) =>
					Effect.gen(function* () {
						const text = yield* Effect.tryPromise({
							try: () => file.text(),
							catch: () => "Couldn't read the file.",
						})
						const parsed = yield* Effect.mapError(
							Schema.decodeEffect(Schema.fromJsonString(Export))(text),
							() => NOT_AN_EXPORT,
						)
						const outcomes: Array<Outcome> = []
						// projects first, so every issue finds its project
						for (const project of parsed.projects) {
							outcomes.push(
								yield* outcomeOf(
									client.ProjectCreate({ project, key: `import:${project.id}` }),
									() => true,
									`project ${project.title}`,
									true,
								),
							)
						}
						for (const issue of parsed.issues.toSorted(
							(a, b) => (a.number ?? 0) - (b.number ?? 0) || a.filedAt - b.filedAt,
						)) {
							outcomes.push(
								yield* outcomeOf(
									client.IssueImport({ issue, key: `import:${issue.id}` }),
									({ added }) => added,
									`issue ${issue.number}`,
									false,
								),
							)
						}
						return Imported.make({
							added: outcomes.filter((o) => o === "added").length,
							skipped: outcomes.filter((o) => o === "skipped").length,
							failed: outcomes.flatMap((o) => (typeof o === "string" ? [] : [o.failed])),
							error: null,
						})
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
	heading: { margin: 0, fontSize: font.sm, fontWeight: 600 },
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
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, busy: false }),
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
				h.h3.attrs(sx(styles.heading)).children("From a Kira export"),
				h.p
					.attrs(sx(styles.hint))
					.children(
						"Projects keep their ids and issues keep their numbers, authors and dates. Sending the same file again adds nothing.",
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
