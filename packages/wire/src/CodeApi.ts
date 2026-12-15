import { Schema, SchemaTransformation } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"

/**
 * What the app asks Kira's server about Code, declared once: the server answers from this and the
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
/** The agent service is of a release from before what was asked. */
export class CodeHostOlder extends Schema.TaggedError<
	CodeHostOlder,
	{ readonly brand: unique symbol }
>()("CodeHostOlder", said, { httpApiStatus: 501 }) {}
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
	CodeHostOlder,
	CodeHostFailed,
	CodeFault,
] as const
export type CodeRefused = InstanceType<(typeof CodeRefused)[number]>

/** The models the agent service can run: sent as `{ models }`, as they have always been, and read as the list. */
export const ModelsListed = Schema.Struct({ models: Schema.Array(Schema.String) }).pipe(
	Schema.decodeTo(
		Schema.Array(Schema.String),
		SchemaTransformation.transform({
			decode: ({ models }) => models,
			encode: (models: ReadonlyArray<string>) => ({ models }),
		}),
	),
)

const CodeModelsGroup = HttpApiGroup.make("models").add(
	/** The models the host can run here; the first is the default. */
	HttpApiEndpoint.get("list", "/api/code/models", {
		success: ModelsListed,
		error: CodeRefused,
	}),
)

/** Everything the app asks Kira's server about Code that is declared here so far. */
export class CodeApi extends HttpApi.make("kira-code").add(CodeModelsGroup) {}
