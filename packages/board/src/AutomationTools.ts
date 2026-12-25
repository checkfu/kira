import { Schema } from "effect"
import type { Connection } from "./Connections.ts"
import { isRecord } from "./JsonValues.ts"

// A tool step calls one tool of a connected app. The graph cannot name the credential that signs
// the call: the host knows it, and kira keeps no copy of its id. So the node carries placeholders
// the runner replaces as it sends, by asking the host which credential in the bot's vault is for
// the connection's server.

type Json = Schema.Json

/** What stands for a connection's server in a tool node's target: this and the connection's id. */
const TOOL_SERVER_AT = "kira-tool-server:"
/** What stands for the bot's vault, and for the credential in it, until the runner puts them in. */
export const TOOL_VAULT_AT = "kira-tool-vault"
export const TOOL_CREDENTIAL_AT = "kira-tool-credential"

/** The placeholder for a connection's server. */
export const toolServerAt = (connection: string) => `${TOOL_SERVER_AT}${connection}`

/** The connection a placeholder names, when it is one. */
export const connectionAtOf = (text: unknown): string | undefined =>
	typeof text === "string" && text.startsWith(TOOL_SERVER_AT)
		? text.slice(TOOL_SERVER_AT.length)
		: undefined
/**
 * One operation of an API app: what a step names, and what its fields and policy start from. This
 * is the operation as the agent service's openapi target takes it — the shape a tool step's action
 * keeps as its snapshot — so its method is lowercase, and its name, path, parameters and input
 * schema are the target's own. A draft whose snapshot does not read as one is refused at save,
 * not at the host.
 */
export const ApiOperation = Schema.Struct({
	/** a letter or underscore, then letters, digits and underscores, at most 64 */
	name: Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u)),
	description: Schema.String.check(Schema.isMaxLength(1024)),
	method: Schema.Literals(["get", "put", "post", "delete", "options", "head", "patch"]),
	/** a path starting with a slash, without a query or fragment, at most 2048 */
	path: Schema.String.check(Schema.isPattern(/^\/[^?#]{0,2047}$/u)),
	parameters: Schema.Array(
		Schema.Struct({
			name: Schema.String,
			in: Schema.Literals(["path", "query", "header"]),
			required: Schema.Boolean,
			style: Schema.Literals([
				"simple",
				"form",
				"spaceDelimited",
				"pipeDelimited",
				"deepObject",
				"json",
			]),
			explode: Schema.Boolean,
		}),
	).check(Schema.isMaxLength(64)),
	/** the JSON schema a step's fields are drawn from */
	input_schema: Schema.Json,
	/** what a call does: the method decides, and what the document says can only make it stricter */
	effect: Schema.Literals(["read", "write", "destructive"]),
})
export type ApiOperation = typeof ApiOperation.Type

/** One action a tool step names: an MCP tool of the connection with its schema, or an operation of its API. */
export const ToolAction = Schema.Union([
	Schema.TaggedStruct("Mcp", { tool: Schema.String, inputSchema: Schema.Json }),
	Schema.TaggedStruct("Api", { operation: Schema.Json }),
])
export type ToolAction = typeof ToolAction.Type

/** A step that calls one, as the helpers read it: `action`, beside the `tool` older steps kept. */
type NamedToolStep = {
	readonly action?: ToolAction | null | undefined
	readonly tool?: string | null | undefined
}

/**
 * The step's action, as stored steps read it: a kept `tool` with no action is an MCP one whose
 * schema nobody here holds.
 */
export const actionOfStep = (step: NamedToolStep): ToolAction | null =>
	step.action ??
	(step.tool === null || step.tool === undefined || step.tool === ""
		? null
		: { _tag: "Mcp", tool: step.tool, inputSchema: {} })

/** The tool a step calls, by its name: an API action's is its operation's own. */
export const toolNameOf = (step: NamedToolStep): string | null => {
	const action = step.action
	if (action !== null && action !== undefined) {
		const said =
			action._tag === "Mcp"
				? action.tool
				: isRecord(action.operation) && typeof action.operation["name"] === "string"
					? action.operation["name"]
					: null
		if (said !== "") {
			return said
		}
	}
	return step.tool ?? null
}

/** What a call does, as its method says it: the one rule the target applies itself. */
export const methodEffectOf = (method: string): "read" | "write" | "destructive" => {
	switch (method.toLowerCase()) {
		case "get":
		case "head":
		case "options":
			return "read"
		case "delete":
			return "destructive"
		default:
			return "write"
	}
}

type EffectWord = "read" | "write" | "destructive"

/** How much a call asks of the app, lighter to heavier: the stricter of two is the heavier one. */
const EFFECTS: ReadonlyArray<EffectWord> = ["read", "write", "destructive"]

/** The stricter of two effects: a DELETE said to read is destructive still. */
export const stricterEffectOf = (one: EffectWord, other: EffectWord): EffectWord =>
	EFFECTS[Math.max(EFFECTS.indexOf(one), EFFECTS.indexOf(other))] ?? "destructive"

/**
 * An API action's operation, as the snapshot holds it, when it reads as one: what a saved step is
 * checked against, and where its starting policy and safe-to-repeat word come from.
 */
export const apiOperationOf = (action: ToolAction | null): ApiOperation | null => {
	if (action === null || action._tag !== "Api" || !Schema.is(ApiOperation)(action.operation)) {
		return null
	}
	return action.operation
}

/**
 * Why a tool step can't run, or null: it names its connection and its action outright, the
 * connection is one of the bot the automation runs as and is working, and the action is one the
 * connection can take — a tool a person confirmed on an MCP server, or, for an API app, an
 * operation whose snapshot reads as the target takes one. Its input is an object of the
 * arguments by name. `person` is whom it runs as: one on somebody's own account serves them alone.
 */
export const toolProblem = (
	found: Connection | undefined,
	connection: string | null,
	action: ToolAction | null,
	bot: string,
	input: Json,
	person: string | undefined,
): string | null => {
	if (connection === null || action === null) {
		return "Name its connection and its action: one left to be filled in when it runs can't be checked."
	}
	if (found === undefined) {
		return `There is no connection ${connection} here.`
	}
	// the workspace's own connections are everyone's; a bot's own stay its person's through the
	// default bot it names (as rows saved before the owner model did)
	if (found.owner !== "workspace" && found.owner !== bot) {
		return "That connection is not this workspace's, and not the bot's the automation runs as."
	}
	if (found.ownAccount !== null && person !== undefined && found.ownAccount !== person) {
		return "That connection is on someone's own account, and only what runs as them uses it."
	}
	switch (found.state) {
		case "checking":
			return "Its connection has not been checked yet."
		case "broken":
			return `Its connection is broken${found.why === null ? "" : `: ${found.why}`}. Fix it, or pick another.`
		case "disconnected":
			return "Its connection was disconnected."
		case "working":
			break
	}
	if (action._tag === "Api") {
		// an API app's operations are its catalogue entry's, not confirmed tools of the connection:
		// the snapshot is what the step calls, and the connection must be the API one it came from
		if (found.kind !== "api") {
			return "That action is an API app's: name a connection made from its catalogue entry."
		}
		if (apiOperationOf(action) === null) {
			return "The action's operation is not the snapshot of one the app holds: pick the action again."
		}
		return isRecord(input) ? null : "Its input must be an object: the tool's arguments by name."
	}
	if (!found.tools.some((each) => each.name === action.tool)) {
		return `${action.tool} is not a tool a person confirmed on this connection.`
	}
	return isRecord(input) ? null : "Its input must be an object: the tool's arguments by name."
}

const parsed = (address: string): URL | undefined => {
	try {
		return new URL(address)
	} catch {
		return undefined
	}
}

/** A path without its trailing slashes: "/" is nothing. */
const pathOf = (url: URL): string => url.pathname.replace(/(?<!\/)\/+$/u, "")

/**
 * Whether a credential's target covers a server's address. Parsed, never compared as text: the same
 * scheme, host and port (a default port is none), then the path: the same, or, for a prefix, one
 * the target's path begins on a "/" boundary. So `https://api.example.com` covers
 * `https://api.example.com/mcp` and does not cover `https://api.example.com.other.net`.
 */
export const covers = (target: string, server: string, how: "exact" | "prefix"): boolean => {
	const [one, other] = [parsed(target), parsed(server)]
	if (one === undefined || other === undefined) {
		return false
	}
	if (
		one.protocol !== other.protocol ||
		one.hostname.toLowerCase() !== other.hostname.toLowerCase() ||
		one.port !== other.port
	) {
		return false
	}
	const [from, at] = [pathOf(one), pathOf(other)]
	return how === "exact" ? at === from : at === from || at.startsWith(`${from}/`)
}
