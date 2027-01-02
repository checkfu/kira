import { SAID_IN_ONE_MOST, SAID_MESSAGE_MOST, SAID_TYPES } from "@kira/board/Said"
import { configOf, hasUsualMachine, withUsualMachine } from "@kira/board/CloudEnvironment"
import type { CloudEnvironment, CloudStored } from "@kira/board/CloudEnvironment"
import type { Connection } from "@kira/board/Connections"
import { isAppServer } from "@kira/board/Connections"
import type { AskedReading } from "@kira/board/DoorAsked"
import type { KeptOnHost } from "@kira/board/HostedBotTypes"
import { HOSTED_HARNESS } from "@kira/board/CodeSessions"
import { labelOf } from "@kira/board/ModelProviders"
import type { ModelProviderDefinition } from "@kira/wire/ModelKeysApi"
import { digestOf } from "@kira/board/HookSecret"
import { OLDER_HOST } from "@kira/board/MachineWords"
import type { CodeAsks, CodeSession, SessionMode } from "@kira/board/CodeSessions"
import { nearAt } from "@kira/board/BotBudgets"
import type { CodeEffort } from "@kira/board/SpendLimits"
import type { ToolsOff } from "@kira/board/BotTools"
import type { BotMode } from "@kira/board/Outward"
import {
	backupNote,
	CAP_ERRORS,
	CARRY_ON,
	CARRY_ON_NOTE,
	isCarryOn,
	WENT_OVER,
	underWayAfter,
} from "@kira/board/CarryOn"
import type { Move } from "@kira/board/BotBackups"
import { isList, isRecord } from "@kira/board/JsonValues"
import { covers as reaches, methodEffectOf } from "@kira/board/AutomationTools"
import type { ApiOperation } from "@kira/board/AutomationTools"
import { sentWithBlock, UPLOADS } from "@kira/board/SentWith"
import type { SentWith } from "@kira/board/SentWith"
import {
	CodeFeedBroke,
	CodeFeedItem,
	ASK_TOOL,
	PLAN_TOOL,
	planOf,
	cutSaying,
	PROPOSE_PLAN_TOOL,
	planProgress,
	RUN_GONE,
} from "@kira/board/CodeFeed"
import type { AskOnMachine, CodeEvent, TurnTokens } from "@kira/board/CodeFeed"
import { FORM_TOOL } from "@kira/board/ServerForms"
import type { ServerForm } from "@kira/board/ServerForms"
import type { Graph } from "@kira/board/AutomationGraph"
import type { NewSecret } from "@kira/board/SecretRefs"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import { SecureRandom } from "effect/crypto"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Sse from "effect/encoding/Sse"
import { identity } from "effect/Function"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Hex from "effect/encoding/Hex"
import * as HttpClient from "effect/http/HttpClient"
import type { HttpClientError } from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import type * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Schedule from "effect/Schedule"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import { SKILL_FILE } from "./SkillFile.ts"
import { serversOf, toolsetsOf } from "./AgentConnections.ts"
import type { AgentConnection } from "./AgentConnections.ts"
import { KEPT_FOR } from "./ToolCredentials.ts"
import type { SignIn } from "./ToolCredentials.ts"
import { NOTHING, unpriced } from "./AutomationSpend.ts"
import type { SessionSpend } from "./AutomationSpend.ts"
import type { TurnCost } from "@kira/board/Costs"
import { pinCheck, pinWords } from "./AgentsPin.ts"
import { makeSparing } from "./HostAway.ts"
import { CURRENT_HOST, lacksOf, OpenApi, releaseOf, takesBudgets } from "./HostCan.ts"
import type { HostRelease } from "./HostCan.ts"
import { MESSAGE_MOST, messagesOf, openingOf } from "./HostMessages.ts"
import { accountOf, lostSpan } from "./LostTurns.ts"
import { putBackNote } from "./FilesBackNote.ts"
import { toldWith } from "./ToldWith.ts"
import type { Told } from "./ToldWith.ts"
import { faultOf } from "./HostWhy.ts"
import type { HostNote } from "./HostWhy.ts"
import { HostFile, HostFolder, HostRun, HostRunDiff, HostSearch } from "./HostWork.ts"

import {
	HostResource,
	StoredEvent,
	codeEventOf,
	formOf,
	lostEventOf,
	readStreamData,
	saidIn,
	textOf,
} from "./CheckfuEvents.ts"
import type { SessionWords } from "./CheckfuEvents.ts"
import {
	AGENT_NAMES,
	BOT_DOOR_PATH,
	BOT_ENVIRONMENT,
	BROWSER_SYSTEM,
	DECIDER_SYSTEM,
	DOOR_SERVER,
	ENVIRONMENT,
	PLAN_VERSION,
	SYSTEM,
	appsOfTools,
	asideToolsFor,
	askOnlyTools,
	askingCodeTools,
	botSystem,
	botToolsFor,
	browserTool,
	codeTools,
	doorTools,
	planApprovedBy,
	readOnlyTools,
	toolsFor,
} from "./CheckfuTools.ts"
import type { AgentMake, BotOnHost, SkillKept } from "./CheckfuTools.ts"
import { NO_TOOLS } from "./HostedTools.ts"
import type { HostedTools } from "./HostedTools.ts"
// what moved out of this file stays reachable from it, so no caller changes
export { DENY_REASON_SHOWN, StoredEvent, changeOf, codeEventOf } from "./CheckfuEvents.ts"
export type { SessionWords } from "./CheckfuEvents.ts"
export {
	AFTER_A_YES,
	planApprovedBy,
	readOnlyTools,
	askOnlyTools,
	BOT_DOOR_PATH,
	botSystem,
} from "./CheckfuTools.ts"
export type { BotOnHost, SkillKept, AppTools } from "./CheckfuTools.ts"

/**
 * The few calls Code makes to Checkfu, the host that runs its agents: find or make an agent and an
 * environment, start a session, send it events, and follow its events. Responses are decoded here,
 * and a session's events leave here in kira's own shape (`CodeFeedItem`), so nothing past this file
 * reads Checkfu's.
 */

/**
 * When the host says something happened, as a turn's `at`: its time in milliseconds, or nothing
 * at all when the host gave none or gave one that is not a time. Never a number that is not a
 * time: a run's deadline is counted from this, and a count from nothing would end the run.
 */
export const atOf = (stamp: string | undefined): { readonly at?: number } => {
	const at = stamp === undefined ? Number.NaN : Date.parse(stamp)
	return Number.isFinite(at) ? { at } : {}
}

/**
 * The host said no, or did not answer. `message` is the host's own words when the answer was its
 * own (then `note` is there), and else what came, cut short. Made from an answer by `failureOf`.
 * `unanswered`: no answer came at all, and `message` is kira's own whole sentence about that.
 */
export class CheckfuError extends Data.TaggedError("CheckfuError")<{
	readonly status: number
	readonly message: string
	readonly note?: HostNote
	readonly unanswered?: true
	/** what is said is kira's own, of a run that is on its person's machine: the host was not asked */
	readonly kiras?: true
}> {}

/** What the host's release can do could not be read, so whether it sets a machine's size is not known. */
export class MachinesUnread extends Data.TaggedError("MachinesUnread") {}

/**
 * The host's own words for a failure, as it sends every one: `{type: "error", error: {type,
 * message, code?}, request_id}`. Everything kira decides from a failed answer is read from this,
 * once and whole, here.
 */
const HostFailure = Schema.fromJsonString(
	Schema.Struct({
		type: Schema.Literal("error"),
		error: Schema.Struct({
			type: Schema.String,
			message: Schema.String,
			code: Schema.optional(Schema.String),
		}),
		request_id: Schema.optional(Schema.String),
	}),
)
const readHostFailure = Schema.decodeUnknownOption(HostFailure)
/** The most kept of an answer that was not the host's own. */
const ANSWER_MOST = 500

/** A failed answer, read: its whole text, since the host's words for a bad request can be long. */
export const failureOf = (status: number, text: string): CheckfuError =>
	Option.match(readHostFailure(text), {
		onNone: () => new CheckfuError({ status, message: text.slice(0, ANSWER_MOST) }),
		onSome: ({ error: { type, message, code }, request_id: request }) =>
			new CheckfuError({
				status,
				message,
				note: {
					type,
					...(code === undefined ? {} : { code }),
					...(request === undefined ? {} : { request }),
				},
			}),
	})

/** What a failed answer was, as far as kira acts on it. */
type HostSaid =
	/**
	 * it knows no agent, vault or automation of this id: "Agent agent_… not found." An automation
	 * archived there is said the same way: it runs no more, and one is made in its place
	 */
	| { readonly _tag: "Forgot"; readonly id: string }
	/** it holds as many automations as it takes: only archiving one there makes room */
	| { readonly _tag: "Full" }
	/** the session's turn waits on a yes or no, so it takes no message */
	| { readonly _tag: "AwaitsAction" }
	/** the session is there and its save holds no such folder or file: "No saved directory at /src." */
	| { readonly _tag: "NotSaved" }
	/** its release does not have this call: "Route GET /v1/… not found." */
	| { readonly _tag: "NoRoute" }
	/** anything else, from the host or from something in front of it: a failure to try again */
	| { readonly _tag: "Other" }

/** The host names what it doesn't know as "<Kind> <id> not found."; a route is not one of those. */
const FORGOT =
	/^(?:Agent|Vault|Automation|Session|Environment|Artifact|Memory store|File) (\S+) not found\.$/u
/** The host's words for a change to, or a run of, an automation archived there. */
const ARCHIVED = /^Automation (\S+) is archived\.$/u

/** The host's words for a folder or a file its last save of a session does not hold. */
const NOT_SAVED = /^No saved (?:directory|file) at /u
/** The host's words for a call its release does not have. */
const NO_ROUTE = /^Route [A-Z]+ \S+ not found\.$/u

/**
 * Reads a failed answer once. A 404 without the host's own words (a wrong address, a proxy, a host
 * mid-deploy) is Other: it says nothing of what kira made. Nor does a call the host's release does
 * not have, or a path it has not saved: each is its own, so neither reads as the other.
 */
export const hostSaid = (error: {
	readonly _tag: string
	readonly status?: number
	readonly message?: string
	readonly note?: HostNote
}): HostSaid => {
	const { message = "", note } = error
	if (note === undefined) {
		return { _tag: "Other" }
	}
	if (error.status === 409 && note.code === "session_awaiting_action") {
		return { _tag: "AwaitsAction" }
	}
	if (error.status === 429 && note.code === "automation_capacity_reached") {
		return { _tag: "Full" }
	}
	const archived = error.status === 409 ? ARCHIVED.exec(message)?.[1] : undefined
	if (archived !== undefined) {
		return { _tag: "Forgot", id: archived }
	}
	if (error.status !== 404 || note.type !== "not_found_error") {
		return { _tag: "Other" }
	}
	if (NOT_SAVED.test(message)) {
		return { _tag: "NotSaved" }
	}
	if (NO_ROUTE.test(message)) {
		return { _tag: "NoRoute" }
	}
	const forgot = FORGOT.exec(message)?.[1]
	return forgot === undefined ? { _tag: "Other" } : { _tag: "Forgot", id: forgot }
}

/** The most of an answer that was not the host's own that a person is shown. */
const WORDS_MOST = 300

/**
 * A failed answer in words for a person: the host's own message, whole, when the answer is its own.
 * An answer that is not the host's (a dropped connection) is said as it came, cut short; a web page,
 * a proxy's, is said to be one.
 */
export const hostWords = (error: {
	readonly message?: string
	readonly note?: HostNote
}): string => {
	const text = error.message ?? ""
	if (error.note !== undefined) {
		return text
	}
	return /^\s*</u.test(text)
		? "a web page, not an answer of its own. It may be starting up."
		: text.length > WORDS_MOST
			? `${text.slice(0, WORDS_MOST)}…`
			: text
}

/**
 * Whether the host answered that it doesn't know one of these ids. Only that says a host replaced
 * or emptied: else every bot in a workspace would let go of what it holds, and be made twice on a
 * host that still had it.
 */
export const forgets = (
	error: {
		readonly _tag: string
		readonly status?: number
		readonly message?: string
		readonly note?: HostNote
	},
	ids: ReadonlyArray<string>,
): boolean => {
	const said = hostSaid(error)
	return said._tag === "Forgot" && ids.includes(said.id)
}

/**
 * A failed answer of the host's as kira's server passes it on. A call the host's release does not
 * have is said as that, in one sentence (`OLDER_HOST`), and so is no answer; any other failure, a
 * true "not found" too, is in the host's own words.
 */
export const passedOn = (error: CheckfuError) =>
	hostSaid(error)._tag === "NoRoute"
		? { status: 501, body: { error: OLDER_HOST } }
		: error.kiras === true
			? { status: error.status === 422 ? 409 : 502, body: { error: error.message } }
			: {
					status: 502,
					body: {
						error:
							error.unanswered === true
								? error.message
								: `The agent service answered: ${hostWords(error)}`,
					},
				}

/** What a bot is told before a side question. */
const ASIDE_CONTEXT =
	"kira here, not your person: what comes next is a side question. The conversation above goes on without it, and never hears of it. Answer briefly, from what you know and can read. You can change nothing here."

/**
 * How long the host has to answer any one request: to begin its answer, and, for an answer
 * read whole, to finish it. No tighter than the 45 seconds the longest callers (starting a run,
 * making a bot) already allowed themselves; it is here so every other call has a limit too.
 */
const HOST_ANSWERS_WITHIN = "45 seconds"

/**
 * How often a request is sent again when the host was not reached, was busy (429) or failed for a
 * moment (408, 5xx). A read gives up soon, since whoever asked looks again. A change that carries
 * its idempotency key goes on longer: a new session can be saved before it can be read back, and
 * the host then answers 503 until it can.
 */
const READ_AGAIN = 3
const SEND_AGAIN = 6
/** The longest a `Retry-After` is waited for here. A longer one is the host's answer, given as it is. */
const WAITS_AT_MOST = "5 seconds"

/** Said, after "The agent service answered: ", of an answer that is not what kira reads. */
const NOT_READ =
	"something kira can't read. Whoever runs this workspace can see which call it was in kira's log."

/** The host did not answer in time: a failure like any other from it, to be tried again. */
const notInTime = new CheckfuError({
	status: 504,
	message: `The agent service didn't answer within ${HOST_ANSWERS_WITHIN}. Try again.`,
	unanswered: true,
})

/** No connection to the host. The error's own words hold the address asked, which is for the trace. */
const notReached = new CheckfuError({
	status: 502,
	message: "The agent service couldn't be reached. Try again in a moment.",
	unanswered: true,
})

/** How many pages of a list are followed: 100 items a page. */
export const PAGES_MOST = 50

const Page = <S extends Schema.Top>(item: S) =>
	Schema.Struct({ data: Schema.Array(item), next_page: Schema.NullOr(Schema.String) })

const Metadata = Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.String)))

const AgentVersion = Schema.Struct({ version: Schema.Int })

/** An agent's model, and the saved key that pays for it; left out, or null, the host's own key does. */
const AgentModel = Schema.Struct({
	id: Schema.String,
	provider_credential_id: Schema.optional(Schema.NullOr(Schema.String)),
	effort: Schema.optional(Schema.NullOr(Schema.String)),
})

/** An agent as it stands on the host, with what an update of it has to keep. */
const AgentHeld = Schema.Struct({
	...AgentVersion.fields,
	model: Schema.optional(AgentModel),
	tools: Schema.optional(Schema.Array(Schema.Record(Schema.String, Schema.Json))),
	mcp_servers: Schema.optional(Schema.Array(Schema.Record(Schema.String, Schema.Json))),
})

/** Which agent a session runs. */
const SessionAgent = Schema.Struct({ agent: Schema.Struct({ id: Schema.String }) })

const ModelNamed = Schema.Struct({ id: Schema.String })
/** The model a session runs on: the one picked since it began, else the one it began with, else its agent's. */
const SessionModel = Schema.Struct({
	runtime: Schema.optional(Schema.Struct({ model: ModelNamed })),
	overrides: Schema.optional(Schema.Struct({ model: Schema.optional(ModelNamed) })),
	agent: Schema.Struct({ model: ModelNamed }),
})

/** What the host says of a graph's tool nodes: how many it checked, and what is wrong at which. */
const ToolReadiness = Schema.Struct({
	checked: Schema.Int,
	problems: Schema.Array(Schema.Struct({ node: Schema.String, problem: Schema.String })),
})

const Agent = Schema.Struct({
	id: Schema.String,
	archived_at: Schema.optional(Schema.NullOr(Schema.String)),
	version: Schema.optional(Schema.Int),
	model: Schema.optional(AgentModel),
	metadata: Metadata,
})

const Environment = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	archived_at: Schema.optional(Schema.NullOr(Schema.String)),
	config: Schema.optional(
		Schema.Struct({
			browser: Schema.optional(Schema.NullOr(Schema.Struct({ type: Schema.String }))),
		}),
	),
})

const LiveView = Schema.Struct({ url: Schema.String, expires_at: Schema.String })

/**
 * A model provider's key as the host lists one: where it applies, and what kira said of the ones
 * it saved, never a secret. A release names none of what it may not say, so every field but the
 * id and the provider's is read as it comes.
 */
const Credential = Schema.Struct({
	id: Schema.String,
	provider: Schema.String,
	revoked_at: Schema.optional(Schema.NullOr(Schema.String)),
	display_name: Schema.optional(Schema.NullOr(Schema.String)),
	/** curated for a provider the host defines, indexed for one from its index, custom for the workspace's own */
	source: Schema.optional(Schema.NullOr(Schema.String)),
	/** the address an indexed or custom provider is called at; null for a curated one */
	base_url: Schema.optional(Schema.NullOr(Schema.String)),
	format: Schema.optional(Schema.NullOr(Schema.String)),
	created_at: Schema.optional(Schema.NullOr(Schema.String)),
	updated_at: Schema.optional(Schema.NullOr(Schema.String)),
	/** what kira said of a key it saved: its kind, and by whom (a name, never an address) */
	metadata: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.String))),
})
/** A key kira saved for a model provider, as `metadata` says of the ones it keeps. */
const isKiraModelKey = (each: typeof Credential.Type) => each.metadata?.["kira"] === "model_key"

const Vault = Schema.Struct({
	id: Schema.String,
	display_name: Schema.optional(Schema.String),
	archived_at: Schema.optional(Schema.NullOr(Schema.String)),
	/** what kira said of a vault it made: whose it is */
	metadata: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.String))),
})

/** A credential kept on the host, as it lists one: where it applies, never its secret. */
const VaultCredential = Schema.Struct({
	id: Schema.String,
	display_name: Schema.optional(Schema.NullOr(Schema.String)),
	auth: Schema.Struct({
		type: Schema.String,
		/** a variable's own: the name set on the machine, and the hosts its token may be sent to */
		name: Schema.optional(Schema.String),
		allowed_hosts: Schema.optional(Schema.Array(Schema.String)),
		/** an app's own sign-in names its server */
		mcp_server_url: Schema.optional(Schema.String),
		scope: Schema.optional(
			Schema.Struct({ match: Schema.String, targets: Schema.Array(Schema.String) }),
		),
		/** how it is attached to a request; a header's name and what it holds, {token} among it */
		send: Schema.optional(
			Schema.Struct({
				type: Schema.String,
				name: Schema.optional(Schema.String),
				value: Schema.optional(Schema.String),
			}),
		),
	}),
	archived_at: Schema.optional(Schema.NullOr(Schema.String)),
	created_at: Schema.optional(Schema.String),
	/** what kira said of a key it put there: its kind, and by whom (a name, never an address) */
	metadata: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.String))),
})

/**
 * Whether a credential scoped to these addresses is for a repository: one of
 * them is the repository's whole address, as the host's guide says to write
 * it. Not one for its owner or for the site, which was saved for something
 * wider than this. The host matches by case, so this does too.
 */
export const covers = (targets: ReadonlyArray<string>, repo: string): boolean =>
	targets.includes(repo)

/** A repository's access: a credential, the vault it is in, and the addresses it is sent to. */
interface Access {
	readonly vault: string
	readonly credential: string
	readonly targets: ReadonlyArray<string>
}

/**
 * Of the credentials found for a session's repositories, those it is given: never two that reach one
 * repository, since the service answers a request that two of them match with a refusal. The one that
 * reaches the most stands for the narrower ones beside it.
 */
const oneForEach = (
	repos: ReadonlyArray<string>,
	found: ReadonlyArray<Access>,
): ReadonlyArray<Access> => {
	const reached = (each: Access) =>
		repos.filter((repo) => each.targets.some((target) => reaches(target, repo, "prefix")))
	const kept: Array<Access> = []
	for (const each of found.toSorted((one, other) => reached(other).length - reached(one).length)) {
		const held = new Set(kept.flatMap(reached))
		if (!reached(each).some((repo) => held.has(repo))) {
			kept.push(each)
		}
	}
	return kept
}

/** An app in the service's catalogue, as its list gives it. */
const CatalogSummary = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	domain: Schema.NullOr(Schema.String),
	kinds: Schema.Array(Schema.String),
	categories: Schema.Array(Schema.String),
})
/** What a catalogue entry's setting says. */
const CatalogSettingRead = Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	help: Schema.optional(Schema.String),
	placeholder: Schema.optional(Schema.String),
	default: Schema.optional(Schema.String),
	choices: Schema.optional(
		Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
	),
})
/** One entry as the service gives it whole: only what a connection of kira's uses of it. */
const CatalogEntryRead = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	domain: Schema.NullOr(Schema.String),
	kinds: Schema.Array(Schema.String),
	categories: Schema.Array(Schema.String),
	/** the secret tokens it takes, which of them the service can check and keep itself */
	api: Schema.optional(
		Schema.Struct({
			credentials: Schema.Array(
				Schema.Struct({ id: Schema.String, label: Schema.String, checkable: Schema.Boolean }),
			),
		}),
	),
	/** what a channel of a chat app asks for, and which of its tokens it answers with */
	channel: Schema.optional(
		Schema.Struct({ inputs: Schema.Array(Schema.String), credential: Schema.String }),
	),
	mcp: Schema.optional(
		Schema.Struct({
			url: Schema.String,
			settings: Schema.optional(Schema.Array(CatalogSettingRead)),
			authentication: Schema.optional(
				Schema.Array(
					Schema.Struct({
						kind: Schema.Literals(["oauth", "header", "basic", "manual"]),
						permissions: Schema.optional(Schema.String),
						header: Schema.optional(Schema.String),
					}),
				),
			),
		}),
	),
})
export type CatalogSummary = typeof CatalogSummary.Type
export type CatalogEntryRead = typeof CatalogEntryRead.Type

/** The `include` a toolset answer may carry: which of the document's operations to keep. */
const OpenApiSelection = Schema.Struct({
	omit_query_parameters: Schema.optional(Schema.Array(Schema.String)),
	operations: Schema.optional(Schema.Array(Schema.String)),
	tags: Schema.optional(Schema.Array(Schema.String)),
})
type OpenApiSelection = typeof OpenApiSelection.Type

/**
 * What the host answers an entry's `openapi_document` with: an `openapi_toolset` that holds the
 * OpenAPI 3.1 document itself, or one that points at the app's own document by address, with the
 * base the calls are served under and the operations to keep.
 */
const CatalogToolset = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("openapi_toolset"),
		name: Schema.String,
		document: Schema.JsonObject,
		include: Schema.optional(OpenApiSelection),
	}),
	Schema.Struct({
		type: Schema.Literal("openapi_toolset"),
		name: Schema.String,
		document_url: Schema.String,
		base_url: Schema.optional(Schema.String),
		include: Schema.optional(OpenApiSelection),
	}),
])
type CatalogToolset = typeof CatalogToolset.Type

/** The methods an operation sits under in a document, each as the target takes it: lowercase. */
const METHODS: ReadonlyArray<ApiOperation["method"]> = [
	"get",
	"put",
	"post",
	"delete",
	"options",
	"head",
	"patch",
]
/** How many operations one app's actions may hold, and how many parameters one operation takes. */
const OPERATIONS_MOST = 256
const PARAMETERS_MOST = 64

/** A parameter's style, as the target's takes one. */
type ApiStyle = ApiOperation["parameters"][number]["style"]

/** The parameter styles a document may say. */
const STYLES: ReadonlyArray<ApiStyle> = [
	"simple",
	"form",
	"spaceDelimited",
	"pipeDelimited",
	"deepObject",
	"json",
]

/** A parameter's style where it sits, when its document doesn't say: the document format's own. */
const styleOf = (at: string): ApiStyle => (at === "query" ? "form" : "simple")

/**
 * The operations an OpenAPI document holds, each as the target's takes one: its name (the
 * operationId when the target can say it, else the method and the path), what it says of itself,
 * its method lowercase, its path, the parameters it takes beside its body, the input schema a
 * step's fields are drawn from (each parameter by its name, then the body's own), and what a call
 * does, as the method says it. `include` keeps only the operations it names (or the ones tagged),
 * and takes the query parameters it omits out of the schema.
 */
export const operationsOfDocument = (
	document: Schema.Json,
	include?: OpenApiSelection,
): ReadonlyArray<ApiOperation> => {
	const paths = isRecord(document) ? document["paths"] : undefined
	if (!isRecord(paths)) {
		return []
	}
	const wanted = include?.operations === undefined ? null : new Set(include.operations)
	const tags = include?.tags === undefined ? null : new Set(include.tags)
	const omitted =
		include?.omit_query_parameters === undefined ? null : new Set(include.omit_query_parameters)
	const taken: Array<ApiOperation> = []
	const names = new Set<string>()
	for (const [path, item] of Object.entries(paths)) {
		// a path the target cannot name — no leading slash, a query or a fragment — holds no call
		if (!isRecord(item) || !/^\/[^?#]{0,2047}$/u.test(path)) {
			continue
		}
		for (const method of METHODS) {
			const said = item[method]
			if (!isRecord(said)) {
				continue
			}
			if (tags !== null) {
				const of = Array.isArray(said["tags"])
					? said["tags"].filter((each): each is string => typeof each === "string")
					: []
				if (!of.some((each) => tags.has(each))) {
					continue
				}
			}
			const named =
				typeof said["operationId"] === "string" &&
				/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u.test(said["operationId"])
					? said["operationId"]
					: `${method}${path}`
							.toLowerCase()
							.replaceAll(/[^a-z0-9]+/gu, "_")
							.replaceAll(/^_+|_+$/gu, "")
			let name = named === "" ? method : named.slice(0, 64)
			for (let tries = 2; names.has(name); tries += 1) {
				name = `${named.slice(0, 62)}_${tries}`
			}
			if (
				wanted !== null &&
				!wanted.has(name) &&
				!wanted.has(named) &&
				!wanted.has(`${method}${path}`)
			) {
				continue
			}
			names.add(name)
			// the path item's parameters stand under every method of it; the operation's say the same
			// again: the operation's own is the one taken, and a query parameter the include omits
			// asks nothing of a step
			const properties: Record<string, Schema.Json> = {}
			const needed: Array<string> = []
			const parameters: Array<ApiOperation["parameters"][number]> = []
			const seen = new Set<string>()
			const both = [
				...(isList(item["parameters"]) ? item["parameters"] : []),
				...(isList(said["parameters"]) ? said["parameters"] : []),
			]
			for (const one of both) {
				if (!isRecord(one) || parameters.length >= PARAMETERS_MOST) {
					continue
				}
				const at = one["in"]
				const parameter = typeof one["name"] === "string" ? one["name"] : ""
				if (
					(at !== "path" && at !== "query" && at !== "header") ||
					parameter === "" ||
					seen.has(`${at}:${parameter}`) ||
					(at === "query" && omitted?.has(parameter) === true)
				) {
					continue
				}
				seen.add(`${at}:${parameter}`)
				const named =
					typeof one["style"] === "string"
						? STYLES.find((each) => each === one["style"])
						: undefined
				const style = named ?? styleOf(at)
				parameters.push({
					name: parameter,
					in: at,
					required: one["required"] === true,
					style,
					explode: style === "form" ? one["explode"] !== false : one["explode"] === true,
				})
				properties[parameter] = isRecord(one["schema"]) ? one["schema"] : { type: "string" }
				if (one["required"] === true) {
					needed.push(parameter)
				}
			}
			// a body's fields are the rest of what a step fills in: its own properties join the
			// parameters' at the top of the input schema, as the target reads them
			const body = isRecord(said["requestBody"]) ? said["requestBody"] : undefined
			const content = body !== undefined && isRecord(body["content"]) ? body["content"] : undefined
			const withBody = content === undefined ? undefined : Object.keys(content)[0]
			const given =
				withBody !== undefined && isRecord(content?.[withBody])
					? content?.[withBody]?.["schema"]
					: undefined
			if (isRecord(given)) {
				if (isRecord(given["properties"])) {
					for (const [field, said2] of Object.entries(given["properties"])) {
						properties[field] ??= said2
						if (
							Array.isArray(given["required"]) &&
							given["required"].includes(field) &&
							!needed.includes(field)
						) {
							needed.push(field)
						}
					}
				} else {
					properties[withBody ?? "body"] = given
				}
			}
			taken.push({
				name,
				description: (typeof said["summary"] === "string"
					? said["summary"]
					: typeof said["description"] === "string"
						? said["description"]
						: ""
				).slice(0, 1024),
				method,
				path,
				parameters,
				input_schema: {
					type: "object",
					properties,
					...(needed.length === 0 ? {} : { required: needed }),
				},
				effect: methodEffectOf(method),
			})
			if (taken.length >= OPERATIONS_MOST) {
				return taken
			}
		}
	}
	return taken
}

const Created = Schema.Struct({ id: Schema.String })
/**
 * What a step tried without a run says, as the host answers: a verdict, and a tool's preview. One
 * answer, so bare: the host wraps only a list in `data`.
 */
const Tested = Schema.Struct({
	verdict: Schema.String,
	steps: Schema.Array(Schema.Unknown),
	text: Schema.NullOr(Schema.String),
	action: Schema.optional(
		Schema.Struct({
			type: Schema.Literals(["tool"]),
			node: Schema.String,
			name: Schema.String,
			arguments: Schema.NullOr(Schema.Json),
		}),
	),
})
/** A webhook as the host makes it: its id, and the secret it signs with, shown the once. */
const Webhook = Schema.Struct({ id: Schema.String, signing_secret: Schema.String })
/** The conversations a channel has received messages in: when each last had one. */
const ChannelConversations = Schema.Struct({
	data: Schema.Array(
		Schema.Struct({
			kind: Schema.String,
			session_id: Schema.String,
			last_activity_at: Schema.String,
		}),
	),
})
/** A session as the service says who made it: its agent, and what kira said of it when it made it. */
const SessionOwner = Schema.Struct({
	id: Schema.String,
	agent: Schema.Struct({ id: Schema.String }),
	title: Schema.optional(Schema.NullOr(Schema.String)),
	metadata: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})
/** A bound incoming channel: its id, and the path (and address) its app calls. */
const BoundChannel = Schema.Struct({
	id: Schema.String,
	path: Schema.String,
	/** who it hears, as the service kept it: it says nothing of it where it hears everyone */
	senders: Schema.optional(
		Schema.Struct({ type: Schema.String, ids: Schema.optional(Schema.Array(Schema.String)) }),
	),
})
/** Who a channel hears once it was told: a list of people, or nobody but those linked on the service. */
const ChannelHears = Schema.Struct({ senders: BoundChannel.fields.senders })
/** Whether a channel hears one person, by their own ID in the chat app, and nobody else. */
const hearsOnly = (senders: (typeof ChannelHears.Type)["senders"], sender: string): boolean =>
	senders?.type === "listed" && senders.ids?.length === 1 && senders.ids[0] === sender

/**
 * A bound channel as it is read: what is left to do in the app's own settings, in the service's words
 * with its address in them, and where the app's token is. An older service doesn't say where.
 */
const ChannelRead = Schema.Struct({
	setup: Schema.optional(Schema.Struct({ steps: Schema.Array(Schema.String) })),
	credential: Schema.optional(
		Schema.NullOr(Schema.Struct({ vault_id: Schema.String, credential_id: Schema.String })),
	),
})
/** The one-time token that wakes a run waiting at a signal. */
const SignalToken = Schema.Struct({ token: Schema.String })

/** A step a run ran, as the host keeps it once it is over. */
const RunStep = Schema.Struct({
	node: Schema.String,
	/** the way out it took, as the host names it */
	exit: Schema.optional(Schema.NullOr(Schema.String)),
	/** when it began and ended, in milliseconds, where the host timed it */
	started_at: Schema.optional(Schema.Finite),
	finished_at: Schema.optional(Schema.Finite),
	input_tokens: Schema.optional(Schema.Finite),
	output_tokens: Schema.optional(Schema.Finite),
	guard: Schema.optional(Schema.Struct({ input_tokens: Schema.optional(Schema.Finite) })),
	criteria: Schema.optional(
		Schema.Array(Schema.Struct({ input_tokens: Schema.optional(Schema.Finite) })),
	),
	/** the session an agent step worked in: what it spent is kept there */
	session_id: Schema.optional(Schema.String),
	/** what went wrong at this step, if it failed */
	error: Schema.optional(
		Schema.Struct({
			message: Schema.String,
			/** what kind, in the host's word: "budget_reached", when a spending limit stopped it */
			type: Schema.optional(Schema.String),
		}),
	),
	/** what it gave back: in a dry run, what an outward step would have sent */
	output: Schema.optional(Schema.Json),
	/** one too long for the run itself, kept apart: how long it is, and how it begins */
	stored_output: Schema.optional(
		Schema.Struct({ size_bytes: Schema.Finite, preview: Schema.optional(Schema.String) }),
	),
	/** an at-once step's branches, over: the host's id of each, by the step it starts at */
	branch_runs: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})

/** What a run waits at: a time, a yes, or kira's own word that another automation is done. */
const RunWait = Schema.Struct({
	node: Schema.String,
	kind: Schema.String,
	visit: Schema.optional(Schema.Int),
	message: Schema.optional(Schema.NullOr(Schema.String)),
})

/** A run on Checkfu, with the fields kira mirrors; the rest are ignored. */
export const CheckfuRun = Schema.Struct({
	id: Schema.String,
	status: Schema.String,
	/** the host's automation it is a run of, and when it was made there */
	automation_id: Schema.optional(Schema.String),
	created_at: Schema.optional(Schema.String),
	/** what went wrong with the run as a whole, when it failed */
	error: Schema.optional(Schema.NullOr(Schema.Struct({ message: Schema.String }))),
	wait: Schema.optional(RunWait),
	/** what its branches wait at, each on its own: the host keeps these apart from `wait` */
	branch_waits: Schema.optional(
		Schema.Array(Schema.Struct({ ...RunWait.fields, branch_id: Schema.String })),
	),
	/** one branch's own steps, when the run was asked for with that branch */
	branch_steps: Schema.optional(
		Schema.Struct({ branch_id: Schema.String, steps: Schema.Array(RunStep) }),
	),
	steps: Schema.Array(RunStep).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type CheckfuRun = typeof CheckfuRun.Type

/** Where a run waits: the step, which time it came there, and the branch it is in, if it is in one. */
export interface WaitAt {
	readonly node: string
	readonly visit: number
	readonly branch?: string
}

/** A session a run's agent step opened. */
export interface OfRun {
	readonly id: string
	/** the at-once branch its step is in; null for the run's own */
	readonly branch: string | null
	/** the most it may spend, in millionths of a dollar; null: no limit */
	readonly limit: number | null
}

/** A session as the host lists it: the run, and the branch of it, that made it. */
const RunSession = Schema.Struct({
	id: Schema.String,
	automation_run: Schema.optional(
		Schema.Struct({ run_id: Schema.String, branch_id: Schema.optional(Schema.String) }),
	),
	/** the most it may spend, in millionths of a dollar, as the host was last told */
	model_spend_limit_micro_usd: Schema.optional(Schema.Finite),
})

/** A session as the host lists it: the run, what kira named it by, and whether it is over. */
const ListedSession = Schema.Struct({
	id: Schema.String,
	status: Schema.optional(Schema.String),
	metadata: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})

/** A stored session event, with the fields Code reads; the rest are ignored. */
/**
 * A tool call a session's turn stopped to ask a yes for: the id its answer names, the tool, and
 * what it was called with, as text cut to `ASK_INPUT_SHOWN` (it can hold a command line: shown to
 * members, who read it in the feed too, and never logged).
 */
export interface HostAsk {
	readonly id: string
	readonly tool: string
	readonly input: string
	/** the server a connected tool belongs to, by the agent's name for it; none for the host's own tools */
	readonly server?: string
	/** where it would be done, on its person's own computer */
	readonly on?: AskOnMachine
	/** what the server asks its person to fill in, where that is what the call waits on */
	readonly form?: ServerForm
	/** a connected app's input, whole, where the service takes a changed one with a yes */
	readonly given?: Schema.JsonObject
}

/** How long what a host's OpenAPI document says is kept, and how soon one that could not be read is asked again. */
const RELEASE_KEPT = 10 * 60_000
const RELEASE_RETRY = 30_000
/** How long its reading may hold up what waits on it. */
const RELEASE_READ_WITHIN = "5 seconds"

/** A host address's path with each id in it as :id, so a span is named by its route and not by one record. */
const routeOf = (url: string): string =>
	new URL(url, "http://host.invalid").pathname
		.split("/")
		// an id has a digit in it: `catalog_entries` and `provider_credentials` are names of routes, not of records
		.map((part) =>
			/^(?:[a-z]+_(?=[0-9A-Za-z]*\d)[0-9A-Za-z]{6,}|[0-9a-f-]{16,}|\d+)$/u.test(part)
				? ":id"
				: part,
		)
		.join("/")

/** The most of a tool call's input an ask shows: one as long as this, or longer, was cut. */
export const ASK_INPUT_SHOWN = 2000

/**
 * A tool call's input as an ask shows it: its JSON, cut to a length, saying so. A question or a plan
 * put to its person is left whole: its card reads the words out of the JSON, and cuts those itself.
 */
const decodeGiven = Schema.decodeUnknownOption(Schema.JsonObject)
const askInput = (input: unknown, tool: string | null | undefined): string => {
	const text =
		input === undefined || input === null
			? ""
			: typeof input === "string"
				? input
				: JSON.stringify(input, null, 2)
	return tool === ASK_TOOL || tool === PROPOSE_PLAN_TOOL ? text : cutSaying(text, ASK_INPUT_SHOWN)
}

/** The name of the credential a bot's vault holds for the door. */
const DOOR_CREDENTIAL = "Kira door"
/** A credential a vault holds, as the host lists it: never its secret. */
const HeldCredential = Schema.Struct({
	id: Schema.String,
	display_name: Schema.optional(Schema.NullOr(Schema.String)),
})

/**
 * Whose key pays for a model, where the host's list does not say (a release before bce2a9f6):
 * "openrouter/…" names its provider; bare IDs are the built-in catalogs'.
 */
const providerFromName = (model: string) => {
	const slash = model.indexOf("/")
	if (slash !== -1) {
		return model.slice(0, slash)
	}
	return model.startsWith("claude") ? "anthropic" : "openai"
}

/** A model the host can run with the keys it has. Its provider is said by newer releases only. */
const ModelEntry = Schema.Struct({
	id: Schema.String,
	provider: Schema.optional(Schema.String),
	context_window: Schema.optional(Schema.NullOr(Schema.Int)),
	/** in dollars; one with no known price says why in place of its rates */
	pricing: Schema.optional(
		Schema.Struct({
			per_million_tokens: Schema.optional(
				Schema.Struct({ input: Schema.Finite, output: Schema.Finite }),
			),
		}),
	),
})

/** What one prompt run by itself came to: its session is gone again by the time it is answered. */
const OneRun = Schema.Struct({
	session_id: Schema.String,
	status: Schema.String,
	text: Schema.NullOr(Schema.String),
})

/** What a session cost, from the workspace's own count: it stays when the session is deleted. */
const SessionUsage = Schema.Struct({
	totals: Schema.Struct({
		unpriced_requests: Schema.optional(Schema.Int),
		requests: Schema.Int,
		cost_micro_usd: Schema.Finite,
	}),
})

/** How long a question of kira's own waits for its answer, under what any call may take. */
const ONE_ANSWER_WITHIN = 30_000

/** How long an agent of Code's is used before its provider's saved key is looked at again. */
const AGENT_KEY_KEPT = 60_000

/**
 * The host cannot make an agent that stops to ask before commands or file changes: its release has
 * no such thing. A failure of its own, so what is done about it never rests on a sentence.
 */
export class CantAsk extends Schema.TaggedError<CantAsk, { readonly brand: unique symbol }>()(
	"CantAsk",
	{},
) {}

/**
 * A change of an agent made over the version it was read at. Refused because the agent moved on
 * meanwhile, it is read and changed once more; refused again, that is the answer.
 */
const onceMore = <A>(change: (again: boolean) => Effect.Effect<A, CheckfuError>) =>
	change(false).pipe(
		Effect.catchIf(
			(error) => error.status === 409,
			() => change(true),
		),
	)

/** What a stream is in the middle of writing, by its event's id: words said, or words thought. */
type Previews = Map<string, { readonly text: string; readonly thinking?: true }>

/** What an update of a bot's agent says: what it is, or what it is connected to. */
interface AgentChange {
	readonly name?: string
	readonly model?: typeof AgentModel.Type
	readonly system?: string
	readonly skills?: ReadonlyArray<{ readonly [field: string]: Schema.Json }>
	readonly mcp_servers?: ReadonlyArray<{ readonly [field: string]: Schema.Json }>
	readonly tools: ReadonlyArray<{ readonly [field: string]: Schema.Json }>
}

/** A failed answer, with what Checkfu said about it. */
const failed = (response: HttpClientResponse.HttpClientResponse) =>
	Effect.flatMap(
		Effect.orElseSucceed(response.text, () => ""),
		(text) => Effect.fail(failureOf(response.status, text)),
	)

/** An artifact as it stands, and a version just made of one. */
const ArtifactAt = Schema.Struct({ id: Schema.String, version: Schema.Int })
const VersionMade = Schema.Struct({ version: Schema.Int })

/** The most tool calls and results read for a session's changes, in one page. */
export const CHANGE_EVENTS_READ = 500

/** A session's running count of what it has used, as the host answers it; the rest is ignored. */
const SessionUsed = Schema.Struct({
	usage: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				input_tokens: Schema.optional(Schema.Int),
				output_tokens: Schema.optional(Schema.Int),
				cache_read_input_tokens: Schema.optional(Schema.Int),
				cache_creation_input_tokens: Schema.optional(Schema.Int),
			}),
		),
	),
})

const Counted = Schema.Struct({ input_tokens: Schema.Finite, output_tokens: Schema.Finite })

/** What a session's recorded model requests came to; its cost leaves out those with no price. */
const SessionSpent = Schema.Struct({
	unpriced_requests: Schema.Int,
	known_cost_micro_usd: Schema.NullOr(Schema.Finite),
	recorded_usage: Counted,
})

/** One of those requests: null costs are ones the host had no price for, or that still go. */
const RequestSpent = Schema.Struct({
	usage: Schema.NullOr(Counted),
	cost: Schema.Struct({ micro_usd: Schema.NullOr(Schema.Finite) }),
})

/** What kira's budgets count: every dollar a request is billed for, in millionths. */
const SPEND_METRIC = "total_spend_micro_usd"
/** A budget on the host, as much of it as kira reads. */
const Budget = Schema.Struct({
	id: Schema.String,
	scope_kind: Schema.String,
	scope_resource_id: Schema.NullOr(Schema.String),
	metric: Schema.String,
	window_kind: Schema.String,
	hard_limit: Schema.Int,
	status: Schema.String,
	spent_units: Schema.Int,
	/** a request it covers had no price: it lets no other through until it is raised, or its window ends */
	blocked_by_unpriced_request: Schema.optional(Schema.Boolean),
})

/** An agent's monthly budget as kira asks for it, in millionths of a dollar; `budget` is its name on the host once made. */
export interface AgentBudget {
	readonly agent: string
	readonly name: string
	readonly limit: number
	readonly budget: string | null
}

/** How a budget stands on the host: its limit, what is spent of it this month, whether that can be known, and whether it still holds. */
interface BudgetRead {
	readonly budget: string
	readonly limit: number
	readonly spent: number
	/** a request had no price, so it refuses the rest */
	readonly unpriced: boolean
	readonly over: boolean
}
const budgetRead = (budget: typeof Budget.Type): BudgetRead => ({
	budget: budget.id,
	limit: budget.hard_limit,
	spent: budget.spent_units,
	unpriced: budget.blocked_by_unpriced_request === true,
	over: budget.status === "archived",
})

/** A model request's receipt: its turn, when it was sent and settled (null while it still goes), and its price if it has one. */
const Receipt = Schema.Struct({
	turn: Schema.Int,
	started_at: Schema.String,
	settled_at: Schema.NullOr(Schema.String),
	cost: Schema.Struct({ micro_usd: Schema.NullOr(Schema.Finite) }),
	id: Schema.optional(Schema.String),
	provider: Schema.optional(Schema.String),
	model: Schema.optional(Schema.String),
	usage: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				input_tokens: Schema.Int,
				output_tokens: Schema.Int,
				cache_read_input_tokens: Schema.optional(Schema.Int),
				cache_creation_input_tokens: Schema.optional(Schema.Int),
			}),
		),
	),
})
type Receipt = typeof Receipt.Type

/** What a request read and wrote; none while it goes. What it put in the cache it read in full. */
const spentBy = ({ usage, model }: Receipt): TurnTokens | undefined =>
	usage === undefined || usage === null
		? undefined
		: {
				input: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0),
				output: usage.output_tokens,
				cached: usage.cache_read_input_tokens ?? 0,
				model: model ?? null,
			}

/** The requests of a turn together, under the model of the newest. */
const spentWith = (newer: TurnTokens | undefined, older: TurnTokens | undefined) =>
	newer === undefined || older === undefined
		? (newer ?? older)
		: {
				input: newer.input + older.input,
				output: newer.output + older.output,
				cached: newer.cached + older.cached,
				model: newer.model ?? older.model,
			}

/** A request that shortened the conversation, not one of its turn's own. */
const COMPACTS = "compact_"

/** How a hosted session's turn stands, and its agent's latest reply, as the host last said. */
/** A status that says the run rests on its person's yes: at rest, stopped for a tool to be allowed. */
const restsOnAYes = (status: typeof StoredEvent.Type | undefined): boolean =>
	status?.type === "session.status_idle" && status.stop_reason?.type === "requires_action"

export interface HostTurn {
	/** The completed turn alone. A null answer is silent even when the session has older words. */
	readonly current?: string | null
	readonly turn: "working" | "ready" | "ended"
	readonly said: string | null
	/** a ready turn that waits on its person: a question, or a yes */
	readonly asks: boolean
	/**
	 * a ready turn that rested on its person's yes and was stopped there, none given: the host
	 * stopped it at rest, with nothing run between. Left out, it was not.
	 */
	readonly unanswered?: boolean
	/** a turn that ended because someone stopped it, or kira did for them. Left out, it was not. */
	readonly interrupted?: true
	/** when its run last started or stopped a turn, as the host said */
	readonly at?: number
	/** a ready turn's stop reason, as the host said it: "end_turn", "retries_exhausted", … */
	readonly stopped?: string
	/** a turn on its person's machine that ended short of its answer: why, in words */
	readonly cut?: string
	/** the place of the event that ended the turn: one per turn, so it names it */
	readonly replySeq?: number
	readonly endedAt?: number
}

/** How a turn that ended with the host's `retries_exhausted` ended: at its cap, or in error. */
interface CapRead {
	/** the turn ended by the host's own limit of tool calls or time, which a person need not see */
	readonly capped: boolean
	/** how many turns in a row, newest first, kira carried on without a person's message */
	readonly carried: number
	/** the error it ended in, when not at a limit: the service's kind of it, and its words */
	readonly failed?: FailedTurn | undefined
}

/** What the host said was wrong with a turn that failed. */
export interface FailedTurn {
	readonly kind: string
	readonly said: string
}

/** The files a session's agent saved for its person. */
const Outputs = Schema.Struct({
	files: Schema.Array(
		Schema.Struct({ id: Schema.String, filename: Schema.String, size_bytes: Schema.Int }),
	),
})

/** The folder of its outputs a bot saves in what it needs in a later conversation. */
const KEPT_OUTPUTS = "kept/"
/** The same files, with where in its outputs each was saved. */
const OutputPaths = Schema.Struct({
	files: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			size: Schema.Int,
			created_at: Schema.String,
			origin: Schema.Struct({ path: Schema.optionalKey(Schema.String) }),
		}),
	),
})

/** What one of a session's runs saved for its person: the files, and what it could not save. */
export interface SavedOutputs {
	readonly turn: number
	readonly at: number
	/** why nothing of this run was saved; null when it was */
	readonly reason: string | null
	readonly files: ReadonlyArray<{
		readonly id: string
		readonly name: string
		readonly size: number
		/** of its bytes: one saved again unchanged has the same */
		readonly hash: string
	}>
	readonly skipped: ReadonlyArray<{ readonly path: string; readonly reason: string }>
}

const OutputCapture = Schema.Struct({
	turn: Schema.Int,
	reason: Schema.NullOr(Schema.String),
	files: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			filename: Schema.String,
			size: Schema.Int,
			sha256: Schema.String,
		}),
	),
	skipped: Schema.Array(Schema.Struct({ path: Schema.String, reason: Schema.String })),
	recorded_at: Schema.String,
})

/** A file a bot keeps, without its text. */
const KeptFile = Schema.Struct({
	id: Schema.String,
	path: Schema.String,
	content_size_bytes: Schema.Int,
	updated_at: Schema.String,
})
const KeptText = Schema.Struct({ path: Schema.String, content: Schema.String })

const keptPath = (folder: string, file: string) =>
	`/v1/memory_stores/${folder}/memories/${encodeURIComponent(file)}`

/** What the host calls a bot's folder of kept files, which is where it is: /mnt/memory/kept. */
const KEPT_NAME = "kept"
/** What a bot is told of its folder, in each conversation that has it. */
const KEPT_WORDS =
	"Your own working files, kept between your conversations with this person: a script, a table, a draft you will go on with. Look here before you make something again. Text files only, up to 100,000 bytes each. A line after a command that says a change was not saved means another conversation changed that file first: read it again, then make your change. What you should remember about your person or their work goes in your notes instead, and a file for your person under /mnt/session/outputs."

/** The most runs the host answers of a session's outputs in one page. */
const OUTPUTS_A_PAGE = "10"

/** How long the host keeps a file attached to a chat: ninety days. */
const ATTACHED_KEPT_SECONDS = 90 * 24 * 60 * 60

/** A picture sent with a message: its kind and its bytes, in base64. */
export interface Picture {
	readonly mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp"
	readonly data: string
}

/**
 * What a message sent while the agent works is to do: `steer` it (the agent reads it at once, in
 * the turn it is in) or `queue` it (read once the turn is over). The host's `while_running`.
 */
export type WhileRunning = "steer" | "queue"

/** Whether a failed read of a session's save says only that the save holds no such path. */
const notSaved = (error: CheckfuError) => hostSaid(error)._tag === "NotSaved"

/**
 * Whether the host itself says it does not know `while_running`: an older release whose document
 * could not be read. A person's words are never lost to that.
 */
const refusesWhileRunning = (error: CheckfuError) =>
	error.note !== undefined &&
	(error.status === 400 || error.status === 422) &&
	error.message.includes("while_running")

/** How long a message waits for the account of what its session lost: past it, it goes without. */
const LOST_READ_MOST = "4 seconds"
/** What a message keeps room for: the line that says its person put the files back. */
const PUT_BACK_ROOM = 700

/**
 * Whether the host took a send under this key before, with other words in it. A message's account of
 * lost turns is read anew each time it is sent, so the second send of one that landed can differ.
 */
export const tookItAlready = (error: CheckfuError) =>
	error.status === 409 && error.note?.code === "idempotency_key_reused"

/** Whether a session of this project may use this credential for this repository. */
const opens = (each: typeof VaultCredential.Type, repo: string, project?: string) =>
	!each.archived_at &&
	each.auth.scope?.match === "prefix" &&
	covers(each.auth.scope.targets, repo) &&
	// one a project's form made is that project's alone: a session of another does not
	// get it. One from before the form, with no project named, is found as it was
	(each.metadata?.["kira_project"] === undefined || each.metadata["kira_project"] === project)

const accessIn = (vault: string, each: typeof VaultCredential.Type): Access => ({
	vault,
	credential: each.id,
	targets: each.auth.scope?.targets ?? [],
})

/** Where a repository's access is remembered: by repository and project. */
const accessName = (repo: string, project?: string) => JSON.stringify([repo, project ?? null])

const userMessage = (
	text: string,
	pictures: ReadonlyArray<Picture> = [],
	whileRunning?: WhileRunning,
	/** what the agent is told with it of turns it lost (LostTurns.ts) */
	account: string | null = null,
	/** what is sent with it when it is not only a person's words: first, where `saidIn` looks */
	sent: SentWith | null = null,
	/** what kira tells the agent beside the words (ToldWith.ts) */
	told: string | null = null,
) => ({
	type: "user.message",
	...(whileRunning === undefined ? {} : { while_running: whileRunning }),
	content: [
		...(sent === null ? [] : [{ type: "text", text: sentWithBlock(sent) }]),
		...(account === null ? [] : [{ type: "text", text: `${account}\n\n` }]),
		...(told === null ? [] : [{ type: "text", text: `${told}\n\n` }]),
		...(text === "" ? [] : [{ type: "text", text }]),
		...pictures.map((picture) => ({
			type: "image",
			source: { type: "base64", media_type: picture.mediaType, data: picture.data },
		})),
	],
})

/**
 * Where the host is and the key to it, when this workspace was given both. Without them Code's
 * hosted sessions are refused in words and the rest of kira runs as it does.
 */
export const hostSettings = Effect.gen(function* () {
	const url = yield* Config.option(Config.String("CHECKFU_URL"))
	const key = yield* Config.option(Config.Redacted("CHECKFU_API_KEY"))
	// a blank value is a setting left empty, not a host: it is none
	return Option.all({
		url: Option.filter(url, (value) => value.trim() !== ""),
		key: Option.filter(key, (value) => Redacted.value(value).trim() !== ""),
	})
})
type HostSettings = { readonly url: string; readonly key: Redacted.Redacted }

/** `client`: how the host is reached; the network's, unless a test stands in for the host. */
/** The routes a host's release has, as last read, and when; null before the first, or when it failed. */
interface ReleaseRead {
	known: HostRelease | null
	readAt: number | null
}

/** The longest name the host does one thing once under. It refuses a longer one. */
const NAME_MOST = 128

/**
 * A request whose name the host would refuse as too long is sent under that name's digest: the
 * same for the same name, so the host still knows it again. Every request passes here, so no
 * caller has to count what its name is made of.
 */
const shortlyNamed = (request: HttpClientRequest.HttpClientRequest) => {
	const name = request.headers["idempotency-key"]
	return name === undefined || name.length <= NAME_MOST
		? Effect.succeed(request)
		: Effect.map(
				Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(name))),
				(digest) =>
					HttpClientRequest.setHeader(
						request,
						"idempotency-key",
						`kira-${Hex.encode(new Uint8Array(digest))}`,
					),
			)
}

const answer = <R>(
	request: HttpClientRequest.HttpClientRequest,
	transport: HttpClient.HttpClient.With<HttpClientError, R>,
) =>
	transport.execute(request).pipe(
		// every call to the host is a span of its own, named by its route (ids made :id)
		Effect.withSpan(`Checkfu ${request.method} ${routeOf(request.url)}`, {
			attributes: { "http.url": request.url },
		}),
		Effect.mapError((error) =>
			error.reason._tag !== "TransportError"
				? new CheckfuError({ status: 502, message: error.message })
				: Cause.isTimeoutError(error.reason.cause)
					? notInTime
					: notReached,
		),
		Effect.filterOrElse((response) => response.status < 300, failed),
	)

/** Whether a tool an agent holds is the bot's own, not one of an app connected to it. */
const isBots = (tool: { readonly [setting: string]: Schema.Json }) =>
	tool["type"] !== "mcp_toolset" || tool["mcp_server_name"] === DOOR_SERVER

export const makeCheckfu = (
	settings: HostSettings,
	client: Layer.Layer<HttpClient.HttpClient> = FetchHttpClient.layer,
) =>
	Effect.gen(function* () {
		const base = settings.url.trim().replace(/\/+$/u, "")
		const key = settings.key
		// Retries and error bodies share one deadline. A successful event stream outlives it.
		const withinDeadline = Effect.timeoutOrElse({
			duration: HOST_ANSWERS_WITHIN,
			orElse: () => Effect.fail(notInTime),
		})
		const sparing = makeSparing(notReached)
		const host = (yield* HttpClient.HttpClient).pipe(
			HttpClient.mapRequest((request) =>
				request.pipe(HttpClientRequest.prependUrl(base), HttpClientRequest.bearerToken(key)),
			),
			HttpClient.mapRequestEffect(shortlyNamed),
		)
		const again = (times: number) =>
			host.pipe(
				HttpClient.retryTransient({
					times,
					schedule: Schedule.exponential("250 millis").pipe(
						Schedule.while(HttpClient.retryAfterAtMost(WAITS_AT_MOST)),
					),
				}),
			)
		const reads = again(READ_AGAIN)
		const keyed = again(SEND_AGAIN)
		/** Only what is safe to send twice is: a read, and a change the host knows again by its key. */
		const clientFor = (request: HttpClientRequest.HttpClientRequest) => {
			if (request.method === "GET") {
				return reads
			}
			// A compact that stopped mid-summary or answered 503 can charge again even with the key.
			return "idempotency-key" in request.headers && !request.url.endsWith("/compact")
				? keyed
				: host
		}

		const openStream = (request: HttpClientRequest.HttpClientRequest) =>
			answer(request, clientFor(request)).pipe(withinDeadline, sparing)

		const send = (request: HttpClientRequest.HttpClientRequest) =>
			answer(request, HttpClient.withScope(clientFor(request))).pipe(
				Effect.map((response) => response.headers),
				withinDeadline,
				Effect.scoped,
				sparing,
			)

		const json = <S extends Schema.Top & { readonly DecodingServices: never }>(
			schema: S,
			request: HttpClientRequest.HttpClientRequest,
		) =>
			answer(request, HttpClient.withScope(clientFor(request))).pipe(
				Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
				Effect.catchIf(
					(error) => error._tag !== "CheckfuError",
					// what is wrong with it can quote it, so only the call is logged
					() =>
						Effect.andThen(
							Effect.logWarning("checkfu: an answer could not be read", {
								call: `${request.method} ${routeOf(request.url)}`,
							}),
							Effect.fail(new CheckfuError({ status: 502, message: NOT_READ })),
						),
				),
				withinDeadline,
				Effect.scoped,
				sparing,
			)

		const random = yield* SecureRandom.SecureRandom
		/**
		 * Makes a thing on the host under a key of this one making, so a try whose answer was lost and
		 * the try after it make one thing, not two. The key is new each time on purpose: the host names
		 * a thing by its key for ever, so a fixed one would answer with the thing somebody has since
		 * archived, or be refused. Where a later call must find what an earlier one made, its own key
		 * says so (a session's attempt, a bot's vault).
		 */
		const making = <S extends Schema.Top & { readonly DecodingServices: never }>(
			schema: S,
			request: HttpClientRequest.HttpClientRequest,
		) =>
			Effect.flatMap(random.ulid, (id) =>
				json(
					schema,
					HttpClientRequest.setHeader(request, "idempotency-key", `kira-make-${id.toLowerCase()}`),
				),
			)

		/**
		 * One page of the service's own catalogue of apps a server can be connected to, filtered by
		 * text; the service puts curated entries first. Servers (`kind=mcp`) are asked for unless a chat app (`kind=channel`) is.
		 */
		const catalogEntries = (options: {
			readonly query?: string
			readonly page?: string
			/** servers (the default), the API apps, or the chat apps a channel can be bound to */
			readonly kind?: "mcp" | "api" | "channel"
		}) =>
			json(
				Page(CatalogSummary),
				HttpClientRequest.get("/v1/catalog_entries").pipe(
					HttpClientRequest.setUrlParams({
						kind: options.kind ?? "mcp",
						...(options.kind === undefined || options.kind === "mcp" ? {} : { kind: options.kind }),
						limit: "30",
						...(options.query === undefined || options.query === ""
							? {}
							: { query: options.query }),
						...(options.page === undefined ? {} : { page: options.page }),
					}),
				),
			)
		/** One catalogue entry whole: the address, settings and ways to sign in a connection form needs. */
		const catalogEntry = (id: string) =>
			json(CatalogEntryRead, HttpClientRequest.get(`/v1/catalog_entries/${encodeURIComponent(id)}`))

		/**
		 * An API app's operations, from the `openapi_toolset` the host answers its entry's
		 * `openapi_document` with — the document itself, or, when it points at one, that address
		 * fetched — read into the operations a step names, narrowed to one action when it is named.
		 * Without an action named the host answers with the app's reads alone.
		 */
		const catalogActions = (entryId: string, action?: string) =>
			Effect.flatMap(
				json(
					CatalogToolset,
					HttpClientRequest.get(
						`/v1/catalog_entries/${encodeURIComponent(entryId)}/openapi_document${action === undefined ? "" : `?action=${encodeURIComponent(action)}`}`,
					),
				),
				(toolset) =>
					"document" in toolset
						? Effect.succeed(operationsOfDocument(toolset.document, toolset.include))
						: Effect.map(
								json(Schema.JsonObject, HttpClientRequest.get(toolset.document_url)),
								(document) => operationsOfDocument(document, toolset.include),
							),
			)

		/** Every item of a list, following its pages. */
		/**
		 * A list the host gives a page at a time, read from its first page. Each page's items go to
		 * `onPage` (with how many pages are read), which says whether to read the next one; so every
		 * read has its own rule for stopping, and none is without one. `more` says the host named
		 * a page that was not read.
		 */
		const pagesOf = <S extends Schema.Top & { readonly DecodingServices: never }>(
			path: string,
			item: S,
			read: {
				readonly params: Readonly<Record<string, string>>
				/** params the host takes more than once, such as its `types[]`: each is added as it is */
				readonly repeated?: ReadonlyArray<readonly [name: string, value: string]>
				readonly onPage: (items: ReadonlyArray<S["Type"]>, pages: number) => boolean
			},
		) =>
			Effect.gen(function* () {
				let page: string | null = null
				let pages = 0
				let going = true
				while (going) {
					pages += 1
					const request = HttpClientRequest.get(path).pipe(
						HttpClientRequest.setUrlParams({ ...read.params, limit: "100" }),
						(r) =>
							(read.repeated ?? []).reduce(
								(each, [name, value]) => HttpClientRequest.appendUrlParam(each, name, value),
								r,
							),
						page === null ? (r) => r : HttpClientRequest.setUrlParam("page", page),
					)
					const result: {
						readonly data: ReadonlyArray<S["Type"]>
						readonly next_page: string | null
					} = yield* json(Page(item), request)
					going = read.onPage(result.data, pages)
					page = result.next_page
					if (page === null) {
						going = false
					}
				}
				return { more: page !== null }
			})

		const all = <S extends Schema.Top & { readonly DecodingServices: never }>(
			path: string,
			item: S,
			params: Readonly<Record<string, string>> = {},
		) =>
			Effect.gen(function* () {
				const items: Array<S["Type"]> = []
				const { more } = yield* pagesOf(path, item, {
					params,
					onPage: (data, pages) => {
						items.push(...data)
						return pages < PAGES_MOST
					},
				})
				if (more) {
					// a host that always names a next page would be read for ever: what was read is
					// answered, and it is said that there was more
					yield* Effect.logWarning(
						"host: a list has more pages than are read; the rest were left",
						{ path, read: PAGES_MOST },
					)
				}
				return items
			})

		// One Checkfu agent per harness and provider (an agent holds one provider's key; each session
		// names its own model), and one environment, made the first time they're needed.
		const kept = new Map<
			string,
			{ readonly turn: Semaphore.Semaphore; id?: string | undefined; at?: number | undefined }
		>()
		/**
		 * A thing of kira's on the host by name: found or made once, however many ask at one time.
		 * With `lasts`, in ms, it is looked for again after that long.
		 */
		const keptAs = <E>(name: string, find: Effect.Effect<string, E>, lasts = Infinity) =>
			Effect.suspend(() => {
				const held = kept.get(name) ?? { turn: Semaphore.makeUnsafe(1) }
				kept.set(name, held)
				return held.turn.withPermits(1)(
					Effect.flatMap(Clock.currentTimeMillis, (now) =>
						held.id === undefined || now - (held.at ?? 0) >= lasts
							? Effect.tap(find, (id) =>
									Effect.sync(() => {
										held.id = id
										held.at = now
									}),
								)
							: Effect.succeed(held.id),
					),
				)
			})

		/**
		 * This host's release as its own OpenAPI document tells it (a public path on every release),
		 * kept for a while: one read at a time, however many ask. Null while it could not be read.
		 */
		const release: ReleaseRead = { known: null, readAt: null }
		const releaseTurn = Semaphore.makeUnsafe(1)
		/** The commit a host says it was released from, for the log; null when it says none. */
		const releaseName = send(HttpClientRequest.get("/v1/auth/verify")).pipe(
			Effect.map((headers) => headers["checkfu-release-revision"] ?? null),
			Effect.timeout(RELEASE_READ_WITHIN),
			Effect.orElseSucceed(() => null),
		)
		const releaseOfHost = releaseTurn.withPermits(1)(
			Effect.gen(function* () {
				const now = yield* Clock.currentTimeMillis
				// what was read stays for RELEASE_KEPT; what could not be read is asked again after RELEASE_RETRY
				if (
					release.readAt !== null &&
					now - release.readAt < (release.known === null ? RELEASE_RETRY : RELEASE_KEPT)
				) {
					return release.known
				}
				const read = yield* json(OpenApi, HttpClientRequest.get("/openapi.json")).pipe(
					Effect.timeout(RELEASE_READ_WITHIN),
					Effect.result,
				)
				release.readAt = now
				release.known = read._tag === "Failure" ? null : releaseOf(read.success)
				if (read._tag === "Failure") {
					yield* Effect.logWarning(
						"host: what its release can do could not be read, so it is taken for a current one",
						{ why: read.failure.message },
					)
				} else {
					const revision = yield* releaseName
					yield* Effect.logInfo("host: what its release can do", {
						release: revision,
						...release.known?.can,
					})
					const unpinned = pinWords(pinCheck(revision))
					if (unpinned !== undefined) {
						yield* Effect.logWarning(`host: ${unpinned}`)
					}
				}
				return release.known
			}),
		)
		/** These routes predate their keys. Only try again on a release that says it knows one. */
		const newlyKeyed = <S extends Schema.Top & { readonly DecodingServices: never }>(
			schema: S,
			request: HttpClientRequest.HttpClientRequest,
			path = request.url,
		) =>
			Effect.flatMap(releaseOfHost, (release) =>
				release?.keyedPosts.has(path) ? making(schema, request) : json(schema, request),
			)

		/** What this host can do, which how kira asks it is chosen from. */
		const hostCan = Effect.map(releaseOfHost, (known) => known?.can ?? CURRENT_HOST)
		const setsMachines = Effect.map(releaseOfHost, (known) => known?.can.machines ?? null)
		const setsEfforts = Effect.map(releaseOfHost, (known) => known?.can.botEffort ?? null)
		const setsBudgets = Effect.map(releaseOfHost, (known) => known && takesBudgets(known))

		// A session that asks runs on a second agent of its provider's, made only when one first
		// chooses to: a workspace that never does makes nothing new on the host.
		// One that has a browser is a third make, for the projects that turned it on.
		const agentFor = (model: string, asks: AgentMake = "never", browser = false) =>
			Effect.flatMap(providerOf(model), (provider) =>
				keptAs(
					["agent", provider, asks, ...(browser ? ["browser"] : [])].join(":"),
					findAgent(model, provider, asks, browser),
					AGENT_KEY_KEPT,
				),
			)
		/**
		 * The key an agent of kira's own was made with may be gone since, or one saved: it pays with the
		 * one there is now. A host that will not say or take it is no reason for a session not to begin:
		 * it is used as it is.
		 */
		const paidNow = (
			find: Effect.Effect<typeof Agent.Type | undefined, CheckfuError>,
			existing: typeof Agent.Type,
			provider: string,
		) =>
			onceMore((again) =>
				Effect.gen(function* () {
					const held = again ? yield* find : existing
					if (held?.model === undefined) {
						return
					}
					const pinned = held.model.provider_credential_id ?? null
					const key = yield* keyFor(provider, pinned)
					if (key === pinned) {
						return
					}
					yield* send(
						HttpClientRequest.post(`/v1/agents/${held.id}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								...(held.version === undefined ? {} : { version: held.version }),
								model: { id: held.model.id, provider_credential_id: key },
							}),
						),
					)
				}),
			).pipe(
				Effect.catch(() =>
					Effect.logWarning("checkfu: an agent's key could not be changed; it is used as it is", {
						agent: existing.id,
					}),
				),
			)

		const findAgent = Effect.fn("Checkfu.agentFor")(function* (
			model: string,
			provider: string,
			asks: AgentMake,
			browser: boolean,
		) {
			const find = Effect.map(all("/v1/agents", Agent), (agents) =>
				agents.find(
					(agent) =>
						!agent.archived_at &&
						agent.metadata?.["kira"] === "code" &&
						agent.metadata["kira_harness"] === HOSTED_HARNESS &&
						agent.metadata["kira_provider"] === provider &&
						(agent.metadata["kira_asks"] ?? "never") === asks &&
						(agent.metadata["kira_browser"] === "1") === browser &&
						// one made before the plan tool is not used again: its sessions could not keep a plan
						agent.metadata["kira_plan"] === PLAN_VERSION,
				),
			)
			const existing = yield* find
			if (existing !== undefined) {
				yield* paidNow(find, existing, provider)
				return existing.id
			}
			// a saved key for the provider, or none: then the deployment's own key pays
			const key = yield* keyFor(provider)
			const make = (tools: ReadonlyArray<object> | undefined) =>
				making(
					Created,
					HttpClientRequest.post("/v1/agents").pipe(
						HttpClientRequest.bodyJsonUnsafe({
							name: `Kira Code (${[provider, ...(AGENT_NAMES[asks] === null ? [] : [AGENT_NAMES[asks]]), ...(browser ? ["browser"] : [])].join(", ")})`,
							model: key === null ? { id: model } : { id: model, provider_credential_id: key },
							system: browser ? [SYSTEM, ...BROWSER_SYSTEM].join("\n") : SYSTEM,
							...(tools === undefined ? {} : { tools }),
							metadata: {
								kira: "code",
								kira_harness: HOSTED_HARNESS,
								kira_provider: provider,
								kira_plan: PLAN_VERSION,
								...(asks === "never" ? {} : { kira_asks: asks }),
								...(browser ? { kira_browser: "1" } : {}),
							},
						}),
					),
				)
			const can = yield* hostCan
			if (asks === "commands_and_files" && !can.asks) {
				return yield* new CantAsk({})
			}
			// a release without tools of kira's own makes it with its defaults; any other refusal is the
			// host's own, and makes nothing
			const tools = asks === "never" ? codeTools : askingCodeTools
			const created = yield* make(
				browser ? [...tools, browserTool] : asks === "never" && !can.ownTools ? undefined : tools,
			)
			return created.id
		})

		/**
		 * The host's environments and vaults, live ones, as a person picks them
		 * for a project: their ids and names, and nothing of what they hold.
		 */
		const environments = Effect.map(all("/v1/environments", Environment), (found) =>
			found
				.filter((environment) => !environment.archived_at)
				.map((environment) => ({ id: environment.id, name: environment.name })),
		)
		const liveVaults = Effect.map(all("/v1/vaults", Vault), (found) =>
			found.filter((vault) => !vault.archived_at),
		)
		const vaults = Effect.map(liveVaults, (found) =>
			found.map((vault) => ({ id: vault.id, name: vault.display_name ?? vault.id })),
		)
		/**
		 * The vaults a person may pick for a project: not the ones kira made and keeps for its own
		 * (a project's secrets, a chat app's token), which are named after an internal id and are
		 * given to a session by the project's settings, never by a pick.
		 */
		const vaultsToPick = Effect.map(liveVaults, (found) =>
			found
				.filter((vault) => vault.metadata?.["kira"] === undefined)
				.map((vault) => ({ id: vault.id, name: vault.display_name ?? vault.id })),
		)

		/** Each model's provider, as the host last listed it: a model's never changes. */
		const providers = new Map<string, string>()
		/** And how many tokens it reads in one request, null where the host does not know. */
		const windows = new Map<string, number | null>()
		/** The models a harness can run here, as Checkfu lists them for the keys it has. */
		const models = Effect.map(all("/v1/models", ModelEntry), (entries) => {
			for (const { id, provider, context_window } of entries) {
				providers.set(id, provider ?? providerFromName(id))
				windows.set(id, context_window ?? null)
			}
			return entries.map((entry) => entry.id)
		})
		/** What a million tokens in and out of each model cost together, null where the host does not know. */
		const prices = Effect.map(
			all("/v1/models", ModelEntry),
			(entries): ReadonlyMap<string, number | null> =>
				new Map(
					entries.map(({ id, pricing }) => {
						const rates = pricing?.per_million_tokens
						return [id, rates === undefined ? null : rates.input + rates.output]
					}),
				),
		)
		/**
		 * The context window of the model a request was made to; null where the host can't be asked, or
		 * lists no such model. It lists one of a provider of the workspace's own as "provider/model".
		 */
		const windowOf = ({ provider, model = "" }: Receipt): Effect.Effect<number | null> => {
			const listed = () => windows.get(model) ?? windows.get(`${provider}/${model}`)
			return Effect.suspend(() => {
				const known = listed()
				return known === undefined
					? models.pipe(
							Effect.map(() => {
								const window = listed() ?? null
								// one it does not list is not asked for again
								windows.set(model, window)
								return window
							}),
							Effect.orElseSucceed(() => null),
						)
					: Effect.succeed(known)
			})
		}
		/** Whose key pays for a model: the host's word, or its name's where the host doesn't list it. */
		const providerOf = (model: string) =>
			Effect.suspend(() => {
				const known = providers.get(model)
				return known === undefined
					? models.pipe(
							Effect.map(() => {
								const provider = providers.get(model) ?? providerFromName(model)
								providers.set(model, provider)
								return provider
							}),
							Effect.orElseSucceed(() => providerFromName(model)),
						)
					: Effect.succeed(known)
			})
		/**
		 * The saved key an agent's model is paid with, by its name on the host; null for the host's
		 * own. One kira saved wins over whatever the agent was pinned to before — a key added in
		 * Settings takes over from a dashboard key the moment it stands — and among a provider's
		 * keys one kira saved wins over one saved elsewhere. The pinned one is honored only while
		 * nothing of kira's speaks for the provider.
		 */
		const keyFor = (provider: string, pinned: string | null = null) =>
			Effect.map(all("/v1/provider_credentials", Credential), (credentials) => {
				const live = credentials.filter((each) => !each.revoked_at)
				const pinnedKey = pinned === null ? undefined : live.find((each) => each.id === pinned)
				return (
					(
						(pinnedKey !== undefined && isKiraModelKey(pinnedKey) ? pinnedKey : undefined) ??
						live.find((each) => each.provider === provider && isKiraModelKey(each)) ??
						pinnedKey ??
						live.find((each) => each.provider === provider)
					)?.id ?? null
				)
			})
		/**
		 * Every key saved for a model provider, live ones, as a page shows them: where each applies
		 * and who set it, never a value.
		 */
		const modelKeys = Effect.map(all("/v1/provider_credentials", Credential), (credentials) =>
			credentials
				.filter((each) => !each.revoked_at)
				.map((each) => ({
					id: each.id,
					provider: each.provider,
					label: each.display_name ?? each.provider,
					source: each.source ?? null,
					baseUrl: each.base_url ?? null,
					format: each.format ?? null,
					createdAt: each.created_at ?? null,
					updatedAt: each.updated_at ?? null,
					ours: isKiraModelKey(each),
					setBy: each.metadata?.["kira_set_by"] ?? null,
				})),
		)
		/**
		 * Saves a model key for a provider, as one of kira's own. The value passes through here
		 * once, on to the host, and is let go of: what answers is its id, nothing of what was sent.
		 * Under a key of this one saving's, a send whose answer was lost and the send after it make
		 * one key, not two — and one workspace's saving can never answer for another's, though they
		 * share the host and the value. The host checks the key against the provider as it saves
		 * it, and refuses one the provider does not take.
		 */
		const addModelKey = (
			provider: string,
			value: Redacted.Redacted,
			setBy: string,
			name?: string,
			definition?: ModelProviderDefinition,
		) =>
			Effect.flatMap(random.ulid, (once) =>
				json(
					Created,
					HttpClientRequest.post("/v1/provider_credentials").pipe(
						HttpClientRequest.setHeader("idempotency-key", `kira-model-key-${once}`),
						HttpClientRequest.bodyJsonUnsafe({
							provider,
							display_name: `Kira · ${name ?? labelOf(provider)}`,
							key: Redacted.value(value),
							metadata: { kira: "model_key", kira_set_by: setBy },
							...(definition === undefined ? {} : { definition }),
						}),
					),
				),
			)
		/** Puts a new value under a key already saved: its id stays, so agents pinned to it go on. */
		const replaceModelKey = (id: string, value: Redacted.Redacted, setBy: string) =>
			// Only creation honors an idempotency key. Retrying could overwrite a later change.
			json(
				Created,
				HttpClientRequest.post(`/v1/provider_credentials/${encodeURIComponent(id)}`).pipe(
					HttpClientRequest.bodyJsonUnsafe({
						key: Redacted.value(value),
						metadata: { kira_set_by: setBy },
					}),
				),
			)
		/** Takes a saved key away. One the host no longer has was already gone. */
		const removeModelKey = (id: string) =>
			send(HttpClientRequest.delete(`/v1/provider_credentials/${encodeURIComponent(id)}`)).pipe(
				Effect.asVoid,
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.void,
				),
			)
		/** The models the host can run here, each with its provider: what a page counts by. */
		const modelsByProvider = Effect.map(models, (ids) =>
			ids.map((id) => ({ id, provider: providers.get(id) ?? providerFromName(id) })),
		)
		/**
		 * Forgets what is held here of the host's models and of the agents a saved key pays for:
		 * what a key saved, changed or taken away makes stale. Without it a new key would take up
		 * to a minute to reach a session, and a provider whose key went would stand as one that
		 * still has it. What a call in flight holds goes on as it is; what asks next reads again.
		 */
		const forgetModels = Effect.gen(function* () {
			for (const [name, held] of kept) {
				if (name.startsWith("agent:")) {
					yield* held.turn.withPermits(1)(
						Effect.sync(() => {
							held.id = undefined
							held.at = undefined
						}),
					)
				}
			}
			providers.clear()
		})

		const findEnvironment = Effect.gen(function* () {
			const existing = (yield* all("/v1/environments", Environment)).find(
				(e) => e.name === ENVIRONMENT && !e.archived_at,
			)
			return (
				existing?.id ??
				(yield* making(
					Created,
					HttpClientRequest.post("/v1/environments").pipe(
						HttpClientRequest.bodyJsonUnsafe({ name: ENVIRONMENT }),
					),
				)).id
			)
		})
		const environmentId = keptAs(`environment:${ENVIRONMENT}`, findEnvironment)

		/**
		 * Makes the host's environment for a project's cloud settings: always a new one, named for the
		 * project, so a session already running keeps the one it began with and a session started after
		 * gets this. (An environment updated in place keeps what the new one leaves out, and cannot
		 * return to the host's own network policy.) Made again with the same settings, the host answers
		 * with the same environment. The script and packages are sent to the host and kept nowhere here.
		 * Answers what the project is to keep: where the host's release takes no choice of machine, the
		 * environment with the usual one, so a choice that was not made is never kept as one that was.
		 */
		const cloudEnvironment = (project: string, asked: CloudEnvironment) =>
			Effect.gen(function* () {
				const machines = yield* setsMachines
				if (machines === null && !hasUsualMachine(asked)) {
					return yield* new MachinesUnread()
				}
				const config = configOf(asked, machines === true)
				const digest = yield* digestOf(JSON.stringify(config))
				const made = yield* json(
					Created,
					HttpClientRequest.post("/v1/environments").pipe(
						HttpClientRequest.setHeader(
							"idempotency-key",
							`kira-cloud-${project}-${digest.slice(0, 32)}`,
						),
						HttpClientRequest.bodyJsonUnsafe({ name: `${ENVIRONMENT}-${project}`, config }),
					),
				)
				const cloud = machines === false ? withUsualMachine(asked) : asked
				return { cloud, env: made.id } satisfies CloudStored
			})

		/** Where a repository's access was last found, by repository and project: no secret. */
		const accessFound = new Map<string, Access>()

		/** Where a repository's access was found before, if that still opens it now. */
		const accessBefore = (repo: string, project?: string) =>
			Effect.gen(function* () {
				const name = accessName(repo, project)
				const before = accessFound.get(name)
				if (before === undefined) {
					return undefined
				}
				const now = yield* json(
					VaultCredential,
					HttpClientRequest.get(`/v1/vaults/${before.vault}/credentials/${before.credential}`),
				).pipe(
					Effect.map((each) =>
						opens(each, repo, project) ? accessIn(before.vault, each) : undefined,
					),
					Effect.catchIf(
						(error) => error.status === 404,
						() => Effect.undefined,
					),
				)
				if (now === undefined) {
					accessFound.delete(name)
				} else {
					accessFound.set(name, now)
				}
				return now
			})

		/**
		 * The credentials the host keeps for these repositories, with their vaults: for each the first
		 * that is scoped to the repository's address. None for a public repository, or one nobody saved a
		 * credential for. Where each was found before is looked at first, and used only if it still opens
		 * the repository now: the host has a vault for each secret and bot, and a start does not read them
		 * all again. Where some are still to be found, every vault is read once for all of them.
		 */
		const accessFor = (repos: ReadonlyArray<string>, project?: string) =>
			Effect.gen(function* () {
				const before = yield* Effect.forEach(repos, (repo) => accessBefore(repo, project), {
					concurrency: 5,
				})
				const missing = repos.filter((_, at) => before[at] === undefined)
				if (missing.length > 0) {
					const vaults = (yield* all("/v1/vaults", Vault)).filter((vault) => !vault.archived_at)
					// several at a time; the first in the host's order is the one used
					const held = yield* Effect.forEach(
						vaults,
						(vault) =>
							Effect.map(
								all(`/v1/vaults/${vault.id}/credentials`, VaultCredential),
								(credentials) => ({ vault: vault.id, credentials }),
							),
						{ concurrency: 5 },
					)
					for (const repo of missing) {
						const [first] = held.flatMap(({ vault, credentials }) =>
							credentials.flatMap((each) =>
								opens(each, repo, project) ? [accessIn(vault, each)] : [],
							),
						)
						if (first !== undefined) {
							accessFound.set(accessName(repo, project), first)
						}
					}
				}
				return oneForEach(
					repos,
					repos.flatMap((repo) => accessFound.get(accessName(repo, project)) ?? []),
				)
			})

		/**
		 * A project's own vault, where its repository's access and its secrets are kept: found by what
		 * kira said of it when it was made, or made now. No other project's session is given it.
		 */
		const findProjectVault = (project: string) =>
			Effect.map(
				all("/v1/vaults", Vault),
				(vaults) =>
					vaults.find(
						(each) =>
							!each.archived_at &&
							// a member's vault for the project's chat app names the project too, and is not this one
							each.metadata?.["kira"] === "project_vault" &&
							each.metadata["kira_project"] === project,
					)?.id,
			)
		const projectVault = (project: string) =>
			Effect.gen(function* () {
				const found = yield* findProjectVault(project)
				if (found !== undefined) {
					return found
				}
				const made = yield* json(
					Created,
					HttpClientRequest.post("/v1/vaults").pipe(
						HttpClientRequest.setHeader("idempotency-key", `kira-project-vault-${project}`),
						HttpClientRequest.bodyJsonUnsafe({
							display_name: `Kira project: ${project}`.slice(0, 200),
							metadata: { kira: "project_vault", kira_project: project },
						}),
					),
				)
				return made.id
			})

		/**
		 * Puts the token for a project's repository in its vault, scoped to that repository's address
		 * (the shape `accessFor` finds), with what kira says of it: whose project, which repository, who
		 * set it (a name, never an address). The value is in this one request and nowhere else.
		 */
		const addRepoAccess = (
			vault: string,
			access: { readonly repo: string; readonly project: string; readonly by: string },
			value: Redacted.Redacted,
		) =>
			making(
				Created,
				HttpClientRequest.post(`/v1/vaults/${vault}/credentials`).pipe(
					HttpClientRequest.bodyJsonUnsafe({
						display_name: `Access to ${access.repo}`.slice(0, 200),
						metadata: {
							kira_key: "repository",
							kira_project: access.project,
							kira_set_by: access.by.slice(0, 100),
						},
						auth: {
							type: "static_secret",
							scope: { match: "prefix", targets: [access.repo] },
							send: { type: "header", name: "Authorization", value: "Bearer {token}" },
							token: Redacted.value(value),
						},
					}),
				),
			).pipe(
				Effect.map(({ id }) => {
					// the project's own is looked for anew: it may stand before the one found until now
					accessFound.delete(accessName(access.repo, access.project))
					return id
				}),
			)

		/**
		 * Puts a secret for the sessions given a vault, a project's or a bot's own, in it: a variable on
		 * the machine that holds a placeholder, whose token the host adds, outside the machine, to https
		 * requests to the hosts named and no others. The value is in this one request and nowhere else.
		 */
		const addSecret = (
			vault: string,
			secret: {
				readonly name: string
				readonly hosts: ReadonlyArray<string>
				/** the header it travels in, and what comes before it there */
				readonly header: string
				readonly before: string
				/** what kira says of it: which kind it is, and whose */
				readonly kept: Readonly<Record<string, string>>
				readonly by: string
			},
			value: Redacted.Redacted,
		) =>
			making(
				Created,
				HttpClientRequest.post(`/v1/vaults/${vault}/credentials`).pipe(
					HttpClientRequest.bodyJsonUnsafe({
						display_name: secret.name,
						metadata: { ...secret.kept, kira_set_by: secret.by.slice(0, 100) },
						auth: {
							type: "environment_variable",
							name: secret.name,
							allowed_hosts: secret.hosts,
							send: { type: "header", name: secret.header, value: `${secret.before}{token}` },
							token: Redacted.value(value),
						},
					}),
				),
			).pipe(Effect.map(({ id }) => id))

		const toolsOfAgent = (agent: string) =>
			Effect.map(
				json(AgentHeld, HttpClientRequest.get(`/v1/agents/${agent}`)),
				({ tools }) => tools ?? [],
			)

		/**
		 * Starts a session with its first message. `attempt` is the idempotency key: the same attempt sent
		 * again returns the same session, and a new attempt starts afresh after a failed one.
		 */
		const start = (options: {
			readonly kiraId: string
			readonly attempt: string
			readonly model: string
			readonly title: string
			/** what its person asks */
			readonly text: string
			/** what goes with `text` when it is not only a person's words (SentWith.ts) */
			readonly sent?: SentWith | undefined
			/** what kira tells its agent before that: its project, its issue, how it is to work */
			readonly about?: string | undefined
			/** The repository it works on, cloned into its workspace; none for an empty one. */
			readonly repo?: string | undefined
			/** Its other repositories, each cloned into a folder of this name beside the first. */
			readonly moreRepos?:
				| ReadonlyArray<{
						readonly repo: string
						readonly name: string
						readonly branch?: string | undefined
				  }>
				| undefined
			/** the project it belongs to: access its form made for another project is not used */
			readonly project?: string | undefined
			/** The branch of the repository it begins on; the repository's default when left out. */
			readonly branch?: string | undefined
			/** Someone else's code (a fork's): none of its repository's access is given, whoever saved it. */
			readonly bare?: true | undefined
			/** The host's environment it runs in; none for kira's own. */
			readonly environment?: string | undefined
			/** The host's vaults whose secrets it gets. */
			readonly vaults?: ReadonlyArray<string> | undefined
			/** What it stops to ask its person before; nothing when left out. */
			readonly asks?: CodeAsks | undefined
			/** Files already on the host, each placed in the session's uploads at its path. */
			readonly files?: ReadonlyArray<{ readonly file: string; readonly path: string }> | undefined
			/** Plan first: it starts with the reading tools alone (`readOnlyTools`). */
			readonly plan?: boolean | undefined
			/** Its project turned the browser on: it runs as the make of agent that has one. */
			readonly browser?: boolean | undefined
			/** Ask: the reading tools alone for the whole session, and the repository mounted read-only. */
			readonly askOnly?: boolean | undefined
			/** The most its model requests may cost together, in millionths of a dollar; no limit when left out. */
			readonly spendLimit?: number | undefined
			/** How hard its model thinks; the host gives a model without that level its nearest. */
			readonly effort?: CodeEffort | undefined
			/** The tool servers it is given; none when left out. Never one that only reads. */
			readonly hosted?: HostedTools | undefined
		}) =>
			Effect.gen(function* () {
				const repos =
					options.repo === undefined
						? []
						: [
								{ repo: options.repo, branch: options.branch },
								...(options.moreRepos ?? []).map(({ repo, name, branch }) => ({
									repo,
									branch,
									mount_path: `/workspace/${name}`,
								})),
							]
				const [agent, environment_id, access] = yield* Effect.all(
					[
						agentFor(options.model, options.asks, options.browser === true),
						options.environment === undefined ? environmentId : Effect.succeed(options.environment),
						accessFor(options.bare === true ? [] : repos.map(({ repo }) => repo), options.project),
					],
					{ concurrency: 3 },
				)
				const vaultIds = [
					...new Set([...(options.vaults ?? []), ...access.map(({ vault }) => vault)]),
				]
				const hosted = options.hosted ?? NO_TOOLS
				// the host keeps one list of tools for a session in place of its agent's: the agent's own are named again
				const tools =
					hosted.servers.length === 0
						? undefined
						: toolsFor(
								{ mode: "works", asks: options.asks ?? "never" },
								yield* toolsOfAgent(agent),
								hosted.toolsets,
							)
				const session = yield* json(
					Created,
					HttpClientRequest.post("/v1/sessions").pipe(
						HttpClientRequest.setHeader("idempotency-key", options.attempt),
						HttpClientRequest.bodyJsonUnsafe({
							agent: {
								type: "agent",
								id: agent,
								overrides: {
									model: options.model,
									...(options.effort === undefined ? {} : { effort: options.effort }),
									...(options.askOnly === true
										? { tools: askOnlyTools }
										: options.plan === true
											? { tools: readOnlyTools }
											: tools === undefined
												? {}
												: { mcp_servers: hosted.servers, tools }),
								},
							},
							environment_id,
							title: options.title,
							metadata: { kira_session: options.kiraId },
							...(options.spendLimit === undefined
								? {}
								: { model_spend_limit_micro_usd: options.spendLimit }),
							...(options.repo === undefined && (options.files ?? []).length === 0
								? {}
								: {
										resources: [
											...repos.map(({ repo, branch, ...placed }) => ({
												type: "github_repository",
												url: repo,
												...placed,
												...(branch === undefined
													? {}
													: { checkout: { type: "branch", name: branch } }),
												...(options.askOnly === true ? { access: "read_only" } : {}),
											})),
											...(options.files ?? []).map(({ file, path }) => ({
												type: "file",
												file_id: file,
												mount_path: path,
											})),
										],
									}),
							...(vaultIds.length === 0 ? {} : { vault_ids: vaultIds }),
							// named one by one: the vault they are in is not the session's
							...(tools === undefined || hosted.credentials.length === 0
								? {}
								: { mcp_server_credentials: hosted.credentials }),
							...(access.length === 0
								? {}
								: {
										machine_credentials: access.map(({ credential }) => ({
											credential_id: credential,
										})),
									}),
							initial_events: openingOf(options).map(({ text, sent }) =>
								userMessage(text, [], undefined, null, sent),
							),
						}),
					),
				)
				return session.id
			}).pipe(Effect.withSpan("Checkfu.start", { attributes: { "kira.session": options.kiraId } }))

		/**
		 * Sets what a session's agent may do by itself, and the tool servers it has, from its next turn. The
		 * host takes it only between turns: a session resting on a held call is idle, and a running one answers 409.
		 */
		const allow = (
			session: string,
			may: Pick<CodeSession, "mode" | "asks">,
			hosted: HostedTools,
			metadata?: Readonly<Record<string, string>>,
		) =>
			Effect.gen(function* () {
				// only one that works has more than kira's own list, and its agent says what
				const own =
					may.mode === "works"
						? yield* json(SessionAgent, HttpClientRequest.get(`/v1/sessions/${session}`)).pipe(
								Effect.flatMap(({ agent }) => toolsOfAgent(agent.id)),
							)
						: []
				const set = (given: HostedTools) =>
					send(
						HttpClientRequest.post(`/v1/sessions/${session}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								tools: toolsFor(may, own, given.toolsets),
								// the whole list, so one it had and may no longer use is gone
								mcp_servers: given.servers,
								...(given.credentials.length === 0
									? {}
									: { mcp_server_credentials: given.credentials }),
								...(metadata === undefined ? {} : { metadata }),
							}),
						),
					)
				yield* set(hosted).pipe(
					// a server its environment does not let it reach holds nothing else up: it goes on without them
					Effect.catchIf(
						(error) => error.status === 400 && hosted.servers.length > 0,
						(error) =>
							Effect.andThen(
								Effect.logWarning("checkfu: a session's tool servers were refused", {
									session,
									why: error.message,
								}),
								set(NO_TOOLS),
							),
					),
				)
			})

		/**
		 * Has a session run on another model from its next turn. The host takes it only between turns, as it
		 * does `allow`. The new model reads what was said so far, and no call the agent made or what came of it.
		 */
		const runOn = (session: string, model: string) =>
			Effect.flatMap(releaseOfHost, (release) =>
				send(
					HttpClientRequest.post(`/v1/sessions/${session}/runtime`).pipe(
						HttpClientRequest.bodyJsonUnsafe(
							release?.requiresHarness ? { harness: HOSTED_HARNESS, model } : { model },
						),
					),
				).pipe(Effect.asVoid),
			)

		/** The model a session runs on now. */
		const runsOn = (session: string) =>
			Effect.map(
				json(SessionModel, HttpClientRequest.get(`/v1/sessions/${session}`)),
				({ runtime, overrides, agent }) => (runtime?.model ?? overrides?.model ?? agent.model).id,
			)

		/**
		 * Has a session's older messages made shorter, by a request of its own to the session's model.
		 * Answers whether there was anything old enough. The host does it only between turns.
		 */
		const compact = (session: string) =>
			newlyKeyed(
				Schema.Struct({ changed: Schema.Boolean }),
				HttpClientRequest.post(`/v1/sessions/${session}/compact`).pipe(
					HttpClientRequest.bodyJsonUnsafe({}),
				),
				"/v1/sessions/{session_id}/compact",
			).pipe(Effect.map(({ changed }) => changed))

		/**
		 * The models a session on this one can go over to: its agent on the host was made with one
		 * provider's key, so another provider's would be refused, or paid by somebody else.
		 */
		const modelsBeside = (model: string | null) =>
			Effect.gen(function* () {
				const all = yield* models
				const [first] = all
				const from = model ?? first
				if (from === undefined) {
					return []
				}
				const provider = yield* providerOf(from)
				return yield* Effect.filter(all, (each) =>
					Effect.map(providerOf(each), (other) => other === provider),
				)
			})

		/**
		 * Makes a session from another's on the host, as it stood when the turn that ended at `at` did:
		 * its conversation and its saved files, and its environment, vaults, access and spending limit.
		 * The host copies the tools as they are now and the first session's name, so both are set from
		 * the fork's own (`mode`, `kiraId`) before its agent is told anything. `attempt` is the
		 * idempotency key of each step: the same attempt sent again goes on where it stopped.
		 */
		const fork = (options: {
			readonly kiraId: string
			readonly attempt: string
			/** The run it is made from, and where in its events the turn ended. */
			readonly from: string
			readonly at: number
			readonly title: string
			readonly mode: SessionMode
			readonly asks: CodeAsks
			/** What its agent is told of where it is now, as context and not as its person's words. */
			readonly context: string
			readonly text: string
			/** the tool servers it is given now, whatever the first had */
			readonly hosted: HostedTools
		}) =>
			Effect.gen(function* () {
				const made = yield* json(
					Created,
					HttpClientRequest.post(`/v1/sessions/${options.from}/fork`).pipe(
						HttpClientRequest.setHeader("idempotency-key", options.attempt),
						HttpClientRequest.bodyJsonUnsafe({ at_seq: options.at, title: options.title }),
					),
				)
				yield* allow(made.id, options, options.hosted, { kira_session: options.kiraId })
				yield* say(made.id, options.text, {
					before: [{ type: "system.message", content: [{ type: "text", text: options.context }] }],
					once: `kira-fork-${options.attempt}`,
				})
				return made.id
			})

		/**
		 * How a session's turn stands and what its agent said last, from its
		 * latest events: working while a turn runs, ready once it went idle,
		 * ended once the host closed it. Read when asked, never kept.
		 */
		const latest = (session: string) =>
			Effect.map(
				json(
					Page(StoredEvent),
					HttpClientRequest.get(`/v1/sessions/${session}/events`).pipe(
						HttpClientRequest.setUrlParam("order", "desc"),
						HttpClientRequest.setUrlParam("limit", "50"),
						HttpClientRequest.appendUrlParam("types[]", "agent.message"),
						HttpClientRequest.appendUrlParam("types[]", "user.interrupt"),
						HttpClientRequest.appendUrlParam("types[]", "session.status_running"),
						HttpClientRequest.appendUrlParam("types[]", "session.status_idle"),
						HttpClientRequest.appendUrlParam("types[]", "session.status_terminated"),
					),
				),
				({ data }): HostTurn => {
					// the newest first: how the run stands now, and how it stood before that
					const [status, before] = data.filter(
						(event) => event.type !== "agent.message" && event.type !== "user.interrupt",
					)
					// one sent while nothing ran stopped nothing: it lies outside the turn's two ends
					const interrupted =
						status !== undefined &&
						before !== undefined &&
						underWayAfter(before.type, before.stop_reason?.type) === true &&
						data.some(
							(event) =>
								event.type === "user.interrupt" && event.seq < status.seq && event.seq > before.seq,
						)
					const said = data.find((event) => event.type === "agent.message")
					// A long turn can push its start off the page. A visible earlier stop still bounds it.
					const answer = data.find(
						(event) =>
							status !== undefined &&
							event.type === "agent.message" &&
							event.seq < status.seq &&
							(before === undefined || event.seq > before.seq),
					)
					return {
						turn:
							status?.type === "session.status_terminated"
								? "ended"
								: status?.type === "session.status_idle"
									? "ready"
									: "working",
						said: said === undefined ? null : textOf(said.content),
						...(status?.type === "session.status_idle" ||
						status?.type === "session.status_terminated"
							? { current: answer === undefined ? null : textOf(answer.content) }
							: {}),
						...(status?.type === "session.status_idle" &&
						status.stop_reason?.type === "end_turn" &&
						before?.type === "session.status_running" &&
						answer !== undefined
							? { replySeq: status.seq }
							: {}),
						asks: restsOnAYes(status),
						// stopped while it rested on a yes: at rest again with nothing run since it asked
						unanswered:
							status?.type === "session.status_idle" && !restsOnAYes(status) && restsOnAYes(before),
						...(interrupted && status?.type === "session.status_idle" && !restsOnAYes(status)
							? { interrupted: true as const }
							: {}),
						...(status?.type === "session.status_idle" && status.stop_reason?.type !== undefined
							? { stopped: status.stop_reason.type, endedAt: status.seq }
							: {}),
						...atOf(status?.created_at),
					}
				},
			)

		/**
		 * Whether the turn that just ended did so at the host's cap (its error before the idle says a
		 * limit of tool calls or time), and how many turns in a row kira has carried on since a person
		 * last spoke. Asked only of a turn that ended `retries_exhausted`.
		 */
		const capRead = (session: string): Effect.Effect<CapRead, CheckfuError> =>
			Effect.gen(function* () {
				const ended = yield* json(
					Page(StoredEvent),
					HttpClientRequest.get(`/v1/sessions/${session}/events`).pipe(
						HttpClientRequest.setUrlParam("order", "desc"),
						HttpClientRequest.setUrlParam("limit", "6"),
						HttpClientRequest.appendUrlParam("types[]", "session.error"),
						HttpClientRequest.appendUrlParam("types[]", "session.status_idle"),
					),
				)
				// the newest first: the idle that ended the turn, then the error just before it
				const [idle, before] = ended.data
				if (idle?.type !== "session.status_idle" || before?.type !== "session.error") {
					return { capped: false, carried: 0 }
				}
				const kind = before.error?.type ?? ""
				if (!CAP_ERRORS.has(kind)) {
					return { capped: false, carried: 0, failed: { kind, said: before.error?.message ?? "" } }
				}
				const said = yield* json(
					Page(StoredEvent),
					HttpClientRequest.get(`/v1/sessions/${session}/events`).pipe(
						HttpClientRequest.setUrlParam("order", "desc"),
						HttpClientRequest.setUrlParam("limit", "50"),
						HttpClientRequest.appendUrlParam("types[]", "user.message"),
					),
				)
				const person = said.data.findIndex((event) => !isCarryOn(saidIn(event.content)))
				return { capped: true, carried: person === -1 ? said.data.length : person }
			})

		/** A session's events of these types, the newest first, as an account of lost turns reads them. */
		const newestStored = (session: string, types: ReadonlyArray<string>) =>
			Effect.map(
				json(
					Page(StoredEvent),
					types.reduce(
						(request, type) => HttpClientRequest.appendUrlParam(request, "types[]", type),
						HttpClientRequest.get(`/v1/sessions/${session}/events`).pipe(
							HttpClientRequest.setUrlParam("order", "desc"),
							HttpClientRequest.setUrlParam("limit", "100"),
						),
					),
				),
				({ data }) => data,
			)

		const newest = (session: string, types: ReadonlyArray<string>) =>
			Effect.map(newestStored(session, types), (events) =>
				events.map((event) => lostEventOf(event)),
			)

		/**
		 * The newest words said in a session, oldest first: its person's, its bot's, and those kira wrote.
		 * `lost` on a person's that the bot remembers nothing of, since its turn was dropped.
		 */
		const words = (session: string): Effect.Effect<ReadonlyArray<SessionWords>, CheckfuError> =>
			Effect.map(
				newestStored(session, [
					"user.message",
					"user.interrupt",
					"agent.message",
					"session.status_idle",
				]),
				(events) => {
					const dropped = new Set(
						lostSpan(events.map((event) => lostEventOf(event)))?.asked.map(({ seq }) => seq),
					)
					return events
						.flatMap((event): ReadonlyArray<SessionWords> => {
							const at = Date.parse(event.created_at ?? "")
							if (
								Number.isNaN(at) ||
								(event.type !== "user.message" && event.type !== "agent.message")
							) {
								return []
							}
							const { text, kira } = saidIn(event.content)
							return [
								{
									by: event.type === "agent.message" ? "bot" : kira === null ? "person" : "kira",
									text,
									at,
									lost: dropped.has(event.seq),
								},
							]
						})
						.toReversed()
				},
			)

		/**
		 * What to tell a session's agent, beside a message of this length, of the turns it lost since
		 * the last one that ended by itself; null when it lost none, or something was said since.
		 */
		const lostRead = (session: string, length: number) =>
			Effect.gen(function* () {
				const span = lostSpan(
					yield* newest(session, [
						"user.message",
						"user.interrupt",
						"session.status_idle",
						"session.error",
					]),
				)
				if (span === null) {
					return null
				}
				const [did, answers] = yield* Effect.all(
					[
						newestStored(session, [
							"agent.message",
							"agent.tool_use",
							"agent.mcp_tool_use",
							"agent.custom_tool_use",
						]),
						newestStored(session, ["agent.tool_result", "agent.mcp_tool_result"]),
					],
					{ concurrency: 2 },
				)
				const failed = new Map(
					answers.flatMap((answer) => {
						const call = answer.tool_use_id ?? answer.mcp_tool_use_id
						return answer.is_error === true && call !== undefined
							? [[call, textOf(answer.content)] as const]
							: []
					}),
				)
				return accountOf(
					span,
					did.map((event) => lostEventOf(event, failed.get(event.id))),
					MESSAGE_MOST - length,
				)
			}).pipe(Effect.timeout(LOST_READ_MOST))

		/**
		 * The same beside a message that goes either way: when it can't be read the message goes
		 * without it, as a person's words are never held up for it.
		 */
		const lostIn = (session: string, length: number): Effect.Effect<string | null> =>
			lostRead(session, length).pipe(
				Effect.catch((error) =>
					Effect.as(
						Effect.logWarning("host: what a session lost could not be read", {
							session,
							...faultOf(error),
						}),
						null,
					),
				),
			)

		/**
		 * That a session's person put its files back since they last wrote to it, as a note for the
		 * message that follows: the note the host keeps of it (CodeRoutes) is context a model can pass
		 * over. Read from what the host keeps, so any kira that sends the message says it, once: their
		 * own message ends it. Nothing when it can't be read: a person's words are never held up for it.
		 */
		const putBackSince = (session: string): Effect.Effect<ReadonlyArray<Told>> =>
			newestStored(session, ["user.message", "system.message"]).pipe(
				Effect.map((events): ReadonlyArray<Told> => {
					for (const event of events) {
						if (event.type === "user.message") {
							return []
						}
						const text =
							typeof event.content === "string"
								? event.content
								: (event.content ?? []).map((block) => block.text ?? "").join("")
						const note = putBackNote(text)
						if (note !== null) {
							return note._tag === "PutBack" ? [{ _tag: "FilesPutBack", asked: note.asked }] : []
						}
					}
					return []
				}),
				Effect.timeout(LOST_READ_MOST),
				Effect.catch((error) =>
					Effect.as(
						Effect.logWarning("host: whether files were put back could not be read", {
							session,
							...faultOf(error),
						}),
						[],
					),
				),
			)

		/**
		 * Carries a session on after a capped turn: says so for its person, once per turn however
		 * often it is sent under `turn`.
		 */
		const carryOn = (session: string, turn: number) =>
			lostIn(session, CARRY_ON.length + sentWithBlock({ kira: CARRY_ON_NOTE }).length).pipe(
				Effect.flatMap((account) =>
					post(
						session,
						[userMessage(CARRY_ON, [], undefined, account, { kira: CARRY_ON_NOTE })],
						`kira-carry-on-${session}-${turn}`,
					),
				),
				Effect.catchIf(tookItAlready, () => Effect.void),
			)

		/**
		 * Has a session that went over to a backup do the turn its model gave out in: told what it was
		 * asked and what it had done, so no step is done twice. Sent once per turn: under the turn's
		 * name, and not at all once anything was said since. That account is all it knows of the turn, so
		 * where it can't be read nothing is sent, and it is tried again.
		 */
		const goOnWith = (session: string, turn: number, move: Move) => {
			const sent = { kira: backupNote(move) }
			return lostRead(session, WENT_OVER.length + sentWithBlock(sent).length).pipe(
				Effect.catchTag(
					"TimeoutError",
					() =>
						new CheckfuError({
							status: 504,
							message: "The agent service did not say in time what the turn was.",
						}),
				),
				Effect.flatMap((account) =>
					account === null
						? Effect.void
						: post(
								session,
								[userMessage(WENT_OVER, [], undefined, account, sent)],
								`kira-backup-${session}-${turn}`,
							),
				),
				Effect.catchIf(tookItAlready, () => Effect.void),
			)
		}

		/**
		 * What a session has used of its model so far, in tokens of every kind, as the host counts
		 * it: a running total over its turns. 0 for a session the host has counted nothing for.
		 */
		const used = (session: string) =>
			Effect.map(
				json(SessionUsed, HttpClientRequest.get(`/v1/sessions/${session}`)),
				({ usage }) =>
					(usage?.input_tokens ?? 0) +
					(usage?.output_tokens ?? 0) +
					(usage?.cache_read_input_tokens ?? 0) +
					(usage?.cache_creation_input_tokens ?? 0),
			)

		/**
		 * What kira's door answered each act of a session, in its own words: what the session
		 * changed is read from them (RunReceipts.ts). A session it no longer has says nothing.
		 */
		const actAnswers = (session: string): Effect.Effect<ReadonlyArray<string>, CheckfuError> =>
			Effect.gen(function* () {
				const path = `/v1/sessions/${session}/events`
				const calls = yield* all(path, StoredEvent, { "types[]": "agent.mcp_tool_use" })
				const acts = new Set(
					calls.flatMap((event) =>
						event.mcp_server_name === DOOR_SERVER &&
						(event.name === "act" || event.name === "act_many")
							? [event.id]
							: [],
					),
				)
				if (acts.size === 0) {
					return []
				}
				const results = yield* all(path, StoredEvent, { "types[]": "agent.mcp_tool_result" })
				return results.flatMap((event) =>
					event.mcp_tool_use_id !== undefined && acts.has(event.mcp_tool_use_id)
						? [textOf(event.content)]
						: [],
				)
			}).pipe(
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.succeed([]),
				),
			)

		/**
		 * What each turn of a session cost, oldest first, from the host's receipts: all of its turns, or
		 * those from `from` on. A request with no price is counted as one, never given a rate, and so is
		 * one that has not settled. A session the host does not have fails with its 404.
		 */
		const turnCosts = (
			session: string,
			from: number | null,
		): Effect.Effect<ReadonlyArray<TurnCost>, CheckfuError> =>
			Effect.gen(function* () {
				const turns = new Map<number, TurnCost>()
				let last: { readonly spent: TurnTokens; readonly by: Receipt } | undefined
				let older = false
				const { more } = yield* pagesOf(`/v1/sessions/${session}/usage/requests`, Receipt, {
					params: { order: "desc" },
					onPage: (receipts, pages) => {
						for (const receipt of receipts) {
							const { turn, started_at, settled_at, cost } = receipt
							const spent = spentBy(receipt)
							// a turn ends on its own agent's request, so its helpers' are never the newest
							if (last === undefined && spent !== undefined && !receipt.id?.startsWith(COMPACTS)) {
								last = { spent, by: receipt }
							}
							if (from !== null && turn < from) {
								older = true
							} else {
								const sum = turns.get(turn)
								const together = spentWith(sum?.spent, spent)
								turns.set(turn, {
									...(together === undefined ? {} : { spent: together }),
									turn,
									micros:
										cost.micro_usd === null
											? (sum?.micros ?? null)
											: (sum?.micros ?? 0) + Math.round(cost.micro_usd),
									unpriced: (sum?.unpriced ?? 0) + (cost.micro_usd === null ? 1 : 0),
									at: Math.max(sum?.at ?? 0, Date.parse(settled_at ?? started_at)),
								})
							}
						}
						// newest first: once the turns before `from` are reached, the rest is older still
						return !older && pages < PAGES_MOST
					},
				})
				const context =
					last === undefined
						? undefined
						: {
								used: last.spent.input + last.spent.output + last.spent.cached,
								size: yield* windowOf(last.by),
							}
				const read = [...turns.values()]
					.toSorted((one, other) => one.turn - other.turn)
					.map((turn, at, all) =>
						context !== undefined && at === all.length - 1 ? { ...turn, context } : turn,
					)
				// more than is read at once: the oldest turn read came to at least this
				return !more || older
					? read
					: read.map((turn, at) => (at === 0 ? { ...turn, unpriced: turn.unpriced + 1 } : turn))
			})

		/**
		 * What a session spent on its model, as the host priced each request. Where it had no price
		 * for some, its requests are read one by one and those counted at the stated rate. A session
		 * it no longer has says nothing.
		 */
		const sessionSpend = (session: string): Effect.Effect<SessionSpend, CheckfuError> =>
			Effect.gen(function* () {
				const usage = yield* json(
					SessionSpent,
					HttpClientRequest.get(`/v1/sessions/${session}/usage`),
				)
				const tokens = usage.recorded_usage.input_tokens + usage.recorded_usage.output_tokens
				if (usage.unpriced_requests === 0) {
					const micros = usage.known_cost_micro_usd ?? 0
					return { tokens, micros, priced: micros > 0 }
				}
				const requests = yield* all(`/v1/sessions/${session}/usage/requests`, RequestSpent)
				return {
					tokens,
					priced: false,
					micros: requests.reduce(
						(micros, { cost, usage: used }) =>
							micros +
							(cost.micro_usd ??
								unpriced(used?.input_tokens ?? 0, used?.output_tokens ?? 0).micros),
						0,
					),
				}
			}).pipe(
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.succeed({ ...NOTHING, priced: false }),
				),
			)

		/**
		 * What a session's turn waits on, when it stopped to ask: each tool call that wants a yes,
		 * by the id the answer names, with the tool and what it was called with. None when it is not
		 * waiting, and none that an answer was already sent for.
		 */
		const asks = (session: string): Effect.Effect<ReadonlyArray<HostAsk>, CheckfuError> =>
			Effect.gen(function* () {
				let requested: ReadonlySet<string> | undefined
				// A null entry is accounted for: an answer can precede the status in descending order.
				const calls = new Map<string, HostAsk | null>()
				const complete = () =>
					requested !== undefined && Array.from(requested).every((id) => calls.has(id))
				const { more } = yield* pagesOf(`/v1/sessions/${session}/events`, StoredEvent, {
					params: { order: "desc" },
					repeated: [
						["types[]", "session.status_running"],
						["types[]", "session.status_idle"],
						["types[]", "session.status_terminated"],
						["types[]", "agent.tool_use"],
						["types[]", "agent.mcp_tool_use"],
						["types[]", "agent.custom_tool_use"],
						["types[]", "user.tool_confirmation"],
						["types[]", "user.custom_tool_result"],
					],
					onPage: (events, pages) => {
						if (requested === undefined) {
							const status = events.find((event) => event.type.startsWith("session.status_"))
							if (status !== undefined) {
								requested = new Set(restsOnAYes(status) ? status.stop_reason?.event_ids : [])
							}
						}
						for (const event of events) {
							if (event.type === "user.tool_confirmation" && event.tool_use_id !== undefined) {
								calls.set(event.tool_use_id, null)
							} else if (
								event.type === "user.custom_tool_result" &&
								event.custom_tool_use_id !== undefined
							) {
								calls.set(event.custom_tool_use_id, null)
							} else if (requested?.has(event.id) && !calls.has(event.id)) {
								const form = formOf(event)
								const server = event.mcp_server_name ?? undefined
								if (form !== undefined && server !== undefined) {
									calls.set(event.id, { id: event.id, tool: FORM_TOOL, input: "", server, form })
								} else if (
									event.type === "agent.custom_tool_use" &&
									event.name !== ASK_TOOL &&
									event.name !== PROPOSE_PLAN_TOOL
								) {
									calls.set(event.id, null)
								} else if (
									event.type === "agent.tool_use" ||
									event.type === "agent.mcp_tool_use" ||
									event.type === "agent.custom_tool_use"
								) {
									const given =
										event.type === "agent.mcp_tool_use" && isAppServer(server)
											? Option.getOrUndefined(decodeGiven(event.input))
											: undefined
									calls.set(event.id, {
										id: event.id,
										tool: event.name ?? "a tool",
										input: askInput(event.input, event.name),
										...(server === undefined ? {} : { server }),
										...(given === undefined ? {} : { given }),
									})
								}
							}
						}
						return pages < PAGES_MOST && !complete()
					},
				})
				if (!complete() && (more || requested !== undefined)) {
					return yield* new CheckfuError({
						status: 502,
						message:
							"The agent service did not return all the events needed to read pending questions.",
					})
				}
				const held = Array.from(requested ?? []).flatMap((id) => calls.get(id) ?? [])
				return held.some(({ given }) => given !== undefined) && !(yield* hostCan).editedInput
					? held.map(({ given: _, ...ask }) => ask)
					: held
			})

		/**
		 * The tool a session's agent last called, by name: what a turn that stopped to ask for a
		 * yes wanted the yes for. None when it called nothing the host names.
		 */
		const wanted = (session: string) =>
			Effect.map(
				json(
					Page(StoredEvent),
					HttpClientRequest.get(`/v1/sessions/${session}/events`).pipe(
						HttpClientRequest.setUrlParam("order", "desc"),
						HttpClientRequest.setUrlParam("limit", "5"),
						HttpClientRequest.appendUrlParam("types[]", "agent.tool_use"),
						HttpClientRequest.appendUrlParam("types[]", "agent.mcp_tool_use"),
					),
				),
				({ data }): string | null => data.find((event) => event.name !== undefined)?.name ?? null,
			)

		/**
		 * What was said in a session, oldest first, from the message that opened the turn of place
		 * `after`; with none, as much of its newest as is kept of one conversation (Said.ts).
		 */
		const wordsSaid = (
			session: string,
			after: number | null,
		): Effect.Effect<ReadonlyArray<CodeEvent>, CheckfuError> =>
			Effect.gen(function* () {
				const events: Array<CodeEvent> = []
				let size = 0
				yield* pagesOf(`/v1/sessions/${session}/events`, StoredEvent, {
					params: { order: "desc" },
					repeated: SAID_TYPES.map((type) => ["types[]", type] as const),
					onPage: (stored, pages) => {
						const page = stored.map(codeEventOf)
						events.push(...page)
						size += page.reduce(
							(sum, { text }) => sum + Math.min(text.length, SAID_MESSAGE_MOST),
							0,
						)
						const reached =
							after === null
								? size >= SAID_IN_ONE_MOST
								: page.some(({ type, seq }) => type === "user.message" && seq <= after)
						return !reached && pages < PAGES_MOST
					},
				})
				return events.toReversed()
			})

		/** A conversation as whoever started it from outside kira reads it: its turn, and its bot's words after a place. */
		const askedSince = (
			session: string,
			after: number,
		): Effect.Effect<AskedReading, CheckfuError> =>
			Effect.gen(function* () {
				const events: Array<typeof StoredEvent.Type> = []
				yield* pagesOf(`/v1/sessions/${session}/events`, StoredEvent, {
					params: { order: "desc" },
					repeated: [
						"user.message",
						"agent.message",
						"session.status_running",
						"session.status_idle",
						"session.status_terminated",
					].map((type) => ["types[]", type] as const),
					onPage: (stored, pages) => {
						events.push(...stored)
						return stored.every(({ seq }) => seq > after) && pages < PAGES_MOST
					},
				})
				const status = events.find(({ type }) => type.startsWith("session.status_"))
				const heard = events.find(({ type }) => type === "user.message")
				// at rest only if nothing was said to it since: a message just taken has yet to start its turn
				const rests =
					status?.type === "session.status_idle" && (heard === undefined || heard.seq < status.seq)
				return {
					turn:
						status?.type === "session.status_terminated" ? "ended" : rests ? "ready" : "working",
					asks: rests && restsOnAYes(status),
					said: events
						.flatMap(({ type, seq, content, created_at }) => {
							const text = type === "agent.message" && seq > after ? textOf(content) : ""
							return text.trim() === "" ? [] : [{ seq, text, at: created_at ?? null }]
						})
						.toReversed(),
				}
			})

		/**
		 * A session's tool calls and their results, oldest first, as kira's feed
		 * events: what its changes are read from. At most CHANGE_EVENTS_READ, a
		 * page of 100 at a time; `more` says the session had others after them.
		 */
		const calls = (session: string) =>
			Effect.gen(function* () {
				const events: Array<CodeEvent> = []
				const { more } = yield* pagesOf(`/v1/sessions/${session}/events`, StoredEvent, {
					params: { order: "asc" },
					repeated: [
						["types[]", "agent.tool_use"],
						["types[]", "agent.tool_result"],
					],
					onPage: (stored) => {
						events.push(...stored.map(codeEventOf))
						return events.length < CHANGE_EVENTS_READ
					},
				})
				return { events, more }
			})

		/**
		 * Sends events to a session. With `once`, the host takes them once however often they are
		 * sent under it: a send that ran out of time may have landed, and what is sent again by
		 * itself (not by a person pressing send) must not reach the agent twice.
		 */
		const post = (session: string, events: ReadonlyArray<unknown>, once?: string) =>
			send(
				HttpClientRequest.post(`/v1/sessions/${session}/events`).pipe(
					once === undefined ? identity : HttpClientRequest.setHeader("idempotency-key", once),
					HttpClientRequest.bodyJsonUnsafe({ events }),
				),
			).pipe(Effect.asVoid)

		/**
		 * Sends what a person says, as several messages when it is too long for one. Those after the
		 * first are read in the turn it starts (`steer`) unless the caller says how they go, so the
		 * agent works from the whole. A release that does not know the field is sent it without, and
		 * reads what follows the first once that turn is over: the caller is told.
		 */
		const say = (
			session: string,
			text: string,
			how: {
				readonly before?: ReadonlyArray<unknown>
				readonly pictures?: ReadonlyArray<Picture>
				readonly once?: string | undefined
				readonly whileRunning?: WhileRunning | undefined
				readonly sent?: SentWith | undefined
				readonly notes?: ReadonlyArray<Told> | undefined
			},
		): Effect.Effect<"asked" | "without", CheckfuError> => {
			const pieces = messagesOf(text, how.sent ?? null)
			const [first] = pieces
			const bare =
				(first?.text.length ?? 0) + (how.sent === undefined ? 0 : sentWithBlock(how.sent).length)
			const mode = how.whileRunning ?? (pieces.length === 1 ? undefined : "steer")
			const base = toldWith(how.notes ?? [], MESSAGE_MOST - bare - 2)
			// the two reads of the host go together, so a host that does not answer holds the person's
			// words up once, not twice; room is kept for the line of files put back
			const length = bare + (base === null ? 0 : base.length + 2) + PUT_BACK_ROOM
			const go = (asked?: WhileRunning) =>
				Effect.all([putBackSince(session), lostIn(session, length)], { concurrency: 2 }).pipe(
					Effect.flatMap(([back, account]) => {
						const told = toldWith([...(how.notes ?? []), ...back], MESSAGE_MOST - bare - 2)
						return post(
							session,
							[
								...(how.before ?? []),
								...pieces.map((piece, index) =>
									index === 0
										? userMessage(piece.text, how.pictures, asked, account, piece.sent, told)
										: userMessage(piece.text, [], asked, null, piece.sent),
								),
							],
							how.once,
						)
					}),
					Effect.catchIf(
						(error) => how.once !== undefined && tookItAlready(error),
						() => Effect.void,
					),
				)
			if (mode === undefined) {
				return Effect.as(go(), "asked" as const)
			}
			const without = Effect.as(go(), "without" as const)
			return Effect.flatMap(hostCan, ({ whileRunning }) =>
				whileRunning
					? go(mode).pipe(
							Effect.as("asked" as const),
							Effect.catchIf(refusesWhileRunning, () => without),
						)
					: without,
			)
		}

		/** The calls of one of kira's own tools a session's agent made that nothing has answered, the newest first. */
		const unanswered = (session: string, tool: string) =>
			Effect.gen(function* () {
				const recent = yield* json(
					Page(StoredEvent),
					HttpClientRequest.get(`/v1/sessions/${session}/events`).pipe(
						HttpClientRequest.setUrlParam("order", "desc"),
						HttpClientRequest.setUrlParam("limit", "100"),
						HttpClientRequest.appendUrlParam("types[]", "agent.custom_tool_use"),
						HttpClientRequest.appendUrlParam("types[]", "user.custom_tool_result"),
					),
				)
				const answered = new Set(
					recent.data.flatMap((event) =>
						event.type === "user.custom_tool_result" && event.custom_tool_use_id !== undefined
							? [event.custom_tool_use_id]
							: [],
					),
				)
				return recent.data.filter(
					(event) =>
						event.type === "agent.custom_tool_use" &&
						event.name === tool &&
						// a connected server's tool may have the same name: its form is its person's to answer
						formOf(event) === undefined &&
						!answered.has(event.id),
				)
			})

		/**
		 * Answers the calls of the plan tool a session's agent has made and nothing has answered, each
		 * with an empty success so the turn goes on, once each however often this is asked. How many
		 * it answered, and how far the newest of those plans is (none when it answered no call).
		 */
		const answerPlans = (session: string) =>
			Effect.gen(function* () {
				const waiting = yield* unanswered(session, PLAN_TOOL)
				yield* Effect.forEach(
					waiting,
					(call) =>
						post(
							session,
							[{ type: "user.custom_tool_result", custom_tool_use_id: call.id, content: [] }],
							`kira-plan-${call.id}`,
						),
					{ concurrency: 1 },
				)
				const newest = waiting[0]
				const plan = newest === undefined ? null : planOf([codeEventOf(newest)])
				return { answered: waiting.length, plan: plan === null ? null : planProgress(plan) }
			})

		/**
		 * A session's events after `after`, as kira's feed: stored events, then live ones with the reply
		 * previewed as it's written, and what the agent thinks where `thoughts` asks. Checkfu ends each stream after a few minutes; the screen reconnects.
		 */
		const follow = (session: string, after: number, thoughts = false) =>
			Stream.unwrap(
				Effect.map(
					openStream(
						HttpClientRequest.get(`/v1/sessions/${session}/events/stream`).pipe(
							HttpClientRequest.setUrlParam("after", String(after)),
							HttpClientRequest.setUrlParam("event_deltas[]", "agent.message"),
							thoughts
								? HttpClientRequest.appendUrlParam("event_deltas[]", "agent.thinking")
								: identity,
							HttpClientRequest.setHeader("accept", "text/event-stream"),
						),
					),
					(response) =>
						response.status === 204
							? Stream.empty
							: response.stream.pipe(
									Stream.decodeText,
									Stream.pipeThroughChannel(Sse.decode()),
									// One event kira cannot read is left out, and said: failing the whole
									// stream on it would end the feed there, and the screen, asking again
									// from the event before it, would meet it again for ever.
									Stream.filterMapEffect((event) =>
										Option.match(readStreamData(event.data), {
											onSome: (data) => Effect.succeed(Result.succeed({ data })),
											onNone: () =>
												Effect.as(
													Effect.logWarning("host: an event could not be read and was left out", {
														session,
														event: event.id,
														kind: event.event,
													}),
													Result.fail(undefined),
												),
										}),
									),
								),
				),
			).pipe(
				Stream.mapAccum(
					(): Previews => new Map(),
					(previews, { data }): readonly [Previews, ReadonlyArray<CodeFeedItem>] => {
						if ("seq" in data) {
							previews.delete(data.id)
							return [previews, [{ _tag: "Event", event: codeEventOf(data) }]]
						}
						if (data.type === "event_start") {
							if (data.event.type === "agent.message") {
								previews.set(data.event.id, { text: "" })
							} else if (data.event.type === "agent.thinking") {
								previews.set(data.event.id, { text: "", thinking: true })
							}
							return [previews, []]
						}
						const before = previews.get(data.event_id) ?? { text: "" }
						const written = { ...before, text: before.text + (data.delta.content?.text ?? "") }
						previews.set(data.event_id, written)
						return [previews, [{ _tag: "Preview", id: data.event_id, ...written }]]
					},
				),
			)

		const makeBotEnvironment = (config: {
			readonly type: "cloud"
			readonly browser?: { readonly type: "cloud" }
		}) =>
			making(
				Created,
				HttpClientRequest.post("/v1/environments").pipe(
					HttpClientRequest.bodyJsonUnsafe({ name: BOT_ENVIRONMENT, config }),
				),
			)

		const findBotEnvironment = Effect.gen(function* () {
			const existing = (yield* all("/v1/environments", Environment)).find(
				(e) => e.name === BOT_ENVIRONMENT && !e.archived_at,
			)
			// bots' chats have a browser on the host; networking stays the host's default (the open web)
			const config = { type: "cloud", browser: { type: "cloud" } } as const
			// a release with no browsers can't read the setting: the bots' chats run without one
			const { browsers } = yield* hostCan
			if (existing === undefined) {
				const made = yield* makeBotEnvironment(browsers ? config : { type: "cloud" })
				return made.id
			}
			if (browsers && (existing.config?.browser ?? null) === null) {
				yield* send(
					HttpClientRequest.post(`/v1/environments/${existing.id}`).pipe(
						HttpClientRequest.bodyJsonUnsafe({ config }),
					),
				).pipe(
					// a chat without a browser is better than none: said in the log, and gone on from
					Effect.catchIf(
						(error) => error.status === 400,
						(error) =>
							Effect.logWarning(
								"host: the bots' environment could not be given a browser",
								faultOf(error),
							),
					),
				)
			}
			return existing.id
		})
		const botEnvironmentId = keptAs(`environment:${BOT_ENVIRONMENT}`, findBotEnvironment)

		/** A bot's model, and whose key pays for it. */
		const modelOf = (wanted: string | null) =>
			Effect.gen(function* () {
				const model = wanted ?? (yield* models)[0]
				if (model === undefined) {
					return yield* new CheckfuError({
						status: 409,
						message: "The agent service lists no model to run with.",
					})
				}
				return { id: model, provider: yield* providerOf(model) }
			})

		/**
		 * Makes a bot that lives in kira on the host: a vault that keeps the key it opens the door with,
		 * sent only to the door's address, and an agent with its instructions whose tools are the
		 * door's. kira asks before each change the bot makes, so the host lets every call through.
		 * Made again with the same bot, the host answers with the same vault and agent.
		 */
		/** Puts a key to a bot's door in a vault: a first one, or in place of the one it holds. */
		const doorKeyIn = (vault: string, url: string, key: string) =>
			Effect.gen(function* () {
				// Made again (its person tried again after a failure further on), the vault already
				// holds a door credential with the key of the try before. The host refuses a second
				// for the same address, so making another would fail every time: the one it holds is
				// given the new key instead. The board keeps only the newest key's digest.
				const held = (yield* all(`/v1/vaults/${vault}/credentials`, HeldCredential)).find(
					(credential) => credential.display_name === DOOR_CREDENTIAL,
				)
				yield* held === undefined
					? making(
							Created,
							HttpClientRequest.post(`/v1/vaults/${vault}/credentials`).pipe(
								HttpClientRequest.bodyJsonUnsafe({
									display_name: DOOR_CREDENTIAL,
									auth: {
										type: "static_secret",
										scope: { match: "exact", targets: [url] },
										send: { type: "header", name: "Authorization", value: "Bearer {token}" },
										token: key,
									},
								}),
							),
						)
					: json(
							Created,
							HttpClientRequest.post(`/v1/vaults/${vault}/credentials/${held.id}`).pipe(
								HttpClientRequest.bodyJsonUnsafe({ token: key }),
							),
						)
			})

		/**
		 * A vault that keeps a key to a bot's door, sent only to the door's address: a bot's own, or
		 * a teammate's for a bot its person shares. Made again under the same idempotency key, the
		 * host answers with the same vault, and its door credential takes the new key.
		 */
		const doorVault = (vaultFor: {
			readonly idempotency: string
			readonly name: string
			readonly metadata: Record<string, string>
			readonly url: string
			readonly key: string
		}) =>
			Effect.gen(function* () {
				const { url, key } = vaultFor
				const vault = yield* json(
					Created,
					HttpClientRequest.post("/v1/vaults").pipe(
						HttpClientRequest.setHeader("idempotency-key", vaultFor.idempotency),
						HttpClientRequest.bodyJsonUnsafe({
							display_name: vaultFor.name.slice(0, 200),
							metadata: vaultFor.metadata,
						}),
					),
				)
				yield* doorKeyIn(vault.id, url, key)
				return vault.id
			})

		/** All a bot's tools, or the door's alone where the release has no browser or web tools. */
		const botToolsHere = ({
			mode = "free",
			toolsOff = [],
			secrets = false,
			sites = [],
		}: Partial<BotOnHost> = {}) =>
			Effect.map(hostCan, ({ botTools: web }) =>
				web
					? { tools: botToolsFor(mode, toolsOff, secrets, sites.length > 0), doorOnly: false }
					: { tools: doorTools, doorOnly: true },
			)
		const makeBot = (bot: BotOnHost, door: string, key: string) =>
			Effect.gen(function* () {
				const url = `${door.replace(/\/+$/u, "")}${BOT_DOOR_PATH}`
				const model = yield* modelOf(bot.model)
				const modelKey = yield* keyFor(model.provider)
				// SEEN: made again on a host that kept the first keys, it was refused as a key reused
				const again = bot.again === undefined || bot.again === null ? "" : `-again-${bot.again}`
				const vault = yield* doorVault({
					idempotency: `kira-bot-vault-${bot.kiraId}${again}`,
					name: `Kira bot: ${bot.name}`,
					metadata: { kira_bot: bot.kiraId },
					url,
					key,
				})
				const { tools, doorOnly } = yield* botToolsHere(bot)
				const effort = (yield* hostCan).botEffort ? (bot.effort ?? null) : null
				const agent = yield* json(
					Created,
					HttpClientRequest.post("/v1/agents").pipe(
						HttpClientRequest.setHeader(
							"idempotency-key",
							`kira-bot-agent-${bot.kiraId}${doorOnly ? "-door" : ""}${again}`,
						),
						HttpClientRequest.bodyJsonUnsafe({
							name: bot.name.slice(0, 200),
							model: {
								id: model.id,
								...(modelKey === null ? {} : { provider_credential_id: modelKey }),
								...(effort === null ? {} : { effort }),
							},
							system: botSystem(bot, doorOnly),
							metadata: { kira: "bot", kira_bot: bot.kiraId },
							mcp_servers: [{ type: "url", name: DOOR_SERVER, url }],
							tools,
						}),
					),
				)
				return { agent: agent.id, vault }
			})

		/**
		 * A teammate's key to a bot its person shares, in a vault of its own: their chats start with
		 * it, so in them the bot acts for the teammate. The host's agent is the bot's, unchanged.
		 * `life` names the board's key row for this life of it, and nothing of the teammate's
		 * address: asked again for the same life, the host answers with the same vault; a new life,
		 * a new one. `kept` is the vault a key of theirs was in before: the new key goes there, so the
		 * chats that began with it have it too. One the host no longer has is made anew.
		 */
		const makeTeammateKey = (
			bot: { readonly kiraId: string; readonly name: string },
			life: string,
			door: string,
			key: string,
			kept: string | null,
		) => {
			const url = `${door.replace(/\/+$/u, "")}${BOT_DOOR_PATH}`
			const inNew = (idempotency: string) =>
				doorVault({
					idempotency,
					name: `Kira bot: ${bot.name}, a teammate's key`,
					metadata: { kira_bot: bot.kiraId, kira_key: life },
					url,
					key,
				})
			const first = `kira-bot-teammate-vault-${bot.kiraId}-${life}`
			return kept === null
				? inNew(first)
				: doorKeyIn(kept, url, key).pipe(
						Effect.as(kept),
						Effect.catchIf(
							(error) => forgets(error, [kept]),
							// under the first name the host would answer with the vault it no longer has
							() => inNew(`${first}-after-${kept}`),
						),
					)
		}

		/**
		 * The workspace's own vault on the host, at its door: where a connection owned by the
		 * workspace keeps its credential. Made once; asked again, the host answers with the same.
		 */
		const workspaceVault = (door: string, key: string) =>
			doorVault({
				idempotency: "kira-workspace-vault",
				name: "kira workspace vault",
				metadata: { kira_workspace: "workspace" },
				url: door,
				key,
			})

		/** Deletes a vault the board let go, its keys with it. One already gone is done. */
		const dropVault = (vault: string) =>
			send(HttpClientRequest.delete(`/v1/vaults/${vault}`)).pipe(
				Effect.asVoid,
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.void,
				),
			)

		/** Makes the folder a bot keeps its files for one person in. The same attempt is the same folder. */
		const makeFolder = (attempt: string) =>
			Effect.map(
				json(
					Created,
					HttpClientRequest.post("/v1/memory_stores").pipe(
						HttpClientRequest.setHeader("idempotency-key", attempt),
						HttpClientRequest.bodyJsonUnsafe({
							name: KEPT_NAME,
							description: "Your own working files, kept between conversations.",
							metadata: { kira: "bot_folder" },
						}),
					),
				),
				({ id }) => id,
			)

		/** Deletes a folder of kept files the board let go. One already gone is done. */
		const dropFolder = (folder: string) =>
			send(HttpClientRequest.delete(`/v1/memory_stores/${folder}`)).pipe(
				Effect.asVoid,
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.void,
				),
			)

		/**
		 * Archives the agent of a bot deleted for good: it starts nothing more, and what was said with
		 * it stays readable. The host answers the same for one already archived; one it does not know
		 * is done too.
		 */
		const archiveAgent = (agent: string) =>
			send(HttpClientRequest.post(`/v1/agents/${agent}/archive`)).pipe(
				Effect.asVoid,
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.void,
				),
			)

		/**
		 * Keeps an automation's secret in a vault of its own, bound to its address and its header. No
		 * session is ever given that vault: only a workflow's request names it, and the host writes
		 * the header as the request goes out. The value is in this one request and nowhere else.
		 */
		const makeSecret = (secret: NewSecret, value: Redacted.Redacted) =>
			Effect.gen(function* () {
				const { id: vault } = yield* making(
					Created,
					HttpClientRequest.post("/v1/vaults").pipe(
						HttpClientRequest.bodyJsonUnsafe({
							display_name: `kira automation secret: ${secret.name}`,
							metadata: { kira: "automation_secret" },
						}),
					),
				)
				const { id: credential } = yield* making(
					Created,
					HttpClientRequest.post(`/v1/vaults/${vault}/credentials`).pipe(
						HttpClientRequest.bodyJsonUnsafe({
							display_name: secret.name,
							auth: {
								type: "static_secret",
								scope: { match: "prefix", targets: [secret.site] },
								send: { type: "header", name: secret.header, value: `${secret.before}{token}` },
								token: Redacted.value(value),
							},
						}),
					),
				).pipe(
					// refused: the vault made for it holds nothing, and goes. One that stays is empty
					Effect.tapError(() => Effect.ignore(dropVault(vault))),
				)
				return { vault, credential }
			})

		/** Gives a kept secret a new value, bound as it was; false when the host no longer has it. */
		const replaceSecret = (
			held: { readonly vault: string; readonly credential: string },
			value: Redacted.Redacted,
		) =>
			send(
				HttpClientRequest.post(`/v1/vaults/${held.vault}/credentials/${held.credential}`).pipe(
					HttpClientRequest.bodyJsonUnsafe({ token: Redacted.value(value) }),
				),
			).pipe(
				Effect.as(true),
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.succeed(false),
				),
			)

		/**
		 * Puts a key for a connection's server in its bot's own vault, bound to that address alone, and
		 * says who set it. The value is in this one request and nowhere else. Answers the credential.
		 */
		const addKey = (
			vault: string,
			key: {
				readonly connection: Pick<Connection, "id" | "server">
				readonly header: string
				readonly before: string
				readonly by: string
			},
			value: Redacted.Redacted,
		) =>
			making(
				Created,
				HttpClientRequest.post(`/v1/vaults/${vault}/credentials`).pipe(
					HttpClientRequest.bodyJsonUnsafe({
						display_name: `Key for ${key.connection.server}`.slice(0, 200),
						metadata: {
							kira_key: "connection",
							[KEPT_FOR]: key.connection.id,
							kira_set_by: key.by.slice(0, 100),
						},
						auth: {
							type: "static_secret",
							scope: { match: "exact", targets: [key.connection.server] },
							send: { type: "header", name: key.header, value: `${key.before}{token}` },
							token: Redacted.value(value),
						},
					}),
				),
			).pipe(Effect.map(({ id }) => id))

		/**
		 * Makes a channel that hears one person, by their own ID in the chat app. A channel serves the
		 * whole of the app's workspace, and one that isn't told who may write hears everyone in it, each
		 * under this member's vaults: one the service doesn't say hears only them is taken away again.
		 */
		const bindFor = (sender: string, channel: Readonly<Record<string, Schema.Json | undefined>>) =>
			newlyKeyed(
				BoundChannel,
				HttpClientRequest.post("/v1/inbound_channels").pipe(
					HttpClientRequest.bodyJsonUnsafe({
						...channel,
						senders: { type: "listed", ids: [sender] },
					}),
				),
			).pipe(
				Effect.tap(({ id, senders }) =>
					hearsOnly(senders, sender)
						? Effect.void
						: Effect.andThen(
								revokeChannel(id),
								Effect.fail(
									new CheckfuError({ status: 422, message: "The channel would hear everyone" }),
								),
							),
				),
			)

		/**
		 * Binds an agent to one member of a team chat app: what they write to the app starts the agent
		 * with `vault`, their own. `signing` is the app's signing secret, `credential` the app's
		 * token in that vault; neither is kept here, and nothing the service answers is repeated, as it
		 * can repeat what it was sent.
		 */
		const bindChannel = (options: {
			readonly type: string
			readonly agent: string
			readonly vault: string
			readonly credential: string
			/** the member's own ID in the chat app: only what they write is heard */
			readonly sender: string
			readonly application: string
			readonly team: string
			readonly signing: Redacted.Redacted
		}) =>
			Effect.gen(function* () {
				const environment_id = yield* botEnvironmentId
				return yield* bindFor(options.sender, {
					type: options.type,
					agent_id: options.agent,
					environment_id,
					application_id: options.application,
					team_id: options.team,
					credential: { vault_id: options.vault, credential_id: options.credential },
					vault_ids: [options.vault],
					signing_secret: Redacted.value(options.signing),
				})
			})

		/**
		 * Has a channel hear its one person, or nobody (null) until it is told again: its token, its
		 * conversations and its address stay as they are, and what is written meanwhile is dropped by the
		 * service. Nobody is "linked", which admits only people linked on the service itself: kira links none.
		 */
		const hearing = (channel: string, sender: string | null): Effect.Effect<void, CheckfuError> =>
			json(
				ChannelHears,
				HttpClientRequest.post(`/v1/inbound_channels/${encodeURIComponent(channel)}`).pipe(
					HttpClientRequest.bodyJsonUnsafe({
						senders: sender === null ? { type: "linked" } : { type: "listed", ids: [sender] },
					}),
				),
			).pipe(
				Effect.filterOrFail(
					({ senders }) =>
						sender === null ? senders?.type === "linked" : hearsOnly(senders, sender),
					() =>
						new CheckfuError({ status: 422, message: "The channel did not say who it hears now" }),
				),
				Effect.asVoid,
			)

		/** When a channel's conversations last had a message: what is shown of what came in by it. */
		const channelConversations = (channel: string) =>
			json(
				ChannelConversations,
				HttpClientRequest.get(
					`/v1/inbound_channels/${encodeURIComponent(channel)}/conversations`,
				).pipe(HttpClientRequest.setUrlParams({ limit: "20" })),
			).pipe(Effect.map(({ data }) => data))

		const channelRead = (channel: string) =>
			json(
				ChannelRead,
				HttpClientRequest.get(`/v1/inbound_channels/${encodeURIComponent(channel)}`),
			)

		/** What is left to do in the app's settings for a channel to hear anything: the service's steps. */
		const channelSteps = (channel: string) =>
			Effect.map(channelRead(channel), ({ setup }) => setup?.steps ?? [])

		/**
		 * Binds the project's code agent to one member of a team chat app: its
		 * environment, its repository, and the vaults a session of the project is given (its own and the
		 * repository's access), with the member's own vault (which holds the app's token) beside them.
		 * Nobody else's vault. A channel takes no machine credential: the repository is cloned with
		 * what those vaults give.
		 */
		const bindProjectChannel = (options: {
			readonly type: string
			readonly project: string
			readonly repo: string | null
			readonly environment: string | null
			/** the project's own vaults, as its sessions get them */
			readonly vaults: ReadonlyArray<string>
			readonly model: string
			/** the member's own vault, and the app's token in it */
			readonly vault: string
			readonly credential: string
			/** the member's own ID in the chat app: only what they write is heard */
			readonly sender: string
			readonly application: string
			readonly team: string
			readonly signing: Redacted.Redacted
		}) =>
			Effect.gen(function* () {
				const agent = yield* agentFor(options.model, "never")
				const environment_id = options.environment ?? (yield* environmentId)
				const access =
					options.repo === null ? [] : yield* accessFor([options.repo], options.project)
				const vaultIds = [
					...new Set([options.vault, ...options.vaults, ...access.map(({ vault }) => vault)]),
				]
				const bound = yield* bindFor(options.sender, {
					type: options.type,
					agent_id: agent,
					environment_id,
					application_id: options.application,
					team_id: options.team,
					credential: { vault_id: options.vault, credential_id: options.credential },
					vault_ids: vaultIds,
					signing_secret: Redacted.value(options.signing),
					...(options.repo === null
						? {}
						: { resources: [{ type: "github_repository", url: options.repo }] }),
				})
				return { ...bound, agent }
			})

		/** A vault of a member's own for a project's chat app: the app's token goes here and nowhere else. */
		const memberVault = (project: string, member: string) =>
			json(
				Created,
				HttpClientRequest.post("/v1/vaults").pipe(
					HttpClientRequest.setHeader("idempotency-key", `kira-chat-vault-${project}-${member}`),
					HttpClientRequest.bodyJsonUnsafe({
						display_name: `Kira chat app: ${project}`.slice(0, 200),
						metadata: { kira: "chat_app_vault", kira_project: project },
					}),
				),
			).pipe(Effect.map(({ id }) => id))

		/** What the service says of a session: its agent, and whether kira made it. */
		const sessionOwner = (session: string) =>
			json(SessionOwner, HttpClientRequest.get(`/v1/sessions/${encodeURIComponent(session)}`))

		/**
		 * Ends a bound channel: no message in it starts the agent again, and the app's token leaves the
		 * vault it was put in. The token goes first, so a try that failed between the two still finds it
		 * by the channel. One already gone is done.
		 */
		const revokeChannel = (channel: string) =>
			channelRead(channel).pipe(
				Effect.flatMap(({ credential }) =>
					credential === undefined || credential === null
						? Effect.void
						: removeKey(credential.vault_id, credential.credential_id),
				),
				Effect.andThen(
					send(HttpClientRequest.delete(`/v1/inbound_channels/${encodeURIComponent(channel)}`)),
				),
				Effect.asVoid,
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.void,
				),
			)

		/**
		 * Gives a vault the token of a catalogue app (a chat app's bot token), which the service checks and
		 * binds to that app's own addresses. The token is in this one request and nowhere else; what the
		 * service answers of a refusal is not repeated. Answers the credential.
		 */
		const addCatalogCredential = (
			vault: string,
			app: {
				readonly service: string
				readonly credential: string
				readonly by: string
				/** one for each press: sent again after a lost answer, it is the same credential, never a second */
				readonly attempt: string
			},
			token: Redacted.Redacted,
		) =>
			// under the press's own key, not one made for the call: asked again after a lost answer, it is the
			// same credential the service already holds, never a second
			json(
				Created,
				HttpClientRequest.post(`/v1/vaults/${vault}/catalog_credentials`).pipe(
					HttpClientRequest.setHeader("idempotency-key", app.attempt),
					HttpClientRequest.bodyJsonUnsafe({
						service: app.service,
						credential: app.credential,
						token: Redacted.value(token),
						metadata: { kira_key: "chat_app", kira_set_by: app.by.slice(0, 100) },
					}),
				),
			).pipe(Effect.map(({ id }) => id))

		/**
		 * Keeps the tokens of an account sign-in at an app's server in its bot's own vault, bound to that
		 * server's address, with what the service needs to refresh them. The tokens are in this one request
		 * and nowhere else; what the service answers of a refusal is not repeated. Answers the credential.
		 */
		const addOAuthCredential = (
			vault: string,
			grant: {
				readonly connection: Pick<Connection, "id" | "server">
				readonly by: string
				/** one for each sign-in: sent again after a lost answer, it is the same credential, never a second */
				readonly attempt: string
				readonly clientId: string
				readonly tokenEndpoint: string
				readonly scope: string | null
				readonly resource: string | null
				/** when the access token ends, if the app said */
				readonly expiresAt: string | null
			},
			tokens: {
				readonly access: Redacted.Redacted
				readonly refresh: Redacted.Redacted | undefined
			},
		) =>
			json(
				Created,
				HttpClientRequest.post(`/v1/vaults/${vault}/credentials`).pipe(
					HttpClientRequest.setHeader("idempotency-key", grant.attempt),
					HttpClientRequest.bodyJsonUnsafe({
						display_name: `Sign-in for ${grant.connection.server}`.slice(0, 200),
						metadata: {
							kira_key: "oauth",
							[KEPT_FOR]: grant.connection.id,
							kira_set_by: grant.by.slice(0, 100),
						},
						auth: {
							type: "mcp_oauth",
							mcp_server_url: grant.connection.server,
							access_token: Redacted.value(tokens.access),
							expires_at: grant.expiresAt,
							...(tokens.refresh === undefined
								? {}
								: {
										refresh: {
											refresh_token: Redacted.value(tokens.refresh),
											token_endpoint: grant.tokenEndpoint,
											client_id: grant.clientId,
											token_endpoint_auth: "none",
											scope: grant.scope,
											resource: grant.resource,
										},
									}),
						},
					}),
				),
			).pipe(Effect.map(({ id }) => id))

		/** Takes a key away: archived on the host, which then holds nothing of it. One already gone is done. */
		const removeKey = (vault: string, credential: string) =>
			send(HttpClientRequest.post(`/v1/vaults/${vault}/credentials/${credential}/archive`)).pipe(
				Effect.asVoid,
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.void,
				),
			)

		/**
		 * Keeps a skill on the host: an artifact of its files, or a new version of the one it has.
		 * Asked again for the same words it answers the same, so a lost answer makes nothing twice.
		 */
		const putSkill = (
			skill: {
				readonly id: string
				readonly name: string
				readonly file: string
				readonly files: ReadonlyArray<{
					readonly path: string
					readonly encoding: "utf8" | "base64"
					readonly content: string
				}>
			},
			digest: string,
			kept: SkillKept | null,
		) => {
			const files = [{ path: SKILL_FILE, content: skill.file }, ...skill.files]
			const make = (after: string) =>
				json(
					ArtifactAt,
					HttpClientRequest.post("/v1/artifacts").pipe(
						HttpClientRequest.setHeader(
							"idempotency-key",
							`kira-skill-${skill.id}-${digest.slice(0, 16)}${after}`,
						),
						HttpClientRequest.bodyJsonUnsafe({ name: skill.name, files }),
					),
				).pipe(Effect.map(({ id, version }) => ({ artifact: id, version })))
			if (kept === null) {
				return make("")
			}
			const path = `/v1/artifacts/${kept.artifact}`
			const next = (version: number) =>
				json(
					VersionMade,
					HttpClientRequest.post(`${path}/versions`).pipe(
						HttpClientRequest.bodyJsonUnsafe({ version, files }),
					),
				).pipe(Effect.map((made) => ({ artifact: kept.artifact, version: made.version })))
			return next(kept.version).pipe(
				// a version of it was made and its answer lost: the next is made after that one
				Effect.catchIf(
					(error) => error._tag === "CheckfuError" && error.status === 409,
					() =>
						Effect.flatMap(json(ArtifactAt, HttpClientRequest.get(path)), ({ version }) =>
							next(version),
						),
				),
				// the host no longer has it: made there again, as new
				Effect.catchIf(
					(error) => forgets(error, [kept.artifact]),
					() => make(`-after-${kept.artifact}`),
				),
			)
		}

		/** Tells the host a bot's new name, instructions, model, mode or tools: a new version of its agent. */
		const updateBot = (
			agent: string,
			bot: BotOnHost,
			/**
			 * The servers its person connected to it: the door, then each, with its tools. Given, the
			 * agent holds exactly these (so a connection that went is gone from it too) and nothing else of
			 * it changes; left out, it is told what it is, and its servers and their tools stay as they
			 * were. A host that cannot read tools named so is told the door alone.
			 */
			apps?: {
				readonly door: string
				readonly connections: ReadonlyArray<AgentConnection>
				/** which credential signs in each: an agent keeps none, its conversations are given them */
				readonly signIns: ReadonlyArray<SignIn>
			},
		) =>
			Effect.gen(function* () {
				const { tools, doorOnly } = yield* botToolsHere(bot)
				const change = (version: number, body: AgentChange) =>
					send(
						HttpClientRequest.post(`/v1/agents/${agent}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ version, ...body }),
						),
					)
				const heldNow = json(AgentHeld, HttpClientRequest.get(`/v1/agents/${agent}`))
				if (apps !== undefined) {
					yield* onceMore(() =>
						Effect.flatMap(heldNow, ({ version }) =>
							change(
								version,
								doorOnly
									? { tools }
									: {
											system: botSystem(bot, doorOnly, apps.connections),
											mcp_servers: [
												{
													type: "url",
													name: DOOR_SERVER,
													url: `${apps.door.replace(/\/+$/u, "")}${BOT_DOOR_PATH}`,
												},
												...serversOf(apps.connections),
											],
											tools: [...tools, ...toolsetsOf(apps.connections)],
										},
							),
						),
					)
					return
				}
				const model = yield* modelOf(bot.model)
				const { botEffort } = yield* hostCan
				yield* onceMore(() =>
					Effect.gen(function* () {
						const held = yield* heldNow
						// another model may be another provider's, whose key the one it has is not
						const pinned =
							held.model?.id === model.id ? held.model.provider_credential_id : undefined
						const key = yield* keyFor(model.provider, pinned)
						yield* change(held.version, {
							name: bot.name.slice(0, 200),
							// null, not left out: left out, the host keeps a key that is gone
							model: {
								id: model.id,
								provider_credential_id: key,
								...(botEffort ? { effort: bot.effort ?? null } : {}),
							},
							system: botSystem(bot, doorOnly, appsOfTools(held.tools)),
							...(bot.skills === undefined
								? {}
								: {
										skills: bot.skills.map(({ artifact, version }) => ({
											type: "skill",
											artifact_id: artifact,
											version,
										})),
									}),
							// its connections' tools are told with its connections: they stay as they are
							tools: [...tools, ...(held.tools ?? []).filter((tool) => !isBots(tool))],
						})
					}),
				)
			})

		/**
		 * Starts a chat's session with its first message, as the bot's agent, with the vault its door
		 * key is in. `attempt` is the idempotency key, as for a coding session.
		 */
		const startChat = (options: {
			readonly kiraId: string
			readonly attempt: string
			readonly agent: string
			readonly vault: string
			readonly title: string
			readonly text: string
			/** what kira tells the bot before it, in a message of its own */
			readonly about?: string | undefined
			/** what goes with `text` when it is not only a person's words (SentWith.ts) */
			readonly sent?: SentWith | undefined
			/** what kira tells the bot beside `text` (ToldWith.ts) */
			readonly notes?: ReadonlyArray<Told> | undefined
			/** files already on the host, each placed in the session's uploads at its path */
			readonly files?: ReadonlyArray<{ readonly file: string; readonly path: string }>
			/** the bot's folder of kept files for this person, which it reads and writes */
			readonly folder?: string | null
			/**
			 * A teammate's chat on a bot that is not theirs: its session holds the door alone, whatever
			 * the bot's agent holds of its owner's connections. Its vault is theirs, and has no keys of
			 * the owner's either.
			 */
			readonly teammate?: {
				readonly door: string
				readonly mode: BotMode
				readonly toolsOff: ToolsOff
				readonly pagesHeld: boolean
				/** what the bot is told in place of what its agent is (bareSystem) */
				readonly system?: string | undefined
			}
			/** the sign-ins of its connected apps, each named: the vaults they are in are not the session's */
			readonly signIns?: ReadonlyArray<SignIn>
			/** the model it runs on in place of its agent's; null or left out for its agent's */
			readonly model?: string | null
		}) =>
			Effect.gen(function* () {
				const environment_id = yield* botEnvironmentId
				const { folder = null, model = null } = options
				const resources = [
					...(options.files ?? []).map(({ file, path }) => ({
						type: "file",
						file_id: file,
						mount_path: path,
					})),
					...(folder === null
						? []
						: [
								{
									type: "memory_store",
									memory_store_id: folder,
									access: "read_write",
									instructions: KEPT_WORDS,
								},
							]),
				]
				const opening = openingOf(options)
				const first = opening.findIndex(({ sent }) => sent?.kira?.kind !== "about")
				const words = opening[first]
				const room =
					words === undefined
						? 0
						: MESSAGE_MOST -
							words.text.length -
							(words.sent === null ? 0 : sentWithBlock(words.sent).length) -
							2
				const told = toldWith(options.notes ?? [], room)
				const session = yield* json(
					Created,
					HttpClientRequest.post("/v1/sessions").pipe(
						HttpClientRequest.setHeader("idempotency-key", options.attempt),
						HttpClientRequest.bodyJsonUnsafe({
							agent:
								options.teammate === undefined && model === null
									? options.agent
									: {
											type: "agent",
											id: options.agent,
											overrides: {
												...(model === null ? {} : { model }),
												// each is the whole list, in place of the agent's own
												...(options.teammate === undefined
													? {}
													: {
															...(options.teammate.system === undefined
																? {}
																: { system: options.teammate.system }),
															mcp_servers: [
																{
																	type: "url",
																	name: DOOR_SERVER,
																	url: `${options.teammate.door.replace(/\/+$/u, "")}${BOT_DOOR_PATH}`,
																},
															],
															tools: botToolsFor(
																options.teammate.mode,
																options.teammate.toolsOff,
																false,
																options.teammate.pagesHeld,
															),
														}),
											},
										},
							environment_id,
							title: options.title,
							metadata: { kira_chat: options.kiraId },
							vault_ids: [options.vault],
							...((options.signIns ?? []).length === 0
								? {}
								: { mcp_server_credentials: options.signIns }),
							...(resources.length > 0 ? { resources } : {}),
							initial_events: opening.map(({ text, sent }, index) =>
								userMessage(text, [], undefined, null, sent, index === first ? told : null),
							),
						}),
					),
				)
				return session.id
			})

		/**
		 * Asks a side question: a session made from a conversation's, as it stood when its last whole
		 * turn ended, with tools that only read. The conversation is left as it is. Answers the
		 * session and the last of the conversation's events in it. `attempt` is the idempotency key of
		 * each step, as for a fork.
		 */
		const askAside = (options: {
			readonly kiraId: string
			readonly attempt: string
			readonly from: string
			readonly title: string
			readonly text: string
			/** what its bot goes without */
			readonly toolsOff: ToolsOff
			/** whether each page it reads is held, for its bot's list of websites to answer */
			readonly pagesHeld: boolean
		}) =>
			Effect.gen(function* () {
				const { doorOnly } = yield* botToolsHere()
				const made = yield* json(
					Created,
					HttpClientRequest.post(`/v1/sessions/${options.from}/fork`).pipe(
						HttpClientRequest.setHeader("idempotency-key", options.attempt),
						HttpClientRequest.bodyJsonUnsafe({ title: options.title }),
					),
				)
				yield* send(
					HttpClientRequest.post(`/v1/sessions/${made.id}`).pipe(
						HttpClientRequest.bodyJsonUnsafe({
							// a host that reads no web has the door alone
							tools: asideToolsFor(options.toolsOff, options.pagesHeld).slice(
								0,
								doorOnly ? 1 : undefined,
							),
							metadata: { kira_chat: options.kiraId },
						}),
					),
				)
				// it holds the conversation's events, and its own begin after them. Sent again once the
				// question was asked, that is where kira's words before it are, not the end
				const told = (yield* newestStored(made.id, ["system.message"])).find(
					({ content }) => textOf(content) === ASIDE_CONTEXT,
				)
				const after =
					told === undefined ? ((yield* newestStored(made.id, [])).at(0)?.seq ?? 0) : told.seq - 1
				yield* say(made.id, options.text, {
					before: [{ type: "system.message", content: [{ type: "text", text: ASIDE_CONTEXT }] }],
					once: `kira-aside-${options.attempt}`,
				})
				return { run: made.id, after }
			})

		/**
		 * An automation's copy on Checkfu: made the first time with this digest as its idempotency key,
		 * so a lost answer never leaves two; after that its workflow is replaced. Agent steps run in
		 * kira's environment as its bot's own agent, with the vault its door key is in, when its bot
		 * lives in kira: so they can work in kira. Else as the agent of the first model the host lists.
		 */
		const twin = (options: {
			readonly kiraId: string
			readonly title: string
			readonly digest: string
			readonly checkfuId: string | null
			/** how many copies of it were let go before this one */
			readonly copiesGone: number
			readonly graph: Graph
			/** the bot's own agent and vault on the host, when it lives in kira */
			readonly as: { readonly agent: string; readonly vault: string } | null
		}) =>
			Effect.gen(function* () {
				const name = options.title.slice(0, 200)
				// as its bot: its agent, its vault, and the bots' environment, which has the browser its
				// agent's tools need
				const asBot =
					options.as === null
						? {}
						: {
								agent: options.as.agent,
								vault_ids: [options.as.vault],
								environment_id: yield* botEnvironmentId,
							}
				// its copy replaced; one the host no longer knows (a host replaced) is made again below
				if (options.checkfuId !== null) {
					const replaced = yield* send(
						HttpClientRequest.post(`/v1/automations/${options.checkfuId}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ name, ...asBot, ...options.graph }),
						),
					).pipe(
						Effect.as(true),
						Effect.catchIf(
							(error) => forgets(error, [options.checkfuId ?? ""]),
							() => Effect.succeed(false),
						),
					)
					if (replaced) {
						return options.checkfuId
					}
				}
				// its bot's own agent, or the agent of the first model the host lists
				const model = options.as === null ? (yield* models)[0] : undefined
				if (options.as === null && model === undefined) {
					return yield* new CheckfuError({
						status: 409,
						message: "The agent service lists no model to run with.",
					})
				}
				const agent =
					options.as !== null
						? options.as.agent
						: yield* agentFor(model ?? "").pipe(
								// an automation's agent never stops to ask, so the host's 400 stays what it was
								Effect.catchTag("CantAsk", () =>
									Effect.fail(new CheckfuError({ status: 400, message: OLDER_HOST })),
								),
							)
				// SEEN: what is sent is told by its version, its policies and its bot's agent, which
				// together run past the host's 128 characters for a key: its SHA-256 says the same
				// made again after its copy was forgotten or archived: a key of its own, so a host that kept
				// the first key's answer can't hand back the copy that is gone
				const copy = options.copiesGone === 0 ? "" : `:copy:${options.copiesGone}`
				const sent = yield* digestOf(
					`${options.digest}${copy}${options.checkfuId === null ? "" : `:again:${options.checkfuId}`}`,
				)
				const made = yield* json(
					Created,
					HttpClientRequest.post("/v1/automations").pipe(
						HttpClientRequest.setHeader(
							"idempotency-key",
							`kira-automation-${options.kiraId}-${sent}`,
						),
						HttpClientRequest.bodyJsonUnsafe({
							name,
							environment_id: yield* environmentId,
							initial_events: [userMessage(name)],
							metadata: { kira_automation: options.kiraId },
							agent,
							...asBot,
							...options.graph,
						}),
					),
				)
				return made.id
			})

		/** Archives an automation's copy: it makes room there, and its runs stay readable. One gone is done. */
		const archiveAutomation = (checkfuId: string) =>
			send(HttpClientRequest.post(`/v1/automations/${checkfuId}/archive`)).pipe(
				Effect.asVoid,
				Effect.catchIf(
					(error) => forgets(error, [checkfuId]),
					() => Effect.void,
				),
			)

		/** Queues a run with this input; the kira run's id is the idempotency key, so a retry is one run. */
		const runAutomation = (checkfuId: string, run: string, input: unknown) =>
			Effect.map(
				json(
					Created,
					HttpClientRequest.post(`/v1/automations/${checkfuId}/run_with_input`).pipe(
						HttpClientRequest.setHeader("idempotency-key", `kira-run-${run}`),
						HttpClientRequest.bodyJsonUnsafe({ input }),
					),
				),
				(queued) => queued.id,
			)

		/**
		 * A step tried without a run: the host resolves its arguments (a draft's samples naming fields)
		 * and says what the step would call. Nothing is sent; nothing is kept there.
		 */
		const testStep = (graph: Graph, step: string, samples: Record<string, Schema.Json>) =>
			json(
				Tested,
				HttpClientRequest.post("/v1/automations/test").pipe(
					HttpClientRequest.bodyJsonUnsafe({
						...graph,
						trigger: { body: null },
						step: { node: step, samples },
					}),
				),
			)

		/** The credentials a vault holds, each with the addresses it is for. */
		const credentials = (vault: string) =>
			Effect.map(
				all(`/v1/vaults/${vault}/credentials`, VaultCredential),
				(found): ReadonlyArray<typeof VaultCredential.Type> =>
					found.filter((credential) => !credential.archived_at),
			)

		/**
		 * Asks the host to look up a graph's tools with their credentials: it lists tools only and
		 * makes no run. What is wrong is said by node.
		 */
		const testTools = (graph: Graph) =>
			json(
				ToolReadiness,
				HttpClientRequest.post("/v1/automations/test_tools").pipe(
					HttpClientRequest.bodyJsonUnsafe(graph),
				),
			)

		/**
		 * An agent of kira's own that can only answer: one for each model and job, made when it is
		 * first needed.
		 */
		const answerer = (
			job: "decider" | "asker",
			model: { readonly id: string; readonly provider: string },
			made: { readonly name: string; readonly [setting: string]: Schema.Json },
		) => {
			const find = Effect.map(all("/v1/agents", Agent), (agents) =>
				agents.find(
					(agent) =>
						!agent.archived_at &&
						agent.metadata?.["kira"] === job &&
						agent.metadata["kira_model"] === model.id,
				),
			)
			return keptAs(
				`${job}:${model.id}`,
				Effect.gen(function* () {
					const existing = yield* find
					if (existing !== undefined) {
						yield* paidNow(find, existing, model.provider)
						return existing.id
					}
					const key = yield* keyFor(model.provider)
					const { id } = yield* making(
						Created,
						HttpClientRequest.post("/v1/agents").pipe(
							HttpClientRequest.bodyJsonUnsafe({
								...made,
								name: `${made.name} (${model.id})`.slice(0, 200),
								model:
									key === null ? { id: model.id } : { id: model.id, provider_credential_id: key },
								metadata: { kira: job, kira_model: model.id },
							}),
						),
					)
					return id
				}),
				AGENT_KEY_KEPT,
			)
		}

		/**
		 * The agent that answers an automation's decisions, at the version the host has now: the bot's
		 * model with no tool of the host's or anyone's.
		 */
		const decider = (wanted: string | null) =>
			Effect.gen(function* () {
				const agent = yield* answerer("decider", yield* modelOf(wanted), {
					name: "kira decisions",
					system: DECIDER_SYSTEM,
					tools: [{ type: "agent_toolset", default_config: { enabled: false } }],
				})
				return { agent, version: yield* agentVersion(agent) }
			})

		/**
		 * The cheapest model of the provider a model is from, by the host's prices; the model itself
		 * where none is known. Of the same provider, so what was said to one is told to no other.
		 */
		const cheapestBeside = (model: string | null) =>
			Effect.gen(function* () {
				const { id, provider } = yield* modelOf(model)
				const priced = (yield* all("/v1/models", ModelEntry)).flatMap((entry) => {
					const rates = entry.pricing?.per_million_tokens
					return rates === undefined || (entry.provider ?? providerFromName(entry.id)) !== provider
						? []
						: [{ id: entry.id, rate: rates.input + rates.output }]
				})
				const [cheapest] = priced.toSorted((one, other) => one.rate - other.rate)
				return { id: cheapest?.id ?? id, provider }
			})

		/**
		 * Asks a model one question and answers with its words and the session it was asked in, for
		 * `costOfOne`: on an agent with no machine and no tools, in a session the host makes for it and
		 * deletes.
		 */
		const askOnce = (question: {
			readonly beside: string | null
			readonly system: string
			readonly text: string
		}) =>
			Effect.gen(function* () {
				const model = yield* cheapestBeside(question.beside)
				const agent = yield* answerer("asker", model, { name: "kira asks", replies_only: true })
				const run = yield* newlyKeyed(
					OneRun,
					HttpClientRequest.post("/v1/runs").pipe(
						HttpClientRequest.bodyJsonUnsafe({
							agent: { type: "agent", id: agent, overrides: { system: question.system } },
							prompt: question.text,
							timeout_ms: ONE_ANSWER_WITHIN,
						}),
					),
				)
				return { session: run.session_id, said: run.status === "completed" ? run.text : null }
			})

		/**
		 * Asks a bot's own agent one question, apart from its conversations: its model answers, with no
		 * tools and none of its keys, in a session the host makes for it and deletes. What it costs
		 * counts toward the agent's budget, which may refuse it.
		 */
		const askAs = (agent: string, question: { readonly system: string; readonly text: string }) =>
			Effect.gen(function* () {
				const environment_id = yield* botEnvironmentId
				const run = yield* newlyKeyed(
					OneRun,
					HttpClientRequest.post("/v1/runs").pipe(
						HttpClientRequest.bodyJsonUnsafe({
							agent: {
								type: "agent",
								id: agent,
								overrides: { system: question.system, tools: [], mcp_servers: [] },
							},
							environment_id,
							prompt: question.text,
							timeout_ms: ONE_ANSWER_WITHIN,
						}),
					),
				)
				return { session: run.session_id, said: run.status === "completed" ? run.text : null }
			})

		/** What a question asked with `askOnce` or `askAs` cost, once the host has counted it. */
		const costOfOne = (session: string) =>
			json(
				SessionUsage,
				HttpClientRequest.get("/v1/usage").pipe(
					HttpClientRequest.setUrlParams({ session_id: session, limit: "1" }),
				),
			).pipe(
				Effect.map(({ totals: { requests, unpriced_requests: unpriced = 0, cost_micro_usd } }) => ({
					micros: requests > unpriced ? Math.round(cost_micro_usd) : null,
					// none counted yet is one whose price is not known
					unpriced: requests === 0 ? 1 : unpriced,
				})),
			)

		/** The version an agent is at on the host now: a node that names the agent pins it. */
		const agentVersion = (agent: string) =>
			json(AgentVersion, HttpClientRequest.get(`/v1/agents/${agent}`)).pipe(
				Effect.map((found) => found.version),
			)

		/** How a run stands on Checkfu: read when asked, never kept. With a branch, its steps too. */
		const automationRun = (checkfuRun: string, branch?: string) =>
			json(
				CheckfuRun,
				HttpClientRequest.get(`/v1/automation_runs/${checkfuRun}`).pipe(
					HttpClientRequest.setUrlParams(branch === undefined ? {} : { branch_id: branch }),
				),
			)

		/** What a step gave back, where it was too long for the run: by its place among the steps. */
		const stepOutput = (checkfuRun: string, place: number, branch?: string) =>
			json(
				Schema.Struct({ output: Schema.Json }),
				HttpClientRequest.get(`/v1/automation_runs/${checkfuRun}/steps/${place}/output`).pipe(
					HttpClientRequest.setUrlParams(branch === undefined ? {} : { branch_id: branch }),
				),
			).pipe(Effect.map(({ output }) => output))

		/**
		 * The sessions a run's agent steps opened, with the branch each is in. The host lists a step
		 * only once it is over, so a step still at work is found by its session alone.
		 */
		const runSessions = (run: Pick<CheckfuRun, "id" | "automation_id" | "created_at">) =>
			run.automation_id === undefined
				? Effect.succeed([])
				: Effect.map(
						all("/v1/sessions", RunSession, {
							automation_id: run.automation_id,
							...(run.created_at === undefined ? {} : { "created_at[gte]": run.created_at }),
						}),
						(sessions): ReadonlyArray<OfRun> =>
							sessions.flatMap(({ id, automation_run: made, model_spend_limit_micro_usd: limit }) =>
								made?.run_id === run.id
									? [{ id, branch: made.branch_id ?? null, limit: limit ?? null }]
									: [],
							),
					)

		/**
		 * The run the host has for a session of kira's, by the session's id, which every start carries;
		 * null when it has none going.
		 */
		const startedFor = (kiraId: string): Effect.Effect<string | null, CheckfuError> =>
			Effect.map(
				all("/v1/sessions", ListedSession, { metadata: `kira_session=${kiraId}` }),
				// the name is checked again here: a host that knew no such filter would list every session
				(sessions) =>
					sessions.find(
						({ metadata, status }) =>
							metadata?.["kira_session"] === kiraId && status !== "terminated",
					)?.id ?? null,
			)

		/** A person's yes or no to the step a run waits at. */
		const resolveApproval = (
			checkfuRun: string,
			wait: WaitAt,
			resolution: "approved" | "declined",
		) =>
			send(
				HttpClientRequest.post(`/v1/automation_runs/${checkfuRun}/approval`).pipe(
					HttpClientRequest.bodyJsonUnsafe({
						node: wait.node,
						visit: wait.visit,
						resolution,
						...(wait.branch === undefined ? {} : { branch_id: wait.branch }),
					}),
				),
			).pipe(Effect.asVoid)

		/**
		 * Wakes a run waiting at a signal: its one-time token is read, then handed back. A run no
		 * longer waiting there refuses, and is as it was.
		 */
		const signal = (checkfuRun: string, at: WaitAt) =>
			Effect.gen(function* () {
				const branch = at.branch === undefined ? {} : { branch_id: at.branch }
				const { token } = yield* json(
					SignalToken,
					HttpClientRequest.get(`/v1/automation_runs/${checkfuRun}/signal_token`).pipe(
						HttpClientRequest.setUrlParams(branch),
					),
				)
				yield* send(
					HttpClientRequest.post(`/v1/automation_runs/${checkfuRun}/resume`).pipe(
						HttpClientRequest.bodyJsonUnsafe({
							node: at.node,
							visit: at.visit,
							token,
							...branch,
						}),
					),
				)
			})

		/** Stops a run; one already over stays as it ended. */
		const cancelRun = (checkfuRun: string) =>
			send(HttpClientRequest.post(`/v1/automation_runs/${checkfuRun}/cancel`)).pipe(
				Effect.asVoid,
				Effect.catchIf(
					(error) => error.status === 409,
					() => Effect.void,
				),
			)

		return {
			makeBot,
			makeTeammateKey,
			workspaceVault,
			dropVault,
			makeFolder,
			dropFolder,
			/** The files a bot keeps in a folder, by path, without their text. */
			keptFiles: (folder: string) =>
				Effect.map(all(`/v1/memory_stores/${folder}/memories`, KeptFile), (files) =>
					files.map((file) => ({
						id: file.id,
						path: file.path.replace(/^\/+/u, ""),
						size: file.content_size_bytes,
						at: Date.parse(file.updated_at),
					})),
				),
			/** One of them, with its text. */
			keptFile: (folder: string, file: string) =>
				json(KeptText, HttpClientRequest.get(keptPath(folder, file))),
			/** Deletes one of them; one already gone is done. */
			dropKept: (folder: string, file: string) =>
				send(HttpClientRequest.delete(keptPath(folder, file))).pipe(
					Effect.asVoid,
					Effect.catchIf(
						(error) => error.status === 404,
						() => Effect.void,
					),
				),
			archiveAgent,
			makeSecret,
			replaceSecret,
			addKey,
			removeKey,
			bindChannel,
			bindProjectChannel,
			hearing,
			memberVault,
			sessionOwner,
			addCatalogCredential,
			addOAuthCredential,
			revokeChannel,
			channelConversations,
			channelSteps,
			updateBot,
			putSkill,
			startChat,
			askAside,
			twin,
			archiveAutomation,
			runAutomation,
			signal,
			automationRun,
			startedFor,
			stepOutput,
			runSessions,
			agentVersion,
			decider,
			askOnce,
			askAs,
			costOfOne,
			credentials,
			testTools,
			cancelRun,
			resolveApproval,
			start,
			models,
			prices,
			keyFor,
			modelKeys,
			addModelKey,
			replaceModelKey,
			removeModelKey,
			modelsByProvider,
			forgetModels,
			environments,
			vaults,
			vaultsToPick,
			latest,
			words,
			answerPlans,
			unanswered,
			cloudEnvironment,
			catalogEntries,
			catalogEntry,
			catalogActions,
			testStep,
			findProjectVault,
			projectVault,
			addRepoAccess,
			addSecret,
			capRead,
			carryOn,
			goOnWith,
			runsOn,
			used,
			sessionSpend,
			turnCosts,
			actAnswers,
			calls,
			wordsSaid,
			askedSince,
			message: (
				session: string,
				text: string,
				pictures: ReadonlyArray<Picture> = [],
				/** A name for this one message, when it may be sent again by itself: see `post`. */
				once?: string,
				/** what the host does with it while the agent works; none: as it did before it was asked */
				whileRunning?: WhileRunning,
				/** what is sent with the words when they are not only a person's (SentWith.ts) */
				sent?: SentWith,
				/** what kira tells the agent beside them (ToldWith.ts) */
				notes?: ReadonlyArray<Told>,
			): Effect.Effect<"asked" | "without", CheckfuError> =>
				say(session, text, { pictures, once, whileRunning, sent, notes }).pipe(
					Effect.withSpan("Checkfu.message", { attributes: { "checkfu.session": session } }),
				),
			interrupt: (session: string) => post(session, [{ type: "user.interrupt" }]),
			wanted,
			asks,
			/**
			 * A person's answer to a tool call its turn waits on: yes, and it runs; no, and the agent is
			 * told so, with their words when they gave any. Sent once: the same answer again is the same.
			 * A yes with `corrected` runs the call with that in place of what the agent sent.
			 */
			confirm: (
				session: string,
				ask: string,
				allow: boolean,
				why: string | null,
				corrected?: Schema.JsonObject,
			) =>
				post(
					session,
					[
						{
							type: "user.tool_confirmation",
							tool_use_id: ask,
							result: allow ? "allow" : "deny",
							...(allow || why === null ? {} : { deny_message: why }),
							...(allow && corrected !== undefined ? { edited_input: corrected } : {}),
						},
					],
					`kira-ask-${ask}`,
				),
			/**
			 * Puts a session's saved files back to one of its saves. The host keeps it as a save of its
			 * own on top, so going back to the one before undoes it. It answers 409 while a turn or a
			 * command runs, and 404 for a save it does not have.
			 */
			restoreFiles: (session: string, save: string) =>
				send(
					HttpClientRequest.post(`/v1/sessions/${session}/workspace/restore`).pipe(
						HttpClientRequest.bodyJsonUnsafe({ commit_id: save }),
					),
				).pipe(Effect.asVoid),
			/** Tells a session's agent something as context for its next turn: it starts none. Taken once by its name. */
			tellContext: (session: string, text: string, once: string) =>
				post(session, [{ type: "system.message", content: [{ type: "text", text }] }], once),
			allow,
			runOn,
			compact,
			modelsBeside,
			/**
			 * Gives a session its agent's tools and servers as the agent holds them now. A session is pinned to
			 * the agent version it began on, so a tool turned off, made stricter or newly connected reaches
			 * it only this way. The host takes it between turns: while a turn runs it answers 409, and this
			 * answers "busy", for the caller to try again after the turn. Only names, urls, policies and
			 * the ids of credentials are sent: no secret passes through here. A teammate's session is given
			 * none of the servers but the door, and none of their tools or sign-ins: those are the bot's
			 * person's.
			 */
			syncSession: (
				session: string,
				agent: string,
				given: "teammate" | ReadonlyArray<SignIn> = [],
			) =>
				Effect.gen(function* () {
					const held = yield* json(AgentHeld, HttpClientRequest.get(`/v1/agents/${agent}`))
					const servers = new Set((held.mcp_servers ?? []).map((server) => server["name"]))
					const signsIn =
						given === "teammate" ? [] : given.filter((each) => servers.has(each.mcp_server_name))
					// what the host did not say is left as the session has it: an agent read without its
					// tools never empties a session's
					const body = {
						...(held.mcp_servers === undefined || given === "teammate"
							? {}
							: { mcp_servers: held.mcp_servers }),
						...(held.tools === undefined
							? {}
							: { tools: given === "teammate" ? held.tools.filter(isBots) : held.tools }),
						// one it does not name stays as the session has it
						...(signsIn.length === 0 ? {} : { mcp_server_credentials: signsIn }),
					}
					if (Object.keys(body).length === 0) {
						return "synced"
					}
					return yield* send(
						HttpClientRequest.post(`/v1/sessions/${session}`).pipe(
							HttpClientRequest.bodyJsonUnsafe(body),
						),
					).pipe(
						Effect.as("synced" as "synced" | "busy" | "gone"),
						Effect.catchIf(
							(error) => error.status === 409,
							() => Effect.succeed("busy" as const),
						),
						// a session the host no longer has: its own answer to a message says so
						Effect.catchIf(
							(error) => error.status === 404,
							() => Effect.succeed("gone" as const),
						),
					)
				}),
			/**
			 * Sets the most a session may spend, in millionths of a dollar, or none. It holds for the
			 * requests after it, also in a turn that runs; raised, it starts no turn by itself.
			 */
			limitSpend: (session: string, limit: number | null) =>
				send(
					HttpClientRequest.post(`/v1/sessions/${session}`).pipe(
						HttpClientRequest.bodyJsonUnsafe({ model_spend_limit_micro_usd: limit }),
					),
				).pipe(Effect.asVoid),
			/**
			 * Holds an agent to the most it may spend in a calendar month, over all its sessions: the host
			 * refuses its next request once it has. `budget` is the one it has, if kira knows of one. Else
			 * one the host lists for it is taken up, for a make whose answer was lost. Answers how it stands.
			 */
			setBudget: ({
				agent,
				name,
				limit,
				budget,
			}: AgentBudget): Effect.Effect<BudgetRead, CheckfuError> =>
				Effect.gen(function* () {
					const amounts = { hard_limit: limit, soft_limit: nearAt(limit), action: "block" }
					const known =
						budget ??
						(yield* all("/v1/budgets", Budget)).find(
							(each) =>
								each.scope_kind === "agent" &&
								each.scope_resource_id === agent &&
								each.window_kind === "monthly" &&
								each.metric === SPEND_METRIC,
						)?.id
					const save = known === undefined ? newlyKeyed : json
					return budgetRead(
						yield* save(
							Budget,
							HttpClientRequest.post(
								known === undefined ? "/v1/budgets" : `/v1/budgets/${known}`,
							).pipe(
								HttpClientRequest.bodyJsonUnsafe(
									known === undefined
										? {
												name: `${name} in kira`,
												scope_kind: "agent",
												scope_resource_id: agent,
												metric: SPEND_METRIC,
												window_kind: "monthly",
												...amounts,
											}
										: amounts,
								),
							),
						),
					)
				}),
			/** How an agent's budget stands now. */
			readBudget: (budget: string): Effect.Effect<BudgetRead, CheckfuError> =>
				Effect.map(json(Budget, HttpClientRequest.get(`/v1/budgets/${budget}`)), budgetRead),
			/** Lets an agent spend what it will again. */
			dropBudget: (budget: string) =>
				send(HttpClientRequest.post(`/v1/budgets/${budget}/archive`)).pipe(Effect.asVoid),
			/**
			 * A yes to the agent's plan. Tools given back by `allow` are the session's from its next
			 * turn, and the turn that proposed the plan goes on with the reading tools alone. So the plan's
			 * call is answered with who approved it, and nothing else goes with it: the host reads a
			 * message sent now in this same turn. The go-ahead waits for the turn's end (CodeWaiting.ts).
			 */
			approvePlan: (session: string, ask: string, by: string) =>
				post(
					session,
					[
						{
							type: "user.custom_tool_result",
							custom_tool_use_id: ask,
							content: [{ type: "text", text: planApprovedBy(by) }],
						},
					],
					`kira-ask-${ask}`,
				),
			/** An answer to the agent's question, or to a server's form: the call's result, as its person gave it. */
			answerQuestion: (session: string, ask: string, text: string) =>
				post(
					session,
					[
						{
							type: "user.custom_tool_result",
							custom_tool_use_id: ask,
							content: [{ type: "text", text }],
						},
					],
					`kira-ask-${ask}`,
				),
			/** A session's runs, one a turn, oldest first. */
			runs: (session: string) => all(`/v1/sessions/${session}/runs`, HostRun, { order: "asc" }),
			/** What one run changed in its session's workspace, as saved when it stopped. */
			runDiff: (session: string, run: string) =>
				json(HostRunDiff, HttpClientRequest.get(`/v1/sessions/${session}/runs/${run}/diff`)),
			/**
			 * One file of a session's workspace as last saved; null where there is none (removed). A
			 * file past the host's size answers its 400, as a failure.
			 */
			workspaceFile: (session: string, path: string) =>
				json(
					HostFile,
					HttpClientRequest.get(`/v1/sessions/${session}/workspace/files/content`).pipe(
						HttpClientRequest.setUrlParam("path", path),
					),
				).pipe(
					Effect.asSome,
					Effect.catchIf(notSaved, () => Effect.succeedNone),
				),
			/**
			 * One page of a folder of a session's workspace as last saved, by name; none where nothing is
			 * saved there (its machine never started, or no such folder). `page` is the cursor the last
			 * page gave; null for the first. What the folder holds is read, not kept or logged.
			 */
			workspaceFolder: (session: string, path: string, page: string | null) =>
				json(
					HostFolder,
					HttpClientRequest.get(`/v1/sessions/${session}/workspace/files`).pipe(
						HttpClientRequest.setUrlParams({ path, limit: "100" }),
						page === null ? (request) => request : HttpClientRequest.setUrlParam("page", page),
					),
				).pipe(
					Effect.asSome,
					Effect.catchIf(notSaved, () => Effect.succeedNone),
				),
			/**
			 * The lines of a session's saved text files that hold `query` exactly, under `path`: at most
			 * `limit` of them, and whether the search stopped before it had read every file.
			 */
			workspaceSearch: (session: string, query: string, path: string, limit: number) =>
				json(
					HostSearch,
					HttpClientRequest.get(`/v1/sessions/${session}/workspace/search`).pipe(
						HttpClientRequest.setUrlParams({ query, path, limit: String(limit) }),
					),
				),
			/**
			 * The files a session's agent left for its person, as last recorded: what it saved under
			 * its outputs by the end of a turn.
			 */
			outputs: (session: string) =>
				json(Outputs, HttpClientRequest.get(`/v1/sessions/${session}/outputs`)).pipe(
					Effect.map(({ files }) =>
						files.map((file) => ({ id: file.id, name: file.filename, size: file.size_bytes })),
					),
				),
			/** Of those, the ones it saved for its later conversations, by their paths in that folder. */
			keptOutputs: (session: string) =>
				json(OutputPaths, HttpClientRequest.get(`/v1/sessions/${session}/outputs`)).pipe(
					Effect.map(({ files }): ReadonlyArray<KeptOnHost> =>
						files.flatMap(({ id, size, created_at, origin: { path = "" } }) =>
							path.startsWith(KEPT_OUTPUTS)
								? [
										{
											file: id,
											path: path.slice(KEPT_OUTPUTS.length),
											size,
											at: Date.parse(created_at),
										},
									]
								: [],
						),
					),
				),
			/** What a session's runs saved for its person, newest first, a page at a time. */
			outputHistory: (session: string, page: string | null) =>
				json(
					Page(OutputCapture),
					HttpClientRequest.get(`/v1/sessions/${session}/outputs/history`).pipe(
						HttpClientRequest.setUrlParams({ order: "desc", limit: OUTPUTS_A_PAGE }),
						page === null ? (request) => request : HttpClientRequest.setUrlParam("page", page),
					),
				).pipe(
					Effect.map(({ data, next_page }) => ({
						data: data.map((one): SavedOutputs => ({
							turn: one.turn,
							at: Date.parse(one.recorded_at),
							reason: one.reason,
							files: one.files.map((file) => ({
								id: file.id,
								name: file.filename,
								size: file.size,
								hash: file.sha256,
							})),
							skipped: one.skipped,
						})),
						next_page,
					})),
				),
			/**
			 * The host's id of a file a person gave this session, by where its agent finds it; none where the
			 * session was given no such file. So a path opens what its own session holds and nothing else.
			 */
			attachedFile: (session: string, path: string) =>
				Effect.map(all(`/v1/sessions/${session}/resources`, HostResource), (held) =>
					Option.fromNullishOr(
						held.find(
							(each) =>
								each.type === "file" &&
								each.mount_path !== undefined &&
								`${UPLOADS}/${each.mount_path.replace(`${UPLOADS}/`, "")}` === path,
						)?.file_id,
					),
				),
			/** A file's bytes, as the host streams them. */
			fileBytes: (file: string) =>
				openStream(HttpClientRequest.get(`/v1/files/${encodeURIComponent(file)}/content`)).pipe(
					Effect.map((response) =>
						response.stream.pipe(
							Stream.mapError((error) => new CheckfuError({ status: 502, message: error.message })),
						),
					),
				),
			/**
			 * Gives a session's agent a file to read: kept on the host for a while, and placed, read
			 * only, in the session's uploads. Answers with where the agent finds it.
			 */
			attach: (
				/** The session to place it in, or null for a chat that hasn't begun: kept for its start. */
				session: string | null,
				file: { readonly name: string; readonly type: string; readonly bytes: Uint8Array },
				/** A folder of its own under the uploads, so two files of one name both fit. */
				folder: string,
			) =>
				Effect.gen(function* () {
					const stored = yield* making(
						Created,
						HttpClientRequest.post("/v1/files").pipe(
							HttpClientRequest.setUrlParam("filename", file.name),
							HttpClientRequest.setUrlParam("content_type", file.type),
							HttpClientRequest.setUrlParam("expires_in_seconds", String(ATTACHED_KEPT_SECONDS)),
							HttpClientRequest.bodyUint8Array(file.bytes, "application/octet-stream"),
						),
					)
					const mount = `${folder}/${file.name}`
					if (session !== null) {
						yield* send(
							HttpClientRequest.post(`/v1/sessions/${session}/resources`).pipe(
								HttpClientRequest.bodyJsonUnsafe({
									type: "file",
									file_id: stored.id,
									mount_path: mount,
								}),
							),
						)
					}
					return { file: stored.id, mount, path: `${UPLOADS}/${mount}` }
				}),
			/**
			 * Whether this host's release has a route, by the method and the path as its OpenAPI
			 * document writes it ("POST", "/v1/sessions/{session_id}/workspace/restore"): the one place
			 * kira asks what a host can do, so a screen offers only what it will answer. A document that
			 * could not be read says no, and is read again soon.
			 */
			hasRoute: (method: string, path: string) =>
				Effect.map(
					releaseOfHost,
					(known) => known?.routes.has(`${method.toLowerCase()} ${path}`) === true,
				),
			/**
			 * Whether its release is known, and has no such route: false for a document that could not be
			 * read, which proves nothing against it. What is said against a host (that it is too old) asks this.
			 */
			lacksRoute: (method: string, path: string) =>
				Effect.map(
					releaseOfHost,
					(known) => known !== null && !known.routes.has(`${method.toLowerCase()} ${path}`),
				),
			/** Whether its release sets a machine's size and sleep; null when it could not be asked. */
			setsMachines,
			/** Whether its release holds an agent to a budget; null when it could not be asked. */
			setsBudgets,
			setsEfforts,
			/** What people here go without on this host's release, each in a sentence; none when it can't be read. */
			lacks: Effect.map(releaseOfHost, (known) => (known === null ? [] : lacksOf(known))),
			/**
			 * Has the host call this address, signed, when a session starts a turn, stops or ends. The
			 * signing secret is in this one answer and nowhere else: the caller keeps it, and never says it.
			 */
			addWebhook: (url: string, events: ReadonlyArray<string>) =>
				making(
					Webhook,
					HttpClientRequest.post("/v1/webhooks").pipe(
						HttpClientRequest.bodyJsonUnsafe({
							url,
							event_types: events,
							description: "kira: hear of a session as it moves",
						}),
					),
				),
			/** Takes a webhook away from the host; one it no longer has is already gone. */
			dropWebhook: (webhook: string) =>
				send(HttpClientRequest.delete(`/v1/webhooks/${encodeURIComponent(webhook)}`)).pipe(
					Effect.asVoid,
					Effect.catchIf(
						(error) => error.status === 404,
						() => Effect.void,
					),
				),
			fork,
			/**
			 * Whether a session forked on this host remembers the turns it was made from. Every release
			 * has the fork route, but before 0.0.6 the fork's agent began with none of them; the route
			 * that puts a workspace back is new in that release, and tells the two apart.
			 */
			forks: Effect.map(
				releaseOfHost,
				(known) => known?.routes.has("post /v1/sessions/{session_id}/workspace/restore") === true,
			),
			/** Removes a file from the host's storage; one it no longer has is already gone. */
			dropFile: (file: string) =>
				send(HttpClientRequest.delete(`/v1/files/${encodeURIComponent(file)}`)).pipe(
					Effect.asVoid,
					Effect.catchIf(
						(error) => error._tag === "CheckfuError" && error.status === 404,
						() => Effect.void,
					),
				),
			/**
			 * A link to watch and use the browser a session's agent drives, for a while. A bearer
			 * credential: shown only to the chat's person, never kept, never given to the agent.
			 */
			liveView: (session: string) =>
				json(LiveView, HttpClientRequest.post(`/v1/sessions/${session}/browser/live_view`)).pipe(
					Effect.map((view) => ({ url: view.url, expiresAt: view.expires_at })),
				),
			/**
			 * Ends a session's run for good: the host stops any turn and discards
			 * its workspace and machine. Its events stay readable.
			 */
			end: (session: string) =>
				send(HttpClientRequest.post(`/v1/sessions/${session}/archive`)).pipe(Effect.asVoid),
			follow,
		}
	}).pipe(Effect.provide([client, SecureRandom.layerWebCrypto]))
export type Checkfu = Effect.Success<ReturnType<typeof makeCheckfu>>

/** One feed item as a server-sent event. */
const encodeItem = Schema.encodeSync(Schema.fromJsonString(CodeFeedItem))
const sseOf = (item: CodeFeedItem) =>
	Sse.encoder.write({
		_tag: "Event",
		event: item._tag,
		id: item._tag === "Event" ? String(item.event.seq) : undefined,
		data: encodeItem(item),
	})

const encodeBroke = Schema.encodeSync(Schema.fromJsonString(CodeFeedBroke))

/**
 * A feed as the body of a response. A feed the host will not give ends with a line that says so,
 * and with the host's status: ended with nothing, it would read as a quiet run, and the screen
 * would ask again a second later for ever. One line is logged for it, with no trace: the same
 * failure comes back on every ask until the host does.
 */
export const feedBody = <E, R>(
	whose: string,
	/** The session or the chat it is of, as the log names it. */
	session: string,
	feed: Stream.Stream<CodeFeedItem, E, R>,
) =>
	feed.pipe(
		Stream.map(sseOf),
		Stream.catchCause((cause) => {
			const error = Cause.squash(cause)
			const status = !(error instanceof CheckfuError)
				? 0
				: hostSaid(error)._tag === "Forgot"
					? RUN_GONE
					: error.status
			return Stream.unwrap(
				Effect.as(
					Effect.logWarning(
						status === 0 ? `${whose} broke before the host answered` : `${whose} broke`,
						status === 0 ? { session } : { session, status },
					),
					Stream.succeed(
						Sse.encoder.write({
							_tag: "Event",
							event: "Broke",
							id: undefined,
							data: encodeBroke({ _tag: "Broke", status }),
						}),
					),
				),
			)
		}),
		Stream.encodeText,
	)
