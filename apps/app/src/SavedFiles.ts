import { FileSaved, FileVersion } from "@kira/board/MachineWords"
import { CodeApi } from "@kira/wire/CodeApi"
import { Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClientError } from "effect/http-api"
import { Query, UiHttpApi } from "effect/ui"
import { AppCommand } from "./AppCommand.ts"
import { BotClient } from "./BotClient.ts"
import { CodeClient } from "./CodeClient.ts"
import { call } from "./CodeRun.ts"

// What is read of the files the agents' host saved, or a session's machine has. Apart from the panel
// that shows them (CodeFiles.ts): every visit loads the reads, and only one that opens it loads that.

/**
 * Whose files: a coding session's as the agents' host saved them, its on its person's own machine as
 * they are now, or those of a person's conversation with a bot.
 */
export const SavedKind = Schema.Literals(["code", "machine", "bot"])
export type SavedKind = typeof SavedKind.Type

/**
 * What the agents' host can answer, as its release says: a page offers Files only where they can be
 * read. Not known yet, or not answered, is not offered; asked again now and then, so they appear by
 * themselves once the host is upgraded.
 */
export class HostOffers extends UiHttpApi.QueryService<HostOffers>()("kira/HostOffers", {
	api: CodeApi,
	client: CodeClient,
	group: "host",
	endpoint: "offers",
	staleTime: "5 minutes",
}) {}

// Both kinds are read through the contract of the server that answers for them: a session's files
// through `CodeApi`, a bot's conversation's through `BotApi`, which declare the same answers.
const folderSchemas = UiHttpApi.schemas({ api: CodeApi, group: "saved", endpoint: "folder" })
const fileSchemas = UiHttpApi.schemas({ api: CodeApi, group: "saved", endpoint: "file" })
const searchSchemas = UiHttpApi.schemas({ api: CodeApi, group: "saved", endpoint: "search" })

/** Each completed turn can replace the files even while the same path stays open. */
const source = { kind: SavedKind, id: Schema.String, rests: Schema.optional(Schema.Int) }

/** One page of a folder of a session's saved files. */
export class FolderOf extends Query.Service<FolderOf>()("kira/FolderOf", {
	args: {
		...source,
		path: Schema.String,
		page: Schema.NullOr(Schema.String),
	},
	success: folderSchemas.success,
	error: folderSchemas.error,
	// what is saved changes when a command ends: a short while is fresh enough to browse
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const code = yield* CodeClient
			const bot = yield* BotClient
			return ({ kind, id, path, page }) => {
				const asked = { params: { id }, query: page === null ? { path } : { path, page } }
				return HttpApiClientError.wrap(
					kind === "bot" ? bot.saved.folder(asked) : code.saved.folder(asked),
				)
			}
		}),
	)
}

/** One file of a session's saved files, to read. */
export class FileOf extends Query.Service<FileOf>()("kira/FileOf", {
	args: { ...source, path: Schema.String },
	success: fileSchemas.success,
	error: fileSchemas.error,
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const code = yield* CodeClient
			const bot = yield* BotClient
			return ({ kind, id, path }) => {
				const asked = { params: { id }, query: { path } }
				return HttpApiClientError.wrap(
					kind === "bot" ? bot.saved.file(asked) : code.saved.file(asked),
				)
			}
		}),
	)
}

/** The lines of a session's saved files that hold some text. */
export class FoundIn extends Query.Service<FoundIn>()("kira/FoundIn", {
	args: { ...source, query: Schema.String },
	success: searchSchemas.success,
	error: searchSchemas.error,
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const code = yield* CodeClient
			const bot = yield* BotClient
			return ({ kind, id, query }) => {
				const asked = { params: { id }, query: { query } }
				return HttpApiClientError.wrap(
					kind === "bot" ? bot.saved.search(asked) : code.saved.search(asked),
				)
			}
		}),
	)
}

export const fileReads = [FileOf, FolderOf, FoundIn] as const

/**
 * Saves a file its person changed, over the version they began from: where that is not what is there
 * any more, nothing is written and the answer is what is.
 */
export class SaveFile extends AppCommand.Service<SaveFile>()("kira/SaveFile", {
	args: { id: Schema.String, path: Schema.String, was: FileVersion, text: Schema.String },
	success: FileSaved,
	error: Schema.String,
	invalidates: () => fileReads,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, path, was, text }) =>
					call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/files/content`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ path, was, text }),
						),
						FileSaved,
					),
		),
	)
}

/** What the Files panel asks, wired once with the app's other Code services. */
export const CodeFilesReads = Layer.mergeAll(
	HostOffers.layer.pipe(Layer.provide(CodeClient.layer)),
	FolderOf.layer.pipe(Layer.provide([CodeClient.layer, BotClient.layer])),
	FileOf.layer.pipe(Layer.provide([CodeClient.layer, BotClient.layer])),
	FoundIn.layer.pipe(Layer.provide([CodeClient.layer, BotClient.layer])),
	SaveFile.layer,
)
