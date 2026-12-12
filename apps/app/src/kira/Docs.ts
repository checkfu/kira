import { Api } from "@kira/board/Api"
import { BodyDigest, Doc, DocField, NewDoc } from "@kira/board/Docs"
import { Value } from "@kira/board/Sql"
import { Id } from "@kira/board/Values"
import { pipe, Effect, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { KiraClient, withClient, Failure, and, held, refreshed } from "./Client.ts"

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

export class CreateDoc extends Command.Service<CreateDoc>()("kira/CreateDoc", {
	args: { doc: NewDoc.mapFields(({ id: _, ...fields }) => fields) },
	success: Doc,
	error: Failure,
	invalidates: () => [Docs],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ doc }) =>
					Effect.flatMap(newId("doc"), (id) =>
						UiRpc.wrap(keyed((key) => client.DocCreate({ doc: { ...doc, id }, key }))),
					),
		),
	)
}

/** Renames a doc, moves it, sets its project, or archives it. */
export class EditDoc extends Command.Service<EditDoc>()("kira/EditDoc", {
	args: { id: Id, field: DocField, was: Value, to: Value },
	success: Doc,
	error: Failure,
	invalidates: ({ id }) => [Docs, DocGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.DocEdit({ id, field, was, to, key }))),
		),
	)
}

/** Saves a doc's text whole, against the digest of the text the writer has. */
export class SaveDoc extends Command.Service<SaveDoc>()("kira/SaveDoc", {
	args: { id: Id, was: BodyDigest, text: Schema.String },
	success: Doc,
	error: Failure,
	invalidates: ({ id }) => [DocGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, text }) =>
					UiRpc.wrap(keyed((key) => client.DocSave({ id, was, text, key }))),
		),
	)
}

/** A doc as the board has it now, read past what the screen holds: to take someone else's text. */
export class ReadDoc extends Command.Service<ReadDoc>()("kira/ReadDoc", {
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

/** Several docs with their text, in the order asked for: what a download of a doc and the docs inside it reads. */
export class ReadDocs extends Command.Service<ReadDocs>()("kira/ReadDocs", {
	args: { ids: Schema.Array(Id) },
	success: Schema.Array(Doc),
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ ids }) =>
					UiRpc.wrap(
						Effect.forEach(ids, (id) => Effect.map(client.DocGet({ id }), (got) => got.doc), {
							concurrency: 4,
						}),
					),
		),
	)
}

/** The text of one kept version of a doc. */
export class ReadDocVersion extends Command.Service<ReadDocVersion>()("kira/ReadDocVersion", {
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

/** This file's services, docs. */
export const DocsData = pipe(
	// read again by a refresh
	refreshed(Docs),
	and(refreshed(DocGet)),
	// the rest: commands
	and(held(CreateDoc)),
	and(held(EditDoc)),
	and(held(SaveDoc)),
	and(held(ReadDoc)),
	and(held(ReadDocs)),
	and(held(ReadDocVersion)),
)
