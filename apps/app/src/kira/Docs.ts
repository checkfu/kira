import { Api } from "@kira/board/Api"
import { BodyDigest, BodyEdited, BodyOp, Doc, DocField, DocPlace, NewDoc } from "@kira/board/Docs"
import { Value } from "@kira/board/Sql"
import { Suggestion } from "@kira/board/Suggestions"
import { Id } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { bundled, insideOf } from "../DocDownload.ts"
import { markdownDoc } from "../DocImport.ts"
import { saveFile } from "../Download.ts"
import { TypedAhead } from "../doc/TypedAhead.ts"
import {
	KiraClient,
	withClient,
	Failure,
	together,
	held,
	madeOnce,
	refreshed,
	untilAnswered,
} from "./Client.ts"
import { InOrder } from "./InOrder.ts"
import { ReadWebPage } from "./PageTitles.ts"
import { failureText } from "./Selectors.ts"

/** Every doc, without its text: the tree the sidebar draws. */
export class Docs extends UiRpc.QueryService<Docs>()("kira/Docs", {
	group: Api,
	client: KiraClient,
	tag: "DocList",
	staleTime: "1 minute",
}) {}

export class DocGet extends UiRpc.QueryService<DocGet>()("kira/DocGet", {
	group: Api,
	client: KiraClient,
	tag: "DocGet",
	staleTime: "30 seconds",
}) {}

/**
 * Reads one doc again now: what the workspace's nudge asks of the pages on that doc, so text
 * someone else wrote shows without waiting for the pulse's paced reading of everything.
 */
export class RereadDoc extends AppCommand.Service<RereadDoc>()("kira/RereadDoc", {
	args: { id: Id },
}) {
	static readonly layer = this.toLayer(Effect.succeed((args) => DocGet.invalidate(args)))
}

export class CreateDoc extends AppCommand.Service<CreateDoc>()("kira/CreateDoc", {
	args: { doc: NewDoc.mapFields(({ id: _, ...fields }) => fields) },
	success: Doc,
	error: Failure,
	invalidates: () => [Docs],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ doc }) =>
					Effect.gen(function* () {
						// the keys typed from this press until the doc's page opens land in a field of their own
						// (a letter would be a shortcut, and the first words lost), and the page takes them
						const ahead = yield* Effect.service(TypedAhead)
						const catcher = ahead.begin()
						const id = yield* newId("doc")
						const made = yield* keyed((key) =>
							madeOnce(UiRpc.wrap(client.DocCreate({ doc: { ...doc, id }, key }))),
						).pipe(
							Effect.tapError(() => Effect.sync(() => ahead.drop(catcher))),
							Effect.onInterrupt(() => Effect.sync(() => ahead.drop(catcher))),
						)
						// only a doc's page takes the words: a drawing's hears its tools' keys, which a field
						// with the caret would keep from it
						if (made.kind === "doc") {
							ahead.hold(catcher, made.id)
						} else {
							ahead.drop(catcher)
						}
						return made
					}),
		),
	)
}

/** What importing markdown files made: the docs' ids in the order of the files, and the files left out, with why. */
export const Imported = Schema.Struct({
	ids: Schema.Array(Schema.String),
	failed: Schema.Array(Schema.Struct({ file: Schema.String, reason: Schema.String })),
})

/**
 * Makes a doc of each markdown file, in the order given: the first heading its title, the rest its
 * text (DocImport.ts). A file that can't be read, or that the board turns away, is named in the
 * answer and the others go on. With `project`, the docs are that project's.
 */
export class ImportMarkdown extends AppCommand.Service<ImportMarkdown>()("kira/ImportMarkdown", {
	args: {
		files: Schema.Array(Schema.instanceOf(File)),
		project: Schema.optional(Schema.String),
	},
	success: Imported,
	invalidates: () => [Docs],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ files, project }) =>
					Effect.gen(function* () {
						const ids: Array<string> = []
						const failed: Array<{ file: string; reason: string }> = []
						for (const file of files) {
							const read = yield* Effect.tryPromise({
								try: () => file.text(),
								catch: () => "It couldn't be read.",
							}).pipe(Effect.result)
							if (read._tag === "Failure") {
								failed.push({ file: file.name, reason: read.failure })
								continue
							}
							const { title, text } = markdownDoc(file.name, read.success)
							const id = yield* newId("doc")
							const made = yield* keyed((key) =>
								madeOnce(
									UiRpc.wrap(
										client.DocCreate({
											doc: { id, title, text, ...(project === undefined ? {} : { project }) },
											key,
										}),
									),
								),
							).pipe(Effect.result)
							if (made._tag === "Success") {
								ids.push(made.success.id)
							} else {
								failed.push({ file: file.name, reason: failureText(made.failure) })
							}
						}
						return { ids, failed }
					}),
		),
	)
}

/** Renames a doc, moves it, sets its project, or archives it. */
export class EditDoc extends AppCommand.Service<EditDoc>()("kira/EditDoc", {
	args: { id: Id, field: DocField, was: Value, to: Value },
	success: Doc,
	error: Failure,
	invalidates: ({ id }) => [Docs, DocGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, keyed) =>
					({ id, field, was, to }) =>
						keyed((key) => landing([id], client.DocEdit({ id, field, was, to, key }))),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/**
 * Makes a copy of a design file or a whiteboard: "<name> copy", in the same place, with what is
 * drawn on it. The new file's id is made here and sent with the call's key, so a call sent
 * again makes one copy.
 */
export class DuplicateFile extends AppCommand.Service<DuplicateFile>()("kira/DuplicateFile", {
	args: { id: Id },
	success: Doc,
	error: Failure,
	invalidates: () => [Docs],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ id }) =>
					Effect.gen(function* () {
						const copy = yield* newId("doc")
						return yield* UiRpc.wrap(keyed((key) => client.FileDuplicate({ id, copy, key })))
					}),
		),
	)
}

/**
 * Moves a doc from one place to another: under a doc, or to the top, in a project or in none.
 * The lists show it there at once.
 */
export class MoveDoc extends AppCommand.Service<MoveDoc>()("kira/MoveDoc", {
	args: { id: Id, from: DocPlace, to: DocPlace },
	success: Doc,
	error: Failure,
	optimistic: ({ id, to }) => [
		Docs.patchAll((docs) => docs.map((doc) => (doc.id === id ? { ...doc, ...to } : doc))),
	],
	// the docs inside it are in its project too: each one's page reads it again
	invalidates: () => [Docs, DocGet],
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, keyed) =>
					({ id, from, to }) =>
						keyed((key) => landing([id], client.DocMove({ id, from, to, key }))),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/** The title a new doc is made with, before its person names it. */
export { UNTITLED } from "@kira/board/Docs"

/** Removes a doc its maker opened and left untouched; the board keeps one anything was done in. */
export class DiscardDoc extends AppCommand.Service<DiscardDoc>()("kira/DiscardDoc", {
	args: { id: Id },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [Docs],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					UiRpc.wrap(keyed((key) => client.DocDiscard({ id, key }))),
		),
	)
}

/** Saves a doc's text whole, against the digest of the text the writer has. */
export class SaveDoc extends AppCommand.Service<SaveDoc>()("kira/SaveDoc", {
	args: {
		id: Id,
		was: BodyDigest,
		text: Schema.String,
		/** a version brought back, not more typing: its own line of history */
		back: Schema.optional(Schema.Boolean),
	},
	success: Doc,
	error: Failure,
	invalidates: ({ id }) => [DocGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, text, back }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.DocSave({ id, was, text, key, ...(back === true ? { back } : {}) }),
						),
					),
		),
	)
}

/**
 * Changes a doc's body by ops, from the edit count the page holds, and answers what the page
 * lacks; with no ops it only reads what others changed.
 */
export class EditDocBody extends AppCommand.Service<EditDocBody>()("kira/EditDocBody", {
	/** `opened`: the edit count this page first read the doc at */
	args: {
		id: Id,
		since: Schema.Int,
		opened: Schema.optional(Schema.Int),
		ops: Schema.Array(BodyOp),
	},
	success: BodyEdited,
	error: Failure,
	invalidates: ({ id, ops }) => (ops.length === 0 ? [] : [DocGet.entry({ id })]),
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, since, opened, ops }) =>
					UiRpc.wrap(
						ops.length === 0
							? client.DocBodyGet({ id, since })
							: keyed((key) =>
									// the same ops until the board answers for them: with its answer lost, words typed
									// on would go as a second change to words this page had moved itself, and be
									// taken for someone else's
									untilAnswered(
										UiRpc.wrap(
											client.DocBodyEdit({
												id,
												since,
												...(opened === undefined ? {} : { opened }),
												ops,
												key,
											}),
										),
									),
								),
					),
		),
	)
}

/** A doc as the board has it now, read past what the screen holds: to take someone else's text. */
export class ReadDoc extends AppCommand.Service<ReadDoc>()("kira/ReadDoc", {
	args: { id: Id },
	success: Doc,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id }) =>
					UiRpc.wrap(Effect.map(client.DocGet({ id }), (got) => got.doc)),
		),
	)
}

/**
 * Saves a doc as one markdown file: the text given (what the page holds now), then every doc
 * inside it, read here, each under its title.
 */
export class DownloadDoc extends AppCommand.Service<DownloadDoc>()("kira/DownloadDoc", {
	args: { id: Id, name: Schema.String, text: Schema.String },
	success: Schema.Void,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, name, text }) =>
					UiRpc.wrap(
						Effect.gen(function* () {
							// a list of every doc leaves out those on a table's rows
							const { row = null } = yield* client.DocGet({ id })
							const inside = insideOf(
								yield* client.DocList({ filter: row === null ? {} : { row } }),
								id,
							)
							const read = yield* Effect.forEach(
								inside,
								(doc) => Effect.map(client.DocGet({ id: doc.id }), (got) => got.doc),
								{ concurrency: 4 },
							)
							const parts = inside.flatMap((doc, index) => {
								const found = read[index]
								return found === undefined
									? []
									: [{ title: found.title, depth: doc.depth, text: found.text }]
							})
							yield* saveFile(name, "text/markdown", bundled(text, parts))
						}),
					),
		),
	)
}

/** The latest edits of a doc's text: who, what each added and took out, what undid it. */
export class DocEditsOf extends UiRpc.QueryService<DocEditsOf>()("kira/DocEdits", {
	group: Api,
	client: KiraClient,
	tag: "DocEdits",
	staleTime: "30 seconds",
}) {}

/** Where a doc is linked from: the issues, docs and messages that link to it. */
export class DocMentionsOf extends UiRpc.QueryService<DocMentionsOf>()("kira/DocMentionedIn", {
	group: Api,
	client: KiraClient,
	tag: "DocMentionedIn",
	staleTime: "1 minute",
}) {}

/** The text of one kept version of a doc. */
export class ReadDocVersion extends AppCommand.Service<ReadDocVersion>()("kira/ReadDocVersion", {
	args: { id: Id, digest: BodyDigest },
	success: Schema.String,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, digest }) =>
					UiRpc.wrap(Effect.map(client.DocVersionGet({ id, digest }), (got) => got.text)),
		),
	)
}

/** What was suggested for a doc, with each hunk and how it was decided. */
export class DocSuggestions extends UiRpc.QueryService<DocSuggestions>()("kira/DocSuggestions", {
	group: Api,
	client: KiraClient,
	tag: "DocSuggestions",
	staleTime: "30 seconds",
}) {}

/** Takes one hunk of a suggestion into the doc, as the person's own edit. */
export class AcceptHunk extends AppCommand.Service<AcceptHunk>()("kira/AcceptHunk", {
	args: {
		doc: Id,
		suggestion: Schema.String,
		i: Schema.Int,
		/** over a block that no longer reads as it did when suggested */
		force: Schema.Boolean,
	},
	success: Suggestion,
	error: Failure,
	invalidates: ({ doc }) => [DocSuggestions.entry({ doc }), DocGet.entry({ id: doc })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ suggestion, i, force }) =>
					UiRpc.wrap(keyed((key) => client.HunkAccept({ suggestion, i, force, key }))),
		),
	)
}

/** Turns one hunk of a suggestion down. */
export class RejectHunk extends UiRpc.CommandService<RejectHunk>()("kira/RejectHunk", {
	group: Api,
	client: KiraClient,
	tag: "HunkReject",
	args: { doc: Id, suggestion: Schema.String, i: Schema.Int },
	request: ({ suggestion, i }) => ({ payload: { suggestion, i } }),
	invalidates: ({ doc }) => [DocSuggestions.entry({ doc })],
}) {}

/** This file's services, docs. */
export const DocsData = together(
	// read again by a refresh
	refreshed(Docs, "DocList"),
	refreshed(DocGet, "DocGet"),
	refreshed(DocEditsOf, "DocEdits"),
	refreshed(DocMentionsOf, "DocMentionedIn"),
	refreshed(DocSuggestions, "DocSuggestions"),
	// the rest: commands
	held(RereadDoc),
	held(CreateDoc),
	held(ImportMarkdown),
	held(EditDoc),
	held(DuplicateFile),
	held(ReadWebPage),
	held(MoveDoc),
	held(DiscardDoc),
	held(SaveDoc),
	held(EditDocBody),
	held(ReadDoc),
	held(DownloadDoc),
	held(ReadDocVersion),
	held(AcceptHunk),
	held(RejectHunk),
)
