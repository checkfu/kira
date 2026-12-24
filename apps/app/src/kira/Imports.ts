import { Cells } from "@kira/board/DataTables"
import { Api } from "@kira/board/Api"
import type { Import } from "@kira/board/Imports"
import { Id } from "@kira/board/Values"
import { Effect, Option, Redacted, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { bytesOf, makeUpload } from "./Messages.ts"
import { KiraClient, withClient, Failure, Settled, together, held, refreshed } from "./Client.ts"
import { RowsOf } from "./Tables.ts"

/** How often a page showing the imports reads them again while one can still move. */
const WATCH = "3 seconds"

/** Whether an import can still move: started, and not yet ended. */
export const isOpenImport = (each: Import) => each.state === "uploaded" || each.state === "running"

/**
 * Every import, newest first. People only. A running import's progress moves no pulse, so they are
 * read again while one runs; by the last list that was read, so one read that failed does not end it.
 */
export class ImportsOf extends UiRpc.QueryService<ImportsOf>()("kira/Imports", {
	group: Api,
	client: KiraClient,
	tag: "ImportList",
	staleTime: "0 seconds",
	refetchInterval: (result) =>
		Option.exists(AsyncResult.value(result), (imports) => imports.some(isOpenImport))
			? WATCH
			: undefined,
}) {}

/**
 * Starts an import from the tracker with the person's key. The key goes in
 * its own request, never in an RPC, and the board keeps it only while the
 * import runs. Answers with the board's words when it refuses.
 */
export class StartImport extends AppCommand.Service<StartImport>()("kira/StartImport", {
	args: {
		key: Schema.Redacted(Schema.String),
		/** where it reads from: another tracker (the default), or GitHub's issues */
		source: Schema.optional(Schema.Literals(["tracker", "github"])),
		/** for GitHub: the project its issues go into, if one was picked */
		project: Schema.optional(Schema.String),
	},
	success: Settled,
	invalidates: () => [ImportsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const random = yield* SecureRandom.SecureRandom
			const http = yield* HttpClient.HttpClient
			return ({ key, source, project }) =>
				Effect.gen(function* () {
					const id = (yield* random.uuidV4()).replaceAll("-", "")
					const answer = yield* http.execute(
						HttpClientRequest.post("/api/imports/start").pipe(
							HttpClientRequest.bodyJsonUnsafe({
								id,
								source: source ?? "tracker",
								key: Redacted.value(key).trim(),
								...(project === undefined ? {} : { target: project }),
							}),
						),
					)
					if (answer.status < 300) {
						return { error: null }
					}
					const words = yield* Effect.orElseSucceed(answer.text, () => "")
					return {
						error: words.length > 0 && words.length < 200 ? words : "That import couldn't start.",
					}
				}).pipe(Effect.orElseSucceed(() => ({ error: "Couldn't reach the workspace. Try again." })))
		}),
	)
}

/**
 * Starts an import from a docs export (.zip): the file goes up as the person's own upload, then
 * the import starts reading it, holding the upload while it runs. Answers with the board's
 * words when it refuses.
 */
export class StartExportImport extends AppCommand.Service<StartExportImport>()(
	"kira/StartExportImport",
	{
		args: {
			file: Schema.instanceOf(File),
			/** what kind of export: a docs export (the default), or a chat export */
			source: Schema.optional(Schema.Literals(["workspace", "chat"])),
		},
		success: Settled,
		invalidates: () => [ImportsOf],
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const random = yield* SecureRandom.SecureRandom
			const http = yield* HttpClient.HttpClient
			const upload = yield* makeUpload
			return ({ file, source }) =>
				Effect.gen(function* () {
					const bytes = yield* bytesOf(file)
					const key = yield* upload(file.name, file.type || "application/zip", bytes)
					const id = (yield* random.uuidV4()).replaceAll("-", "")
					const answer = yield* http.execute(
						HttpClientRequest.post("/api/imports/start").pipe(
							HttpClientRequest.bodyJsonUnsafe({ id, source: source ?? "workspace", key }),
						),
					)
					if (answer.status < 300) {
						return { error: null }
					}
					const words = yield* Effect.orElseSucceed(answer.text, () => "")
					return {
						error: words.length > 0 && words.length < 200 ? words : "That import couldn't start.",
					}
				}).pipe(
					Effect.catchTag("Refused", (refused) => Effect.succeed({ error: refused.message })),
					Effect.orElseSucceed(() => ({ error: "Couldn't reach the workspace. Try again." })),
				)
		}),
	)
}

/**
 * Brings rows into a table: they go up as the person's own upload, a JSON list of cells, and an
 * import writes them a thousand at a time. The workspace checks every row first and refuses the
 * whole lot naming the first bad one. Answers with its words when it refuses.
 */
export class StartRowsImport extends AppCommand.Service<StartRowsImport>()("kira/StartRowsImport", {
	args: {
		table: Schema.String,
		rows: Schema.Array(Cells),
		/** the name of this import, from an earlier try of these same rows that got no good answer */
		once: Schema.optional(Schema.String),
	},
	/**
	 * `id`: the import, whose rows an undo can take back; null when it did not begin. `attempt`: the
	 * name this try went under, to give again with the same rows: the workspace starts one name once
	 */
	success: Schema.Struct({
		error: Schema.NullOr(Schema.String),
		id: Schema.NullOr(Schema.String),
		attempt: Schema.String,
	}),
	invalidates: () => [ImportsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const random = yield* SecureRandom.SecureRandom
			const http = yield* HttpClient.HttpClient
			const upload = yield* makeUpload
			const started = (table: string, rows: ReadonlyArray<Cells>, id: string) =>
				Effect.gen(function* () {
					const bytes = new TextEncoder().encode(JSON.stringify(rows))
					const key = yield* upload("rows.json", "application/json", bytes.buffer)
					const answer = yield* http.execute(
						HttpClientRequest.post("/api/imports/start").pipe(
							HttpClientRequest.bodyJsonUnsafe({ id, source: "table-rows", key, target: table }),
						),
					)
					if (answer.status < 300) {
						return { error: null, id, attempt: id }
					}
					const words = yield* Effect.orElseSucceed(answer.text, () => "")
					return {
						error: words.length > 0 && words.length < 300 ? words : "Those rows couldn't go in.",
						id: null,
						attempt: id,
					}
				}).pipe(
					Effect.catchTag("Refused", (refused) =>
						Effect.succeed({ error: refused.message, id: null, attempt: id }),
					),
					Effect.orElseSucceed(() => ({
						error: "Couldn't reach the workspace. Try again.",
						id: null,
						attempt: id,
					})),
				)
			return ({ table, rows, once }) =>
				Effect.gen(function* () {
					const id = once ?? (yield* random.uuidV4()).replaceAll("-", "")
					return yield* started(table, rows, id)
				})
		}),
	)
}

/**
 * Takes back what a rows import brought in: it is stopped, so no more come, then each row it
 * wrote that still stands is put back as one group. A row someone changed since is left as it is,
 * and counted.
 */
export class UndoRowsImport extends AppCommand.Service<UndoRowsImport>()("kira/UndoRowsImport", {
	args: { table: Id, id: Id },
	success: Schema.Struct({ undone: Schema.Int, left: Schema.Int }),
	error: Failure,
	invalidates: ({ table }) => [RowsOf.entry({ table }), ImportsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, table }) =>
					Effect.gen(function* () {
						yield* UiRpc.wrap(
							client.ImportStop({ id }).pipe(
								Effect.catch((error) =>
									Effect.gen(function* () {
										const imports = yield* client.ImportList()
										const found = imports.find((each) => each.id === id && each.target === table)
										if (found === undefined || isOpenImport(found)) {
											return yield* error
										}
										return found
									}),
								),
							),
						)
						const run = yield* UiRpc.wrap(
							keyed((key) => client.GroupUndo({ action: { rows: id }, key })),
						)
						return { undone: run.undone, left: run.left }
					}),
		),
	)
}

/** Says who is who and which private parts come too: then the import runs. */
export class ConfirmImport extends UiRpc.CommandService<ConfirmImport>()("kira/ConfirmImport", {
	group: Api,
	client: KiraClient,
	tag: "ImportConfirm",
	invalidates: () => [ImportsOf],
}) {}

/** Stops an import at its next step; what it brought in stays. */
export class StopImport extends UiRpc.CommandService<StopImport>()("kira/StopImport", {
	group: Api,
	client: KiraClient,
	tag: "ImportStop",
	invalidates: () => [ImportsOf],
}) {}

/** This file's services, imports from another tracker. */
export const ImportsData = together(
	// read again by a refresh
	refreshed(ImportsOf, "ImportList"),
	// the rest: commands
	held(StartRowsImport),
	held(UndoRowsImport),
	held(StartImport),
	held(StartExportImport),
	held(ConfirmImport),
	held(StopImport),
)
