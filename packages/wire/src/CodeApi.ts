import { Effect, Schema, SchemaTransformation } from "effect"
import { FilesBackOffer } from "@kira/board/FilesBack"
import { SentFiles } from "@kira/board/SentWith"
import { FormShown } from "@kira/board/ServerForms"
import { FileRead, FilesFound, FolderRead, SessionWork } from "@kira/board/MachineWords"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"

/**
 * What the app asks kira's server about Code, declared once: the server answers from this and the
 * app calls through it (UIX-11), so neither writes the other's shapes again. A call moves here
 * when its screen does; the paths, methods and bodies are the ones the app has always used.
 */

const said = { error: Schema.String }

/** The caller named no member, or no longer is one. */
export class CodeSignedOut extends Schema.TaggedError<
	CodeSignedOut,
	{ readonly brand: unique symbol }
>()("CodeSignedOut", said, { httpApiStatus: 401 }) {}
/** Not the caller's to ask. */
export class CodeNotAllowed extends Schema.TaggedError<
	CodeNotAllowed,
	{ readonly brand: unique symbol }
>()("CodeNotAllowed", said, { httpApiStatus: 403 }) {}
/** There is no such thing, or no such member any more. */
export class CodeNotFound extends Schema.TaggedError<
	CodeNotFound,
	{ readonly brand: unique symbol }
>()("CodeNotFound", said, { httpApiStatus: 404 }) {}
/** What was asked could not be taken as it is: a path not from the top, a search for nothing. */
export class CodeBadInput extends Schema.TaggedError<
	CodeBadInput,
	{ readonly brand: unique symbol }
>()("CodeBadInput", said, { httpApiStatus: 400 }) {}
/** It does not fit how things stand: the session is on a machine, which says what it changed itself. */
export class CodeConflict extends Schema.TaggedError<
	CodeConflict,
	{ readonly brand: unique symbol }
>()("CodeConflict", said, { httpApiStatus: 409 }) {}
/** The agent service is of a release from before what was asked. */
export class CodeHostOlder extends Schema.TaggedError<
	CodeHostOlder,
	{ readonly brand: unique symbol }
>()("CodeHostOlder", said, { httpApiStatus: 501 }) {}
/** This workspace has no agent service: what is missing and what to set, as the server words it. */
export class CodeNoHost extends Schema.TaggedError<CodeNoHost, { readonly brand: unique symbol }>()(
	"CodeNoHost",
	said,
	{ httpApiStatus: 503 },
) {}
/** The agent service could not answer, and said why. */
export class CodeHostFailed extends Schema.TaggedError<
	CodeHostFailed,
	{ readonly brand: unique symbol }
>()("CodeHostFailed", said, { httpApiStatus: 502 }) {}

/** A fault of ours: what went wrong is in the log, and the caller is told nothing of it. */
export class CodeFault extends Schema.TaggedError<CodeFault, { readonly brand: unique symbol }>()(
	"CodeFault",
	said,
	{ httpApiStatus: 500 },
) {}

/** Every way a call that reads from the agent service is refused, each with the status it has always had. */
export const CodeRefused = [
	CodeSignedOut,
	CodeNotAllowed,
	CodeNotFound,
	CodeBadInput,
	CodeConflict,
	CodeHostOlder,
	CodeNoHost,
	CodeHostFailed,
	CodeFault,
] as const
export type CodeRefused = InstanceType<(typeof CodeRefused)[number]>

/** A list as an answer carries it: a kira built before the list says nothing, and none is listed. */
export const listOf = <S extends Schema.Top>(item: S) =>
	Schema.Array(item).pipe(Schema.withDecodingDefaultKey(Effect.succeed([])))

/** The models the agent service can run: sent as `{ models }`, as they have always been, and read as the list. */
const ModelsListed = Schema.Struct({ models: listOf(Schema.String) }).pipe(
	Schema.decodeTo(
		Schema.Array(Schema.String),
		SchemaTransformation.transform({
			decode: ({ models }) => models,
			encode: (models: ReadonlyArray<string>) => ({ models }),
		}),
	),
)

/** Something of the host's a project may pick: its id and its name, nothing of what it holds. */
export const HostThing = Schema.Struct({ id: Schema.String, name: Schema.String })
export type HostThing = typeof HostThing.Type

/** The host's environments, sent as `{ environments }` and read as the list. */
const EnvironmentsListed = Schema.Struct({ environments: listOf(HostThing) }).pipe(
	Schema.decodeTo(
		Schema.Array(HostThing),
		SchemaTransformation.transform({
			decode: ({ environments }) => environments,
			encode: (environments: ReadonlyArray<HostThing>) => ({ environments }),
		}),
	),
)
/** The host's vaults, sent as `{ vaults }` and read as the list. */
const VaultsListed = Schema.Struct({ vaults: listOf(HostThing) }).pipe(
	Schema.decodeTo(
		Schema.Array(HostThing),
		SchemaTransformation.transform({
			decode: ({ vaults }) => vaults,
			encode: (vaults: ReadonlyArray<HostThing>) => ({ vaults }),
		}),
	),
)

/** What the agents' host can answer, as its release says. Not said by a kira built before it: none offered. */
const HostOffered = Schema.Struct({
	savedFiles: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})

/** A tool call a session's turn stopped to ask a yes for: the host's id for it, the tool, its input as text. */
export const CodeAsk = Schema.Struct({
	id: Schema.String,
	tool: Schema.String,
	input: Schema.String,
	/** the connected server the tool belongs to, by the agent's name for it, when it is one's */
	server: Schema.optional(Schema.String),
	/** the form a connected server asks to have filled in, where that is what waits */
	form: Schema.optional(FormShown),
})
export type CodeAsk = typeof CodeAsk.Type

/** What a session's turn waits on a yes for, whose session it is, and whether the reader answers. */
export const AsksListed = Schema.Struct({
	asks: listOf(CodeAsk),
	owner: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	answerable: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})

/** Whether a session may be forked on its host, sent as `{ offered }` and read as that. A kira built before it offers none. */
const ForkOfferedAnswer = Schema.Struct({
	offered: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
}).pipe(
	Schema.decodeTo(
		Schema.Boolean,
		SchemaTransformation.transform({
			decode: ({ offered }) => offered,
			encode: (offered: boolean) => ({ offered }),
		}),
	),
)

/** One message waiting, as the server lists it. */
export const WaitingOne = Schema.Struct({
	id: Schema.String,
	text: Schema.String,
	at: Schema.Int,
	state: Schema.Literals(["Waiting", "Offline", "Sending"]),
	sendingAt: Schema.NullOr(Schema.Int),
	/** why none of them can go now, the same on each: its machine needs something done first */
	note: Schema.optionalKey(Schema.String),
	/** why this one is its person's to send, where that is not its machine */
	why: Schema.optionalKey(Schema.String),
	/** the files its person sent with it */
	files: Schema.optionalKey(SentFiles),
	/** the agent that wrote it, by its name; left out for its person's own words */
	from: Schema.optionalKey(Schema.String),
})
export type WaitingOne = typeof WaitingOne.Type

/** What waits for an agent, sent as `{ waiting }` and read as the list. */
export const WaitingListed = Schema.Struct({ waiting: listOf(WaitingOne) }).pipe(
	Schema.decodeTo(
		Schema.Array(WaitingOne),
		SchemaTransformation.transform({
			decode: ({ waiting }) => waiting,
			encode: (waiting: ReadonlyArray<WaitingOne>) => ({ waiting }),
		}),
	),
)

/** What a session's id looks like: one that does not is not Code's path. */
export const CodeSessionId = Schema.String.check(Schema.isPattern(/^code_[0-9a-z_]{1,190}$/u))

const CodeModelsGroup = HttpApiGroup.make("models").add(
	/** The models the host can run here; the first is the default. */
	HttpApiEndpoint.get("list", "/api/code/models", {
		success: ModelsListed,
		error: CodeRefused,
	}),
	/** The models that can take over from one, on the same key; from the default where none is named. */
	HttpApiEndpoint.get("backups", "/api/code/models/backups", {
		query: { model: Schema.optional(Schema.String) },
		success: ModelsListed,
		error: CodeRefused,
	}),
)

const CodeHostGroup = HttpApiGroup.make("host").add(
	/** What a project may pick, for members: ids and names, read from the host each time. */
	HttpApiEndpoint.get("environments", "/api/code/environments", {
		success: EnvironmentsListed,
		error: CodeRefused,
	}),
	HttpApiEndpoint.get("vaults", "/api/code/vaults", {
		success: VaultsListed,
		error: CodeRefused,
	}),
	/** What a page may offer: a screen the host's release can't fill is not shown, and is once it can. */
	HttpApiEndpoint.get("offers", "/api/code/offers", {
		success: HostOffered,
		error: CodeRefused,
	}),
)

const CodeSessionGroup = HttpApiGroup.make("session").add(
	/** What a session on the agents' host changed in its workspace: each file once, read from the host now, kept nowhere. */
	HttpApiEndpoint.get("work", "/api/code/sessions/:id/work", {
		params: { id: CodeSessionId },
		success: SessionWork,
		error: CodeRefused,
	}),
	/** What was written while its agent worked and has not been read yet. */
	HttpApiEndpoint.get("waiting", "/api/code/sessions/:id/waiting", {
		params: { id: CodeSessionId },
		success: WaitingListed,
		error: CodeRefused,
	}),
	/** What a session's turn waits on a yes for. */
	HttpApiEndpoint.get("asks", "/api/code/sessions/:id/asks", {
		params: { id: CodeSessionId },
		success: AsksListed,
		error: CodeRefused,
	}),
	/** The models a session on the host can go over to while it goes: those its provider's key pays for. */
	HttpApiEndpoint.get("models", "/api/code/sessions/:id/models", {
		params: { id: CodeSessionId },
		success: ModelsListed,
		error: CodeRefused,
	}),
	/** Whether its owner may fork it on its host. */
	HttpApiEndpoint.get("forkOffered", "/api/code/sessions/:id/fork", {
		params: { id: CodeSessionId },
		success: ForkOfferedAnswer,
		error: CodeRefused,
	}),
	/** What putting its files back to before a turn would change, for its owner. */
	HttpApiEndpoint.get("filesBack", "/api/code/sessions/:id/files-back", {
		params: { id: CodeSessionId },
		query: { turn: Schema.FiniteFromString },
		success: FilesBackOffer,
		error: CodeRefused,
	}),
)

/** What a page asks of a folder of saved files, and of the one it opens: the same for a session's and a bot's chat's. */
export const SavedFolderQuery = {
	path: Schema.optional(Schema.String),
	page: Schema.optional(Schema.String),
}
export const SavedFileQuery = { path: Schema.optional(Schema.String) }
export const SavedSearchQuery = {
	query: Schema.optional(Schema.String),
	path: Schema.optional(Schema.String),
}

const CodeSavedGroup = HttpApiGroup.make("saved").add(
	/** A folder of what a session on the host last saved, a page at a time. */
	HttpApiEndpoint.get("folder", "/api/code/sessions/:id/files", {
		params: { id: CodeSessionId },
		query: SavedFolderQuery,
		success: FolderRead,
		error: CodeRefused,
	}),
	/** One of those files, to read. */
	HttpApiEndpoint.get("file", "/api/code/sessions/:id/files/content", {
		params: { id: CodeSessionId },
		query: SavedFileQuery,
		success: FileRead,
		error: CodeRefused,
	}),
	/** The lines of them that hold some text. */
	HttpApiEndpoint.get("search", "/api/code/sessions/:id/files/search", {
		params: { id: CodeSessionId },
		query: SavedSearchQuery,
		success: FilesFound,
		error: CodeRefused,
	}),
)

/** Everything the app asks kira's server about Code that is declared here so far. */
export class CodeApi extends HttpApi.make("kira-code")
	.add(CodeModelsGroup)
	.add(CodeHostGroup)
	.add(CodeSessionGroup)
	.add(CodeSavedGroup) {}
