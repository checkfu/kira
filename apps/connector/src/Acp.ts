import {
	AGENT_COMMANDS_MOST,
	AGENT_OPTIONS_MOST,
	AgentCommand,
	AgentOption,
	AgentOptions,
	ContextUse,
	PlanLimit,
	TurnTokens,
} from "@kira/wire/MachineApi"
import type * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Exit from "effect/Exit"
import * as Stream from "effect/Stream"
import type { AttachedItem } from "@kira/wire/Machine"
import { withOneMore } from "./ToolServers.ts"
import type { AgentServer } from "./ToolServers.ts"
import { attachedBlock } from "@kira/wire/Machine"
import type { ProbeResult } from "@kira/wire/MachineApi"
import { folderIn, fromOwn, inputSaid } from "@kira/wire/ToolInput"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"

// An agent in ACP mode: JSON-RPC 2.0 over its stdio, one line a message. The
// connector starts it in the session's folder and speaks the protocol with it.
// Never through herdr; whatever this starts, it asks to stop kindly first, and
// kills only when it will not go.

/** The agent did not answer in time, or went silent. */
class AcpLost extends Schema.TaggedError<AcpLost, { readonly brand: unique symbol }>()("AcpLost", {
	message: Schema.String,
	/** what the agent wrote last, for a word after it died */
	tail: Schema.String,
}) {}

/** The agent answered with a refusal of its own: its words are the reason. */
export class AcpRefused extends Schema.TaggedError<AcpRefused, { readonly brand: unique symbol }>()(
	"AcpRefused",
	{
		message: Schema.String,
		tail: Schema.String,
		/** the protocol's number for why, where it gave one */
		code: Schema.optionalKey(Schema.Finite),
		/** with PLAN_USED_UP: when the plan can be used again, where the agent says so */
		resets: Schema.optionalKey(Schema.Int),
	},
) {}

/** The protocol's number for a turn its person's plan has nothing left for. */
export const PLAN_USED_UP = -32_003

/** The agent's process is gone, or never started: `exit` is how it ended, where it did. */
class AcpGone extends Schema.TaggedError<AcpGone, { readonly brand: unique symbol }>()("AcpGone", {
	message: Schema.String,
	tail: Schema.String,
	exit: Schema.NullOr(Schema.Finite),
}) {}

/** Why a call to the agent did not do what was asked: each is told to its person with its own action. */
export type AcpError = AcpLost | AcpRefused | AcpGone

/** How the protocol names a call's kind, as far as the feed reads it. */
const ToolKind = Schema.Literals([
	"read",
	"edit",
	"delete",
	"move",
	"search",
	"execute",
	"fetch",
	"think",
	"switch_mode",
	"other",
])

/** How a call stands: left out until the agent says. */
const ToolStatus = Schema.Literals(["pending", "in_progress", "completed", "failed"])

/** One diff entry: the text before and after, where old is null for a cut. */
const Diff = Schema.Struct({
	path: Schema.String,
	oldText: Schema.NullOr(Schema.String),
	newText: Schema.String,
})
type Diff = typeof Diff.Type

/**
 * The one union of what an agent says while it works, decoded with the schema
 * (an unknown shape is dropped, not an error). `kind` and `rawInput` are the
 * protocol's own: the feed reads them, it does not guess from titles.
 */
export const Update = Schema.Union([
	Schema.TaggedStruct("message", { text: Schema.String }),
	Schema.TaggedStruct("thinking", { text: Schema.String }),
	Schema.TaggedStruct("tool_call", {
		id: Schema.String,
		title: Schema.optional(Schema.String),
		kind: Schema.optional(ToolKind),
		status: Schema.optional(ToolStatus),
		diffs: Schema.optional(Schema.Array(Diff)),
		output: Schema.optional(Schema.String),
		rawInput: Schema.optional(Schema.String),
		/** the call that started the helper which made this one */
		parent: Schema.optional(Schema.String),
		/** a command it leaves running in the background */
		background: Schema.optional(Schema.Literal(true)),
	}),
	Schema.TaggedStruct("plan", { entries: Schema.Array(Schema.String) }),
	Schema.TaggedStruct("commands", { commands: Schema.Array(AgentCommand) }),
	Schema.TaggedStruct("mode", { mode: Schema.String }),
	Schema.TaggedStruct("options", { options: Schema.Array(AgentOption) }),
	Schema.TaggedStruct("context", { use: ContextUse }),
	Schema.TaggedStruct("limits", { limits: Schema.Array(PlanLimit) }),
])
export type Update = typeof Update.Type

/** One thing of a conversation from before, as its agent says it again: what its person said, or an update. */
export type Replayed = Update | { readonly _tag: "asked"; readonly text: string }

/** The agent asks to run something gated: the call it is on, and its own words for the choice. */
export interface PermissionAsk {
	readonly id: number | string
	readonly sessionId: string
	/** the call it belongs to, as the agent named it */
	readonly toolCallId: string | null
	readonly title: string
	/** what kind of call it is, as the protocol has it and never read from the title, which may be words the model wrote */
	readonly kind?: string | undefined
	/** all it would run, where the ask itself says it */
	readonly rawInput?: string
	/** what it would change in files, where the ask itself says it */
	readonly diffs?: ReadonlyArray<Diff>
	/** the folder it names, where that isn't its session's own */
	readonly folder?: string | null
	readonly options: ReadonlyArray<{
		readonly id: string
		readonly name: string
		readonly kind?: string | undefined
	}>
}

/** What the agent says of itself at hello. */
interface AgentAbout {
	readonly name: string | null
	readonly version: string | null
	readonly protocolVersion: number
	readonly authMethods: ReadonlyArray<string>
	readonly loadSession: boolean
	/** whether it can list the conversations it keeps */
	readonly listsSessions: boolean
	/** whether it takes an MCP server over HTTP, as kira's tools are */
	readonly mcpHttp: boolean
	/** whether it says what is used of the plan it runs on */
	readonly saysLimits: boolean
}

/** kira's door for one session: where it is, and the key made for that session. */
export interface KiraKey {
	readonly url: string
	readonly key: string
}

/** That door as the session's agent is given it, under a name. */
export interface KiraTools extends KiraKey {
	readonly name: string
}

/**
 * What a coding session's agent calls that door. Never "kira": that is what a person is told to call
 * their own, signed in as them, and an agent keeps one of a name. Codex's keeps the person's, so the
 * session would act as its person and not on its own key.
 */
export const SESSION_SERVER = "kira_session"

/**
 * What a bot's agent calls that door: a name of the bot's own, which no agent here has for another
 * server. Its person hears nothing of a call to it, so it is told apart from their own by more than "kira".
 */
export const botServer = (bot: string): string =>
	`kira_bot_${bot
		.toLowerCase()
		.replaceAll(/[^a-z0-9]/gu, "")
		.slice(-12)}`

/** The tool servers a session is given at its start: kira's own, and its project's. */
const mcpServersOf = (tools: KiraTools | null, servers: ReadonlyArray<AgentServer>) =>
	tools === null
		? servers
		: withOneMore(servers, {
				type: "http",
				name: tools.name,
				url: tools.url,
				headers: [{ name: "Authorization", value: `Bearer ${tools.key}` }],
			})

const metaOf = (meta: SessionMeta | undefined) => (meta === undefined ? {} : { _meta: meta })

/** How long hello or a session may take. A turn itself takes as long as it takes: its
 * person sees it move, and the agent's death ends a hung one. */
const HANDSHAKE_TAKES = Duration.seconds(15)
/** How long a conversation may take to be opened with all that was said in it. */
const REPLAY_TAKES = Duration.seconds(60)

/** The most kept of what an agent wrote, for a word after it died. */
const TAIL_KEPT = 4 * 1024

/** How long a stop asked for kindly may take before the agent is killed. */
const STOP_TAKES = Duration.seconds(5)

/** What may wait unread: a reader that falls behind slows the agent, it does not grow memory. */
const OUTBOX_MOST = 256
const UPDATES_MOST = 1024
const ASKS_MOST = 64

// What comes over the wire is decoded with schemas, never read with casts. Each
// shape is lenient where the protocol lets a field be left out or null, and a
// line that is not one of them is read as nothing.

const RequestId = Schema.Union([Schema.Finite, Schema.String])
type RequestId = typeof RequestId.Type

const NullableString = Schema.optionalKey(Schema.NullOr(Schema.String))

/** One line of the wire, request, answer or notice: which it is shows in which fields it has. */
const WireMessage = Schema.Struct({
	id: Schema.optionalKey(RequestId),
	method: Schema.optionalKey(Schema.String),
	params: Schema.optionalKey(Schema.Unknown),
	result: Schema.optionalKey(Schema.Unknown),
	error: Schema.optionalKey(
		Schema.Struct({
			code: Schema.optionalKey(Schema.Finite),
			message: Schema.optionalKey(Schema.String),
			data: Schema.optionalKey(Schema.Unknown),
		}),
	),
})
/** What a turn refused with PLAN_USED_UP says beside its words. SEEN in the two agents offered by name. */
const readUsedUp = Schema.decodeUnknownOption(Schema.Struct({ resetsAt: Schema.String }))
/** When the plan can be used again, in ms; null where the agent does not say. */
const resetsIn = (data: unknown): number | null => {
	const at = Date.parse(Option.getOrUndefined(readUsedUp(data))?.resetsAt ?? "")
	return Number.isNaN(at) ? null : at
}
const readWire = Schema.decodeUnknownOption(Schema.fromJsonString(WireMessage))

const TextContent = Schema.Struct({
	type: Schema.String,
	text: Schema.optionalKey(Schema.String),
})

/** A part of a tool call's content that is a diff. */
const DiffPart = Schema.Struct({
	type: Schema.Literal("diff"),
	path: Schema.String,
	oldText: Schema.optionalKey(Schema.NullOr(Schema.String)),
	newText: Schema.String,
})

/** A part of a tool call's content that is words it printed. */
const PrintedPart = Schema.Struct({
	type: Schema.Literal("content"),
	content: TextContent,
})

const readDiffPart = Schema.decodeUnknownOption(DiffPart)
const readPrintedPart = Schema.decodeUnknownOption(PrintedPart)

/** What an adapter adds to a helper's updates: the call that started the helper. */
const readHelped = Schema.decodeUnknownOption(
	Schema.Struct({ claudeCode: Schema.Struct({ parentToolUseId: Schema.String }) }),
)
/** What the person said, as an agent says a conversation again; live, it is only an echo and is not read. */
const readAsked = Schema.decodeUnknownOption(
	Schema.Struct({
		sessionUpdate: Schema.Literal("user_message_chunk"),
		content: TextContent,
	}),
)
const parentOf = (meta: unknown): string | undefined =>
	Option.getOrUndefined(readHelped(meta))?.claudeCode.parentToolUseId
/** A call's input that asks for its command to be left running. */
const isBackground = Schema.is(Schema.Struct({ run_in_background: Schema.Literal(true) }))

/** What the agent says of the session as it works, by its `sessionUpdate`. */
const WireUpdate = Schema.Union([
	Schema.Struct({
		sessionUpdate: Schema.Literal("agent_message_chunk"),
		content: TextContent,
		_meta: Schema.optionalKey(Schema.Unknown),
	}),
	Schema.Struct({
		sessionUpdate: Schema.Literal("agent_thought_chunk"),
		content: TextContent,
	}),
	Schema.Struct({
		sessionUpdate: Schema.Literals(["tool_call", "tool_call_update"]),
		toolCallId: Schema.String,
		title: NullableString,
		kind: NullableString,
		status: NullableString,
		rawInput: Schema.optionalKey(Schema.Unknown),
		content: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Unknown))),
		_meta: Schema.optionalKey(Schema.Unknown),
	}),
	Schema.Struct({
		sessionUpdate: Schema.Literal("plan"),
		entries: Schema.Array(Schema.Struct({ content: Schema.optionalKey(Schema.String) })),
	}),
	Schema.Struct({
		sessionUpdate: Schema.Literal("available_commands_update"),
		availableCommands: Schema.Array(Schema.Unknown),
	}),
	Schema.Struct({
		sessionUpdate: Schema.Literal("current_mode_update"),
		currentModeId: Schema.String,
	}),
	Schema.Struct({
		sessionUpdate: Schema.Literal("config_option_update"),
		configOptions: Schema.Array(Schema.Unknown),
	}),
	Schema.Struct({
		sessionUpdate: Schema.Literal("usage_update"),
		used: Schema.Int,
		size: Schema.Int,
	}),
])
type WireUpdate = typeof WireUpdate.Type

const readCommand = Schema.decodeUnknownOption(
	Schema.Struct({
		name: Schema.String,
		description: NullableString,
		input: Schema.optionalKey(Schema.NullOr(Schema.Struct({ hint: NullableString }))),
	}),
)
const isCommand = Schema.is(AgentCommand)

/** The commands it takes, as it says them; one whose name can't be typed as a word is left out. */
const commandsOf = (said: ReadonlyArray<unknown>): ReadonlyArray<AgentCommand> =>
	said
		.flatMap((given) => {
			const each = Option.getOrUndefined(readCommand(given))
			if (each === undefined) {
				return []
			}
			const hint = each.input?.hint
			const command: AgentCommand = {
				name: each.name,
				...(typeof each.description === "string"
					? { description: each.description.slice(0, 500) }
					: {}),
				...(typeof hint === "string" ? { hint: hint.slice(0, 200) } : {}),
			}
			return isCommand(command) ? [command] : []
		})
		.slice(0, AGENT_COMMANDS_MOST)

const SaidChoice = Schema.Struct({
	value: Schema.String,
	name: Schema.String,
	description: NullableString,
})
/** One setting as the protocol says it: a choice of values, listed flat or in groups. */
const SaidOption = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	category: NullableString,
	type: Schema.Literal("select"),
	currentValue: Schema.String,
	options: Schema.Array(
		Schema.Union([SaidChoice, Schema.Struct({ options: Schema.Array(SaidChoice) })]),
	),
})
const readOption = Schema.decodeUnknownOption(SaidOption)
const isOption = Schema.is(AgentOption)

/**
 * What an agent lets its person set, as it says it: each answer and update carries the whole list.
 * How it works has a place of its own (`modes`), so it is left out here; so is a setting in a shape or
 * of a size kira does not take, by itself.
 */
const settingsOf = (said: ReadonlyArray<unknown>): ReadonlyArray<AgentOption> =>
	said
		.flatMap((given) => {
			const each = Option.getOrUndefined(readOption(given))
			if (each === undefined || each.category === "mode") {
				return []
			}
			const option: AgentOption = {
				id: each.id,
				name: each.name,
				kind:
					each.category === "model"
						? "model"
						: each.category === "thought_level"
							? "effort"
							: "other",
				current: each.currentValue,
				choices: each.options
					.flatMap((choice) => ("options" in choice ? choice.options : [choice]))
					.map(({ value, name, description }) => ({
						id: value,
						name,
						...(typeof description === "string" ? { description: description.slice(0, 500) } : {}),
					})),
			}
			return isOption(option) ? [option] : []
		})
		.slice(0, AGENT_OPTIONS_MOST)
const readUpdate = Schema.decodeUnknownOption(WireUpdate)

const isContextUse = Schema.is(ContextUse)
const isTurnTokens = Schema.is(TurnTokens)
const isToolKind = Schema.is(ToolKind)
const isToolStatus = Schema.is(ToolStatus)

/** The words a chunk carries: none where it is not text. */
const textOf = (content: typeof TextContent.Type): string | null =>
	content.type === "text" && content.text !== undefined ? content.text : null

/** The changes among the parts a call or an ask says, their files as seen from the session's folder. */
const diffsIn = (parts: ReadonlyArray<unknown>, folder: string): ReadonlyArray<Diff> =>
	parts.flatMap((part) =>
		Option.toArray(readDiffPart(part)).map((diff) => ({
			path: fromOwn(diff.path, folder),
			oldText: diff.oldText ?? null,
			newText: diff.newText,
		})),
	)

/** The update as the feed reads it, from an agent in `folder`: null for what says nothing to the feed. */
const updateOf = (wire: WireUpdate, folder: string): Update | null => {
	switch (wire.sessionUpdate) {
		case "agent_message_chunk": {
			const text = textOf(wire.content)
			// a helper's words are for the agent that started it, not its reply to the person
			return text === null || parentOf(wire._meta) !== undefined ? null : { _tag: "message", text }
		}
		case "agent_thought_chunk": {
			const text = textOf(wire.content)
			return text === null ? null : { _tag: "thinking", text }
		}
		case "tool_call":
		case "tool_call_update": {
			const parts = wire.content ?? []
			const diffs = diffsIn(parts, folder)
			// what a call printed, for the feed's tool result to say
			const output = parts
				.flatMap((part) => Option.toArray(readPrintedPart(part)))
				.map((part) => textOf(part.content))
				.find((text) => text !== null)
			const rawInput = inputSaid(wire.rawInput, folder)
			const parent = parentOf(wire._meta)
			return {
				_tag: "tool_call",
				id: wire.toolCallId,
				...(typeof wire.title === "string" ? { title: wire.title } : {}),
				...(typeof wire.kind === "string" && isToolKind(wire.kind) ? { kind: wire.kind } : {}),
				...(typeof wire.status === "string" && isToolStatus(wire.status)
					? { status: wire.status }
					: {}),
				...(diffs.length > 0 ? { diffs } : {}),
				...(output === undefined || output === null ? {} : { output }),
				...(rawInput === "" ? {} : { rawInput }),
				...(parent === undefined ? {} : { parent }),
				...(isBackground(wire.rawInput) ? { background: true as const } : {}),
			}
		}
		case "plan":
			return {
				_tag: "plan",
				entries: wire.entries.flatMap((each) => (each.content === undefined ? [] : [each.content])),
			}
		case "available_commands_update":
			return { _tag: "commands", commands: commandsOf(wire.availableCommands) }
		case "current_mode_update":
			return { _tag: "mode", mode: wire.currentModeId }
		case "config_option_update":
			return { _tag: "options", options: settingsOf(wire.configOptions) }
		case "usage_update": {
			const use = { used: wire.used, size: wire.size > 0 ? wire.size : null }
			return isContextUse(use) ? { _tag: "context", use } : null
		}
	}
}

const QuotaNumber = Schema.optionalKey(Schema.NullOr(Schema.Finite))
/** The limits of its person's plan, as the protocol's draft says them: pools, each of some meters. */
const SaidLimits = Schema.Struct({
	pools: Schema.Array(
		Schema.Struct({
			label: NullableString,
			state: NullableString,
			meters: Schema.optionalKey(
				Schema.NullOr(
					Schema.Array(
						Schema.Struct({
							label: NullableString,
							usedPercent: QuotaNumber,
							used: QuotaNumber,
							limit: QuotaNumber,
							resetsAt: NullableString,
							status: NullableString,
						}),
					),
				),
			),
		}),
	),
})
const readLimits = Schema.decodeUnknownOption(SaidLimits)
const LIMITS_MOST = 20

/** One line a limit; one that says neither how much nor when nor that it is reached says nothing. */
const limitsOf = (said: typeof SaidLimits.Type): ReadonlyArray<PlanLimit> =>
	said.pools
		.flatMap((pool) =>
			(pool.meters ?? []).flatMap((meter) => {
				const percent =
					meter.usedPercent ??
					(typeof meter.used === "number" && typeof meter.limit === "number" && meter.limit > 0
						? (meter.used / meter.limit) * 100
						: null)
				const resets = Date.parse(meter.resetsAt ?? "")
				const reached = meter.status === "exceeded"
				return percent === null && !reached && Number.isNaN(resets)
					? []
					: [
							{
								name: (meter.label ?? pool.label ?? "Plan").slice(0, 100),
								percent,
								resets: Number.isNaN(resets) ? null : resets,
								reached,
							},
						]
			}),
		)
		.slice(0, LIMITS_MOST)

/** What the agent asks when it wants leave to run something. */
const PermissionParams = Schema.Struct({
	sessionId: Schema.optionalKey(Schema.String),
	toolCall: Schema.optionalKey(
		Schema.Struct({
			toolCallId: Schema.optionalKey(Schema.String),
			title: NullableString,
			kind: NullableString,
			rawInput: Schema.optionalKey(Schema.Unknown),
			content: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Unknown))),
		}),
	),
	options: Schema.optionalKey(Schema.Array(Schema.Unknown)),
})
const readPermissionParams = Schema.decodeUnknownOption(PermissionParams)

const PermissionOption = Schema.Struct({
	optionId: Schema.String,
	name: Schema.String,
	kind: Schema.optionalKey(Schema.String),
})
const readPermissionOption = Schema.decodeUnknownOption(PermissionOption)

const UpdateParams = Schema.Struct({ update: Schema.Unknown })
const readUpdateParams = Schema.decodeUnknownOption(UpdateParams)

// What each method's answer must be: an answer of another shape is the agent's
// failure, said as one, not a value of the wrong type.

const InitializeAnswer = Schema.Struct({
	protocolVersion: Schema.optionalKey(Schema.Finite),
	agentInfo: Schema.optionalKey(
		Schema.NullOr(
			Schema.Struct({
				name: Schema.optionalKey(Schema.String),
				version: Schema.optionalKey(Schema.String),
			}),
		),
	),
	authMethods: Schema.optionalKey(
		Schema.NullOr(Schema.Array(Schema.Struct({ name: Schema.optionalKey(Schema.String) }))),
	),
	agentCapabilities: Schema.optionalKey(
		Schema.NullOr(
			Schema.Struct({
				loadSession: Schema.optionalKey(Schema.Boolean),
				sessionCapabilities: Schema.optionalKey(
					Schema.NullOr(Schema.Struct({ list: Schema.optionalKey(Schema.Unknown) })),
				),
				quota: Schema.optionalKey(Schema.Unknown),
				mcpCapabilities: Schema.optionalKey(
					Schema.NullOr(Schema.Struct({ http: Schema.optionalKey(Schema.Boolean) })),
				),
			}),
		),
	),
})
/** How an agent may work, as a session's answer says it: an agent with no such thing leaves it out. */
const SaidModes = Schema.Struct({
	modes: Schema.optionalKey(
		Schema.NullOr(
			Schema.Struct({
				currentModeId: Schema.String,
				availableModes: Schema.Array(
					Schema.Struct({ id: Schema.String, name: Schema.String, description: NullableString }),
				),
			}),
		),
	),
})
const readModes = Schema.decodeUnknownOption(SaidModes)
const isModes = Schema.is(AgentOptions.fields.modes)

const SaidSettings = Schema.Struct({
	configOptions: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Unknown))),
})
const readSettings = Schema.decodeUnknownOption(SaidSettings)
const settingsIn = (answer: unknown) =>
	settingsOf(Option.getOrUndefined(readSettings(answer))?.configOptions ?? [])

/** What it lets its person choose; modes in a shape or of a size kira does not take are none. */
const optionsOf = (answer: unknown): AgentOptions => {
	const said = Option.getOrUndefined(readModes(answer))?.modes ?? null
	const modes: AgentOptions["modes"] =
		said === null
			? null
			: {
					current: said.currentModeId,
					offered: said.availableModes.map(({ id, name, description }) => ({
						id,
						name,
						...(typeof description === "string" ? { description: description.slice(0, 500) } : {}),
					})),
				}
	return { modes: isModes(modes) ? modes : null, options: settingsIn(answer), commands: [] }
}

/** A session as it was opened: its id with the agent, and what the agent lets its person choose. */
interface Opened {
	readonly sessionId: string
	readonly options: AgentOptions
}

/** A page of the conversations an agent keeps. */
const SessionList = Schema.Struct({
	sessions: Schema.Array(
		Schema.Struct({
			sessionId: Schema.String,
			cwd: Schema.String,
			title: NullableString,
			updatedAt: NullableString,
		}),
	),
	nextCursor: NullableString,
})
type ListedSession = (typeof SessionList.Type)["sessions"][number]
/** The most pages asked for: an agent may leave a folder's out of a page after it has cut the page. */
const LIST_PAGES_MOST = 10

/** The most of a conversation from before that is said again: past it, only its end. */
const REPLAY_MOST = 10_000

const NewSessionAnswer = Schema.Struct({ sessionId: Schema.String })
const readPromptAnswer = Schema.decodeUnknownOption(
	Schema.Struct({ stopReason: Schema.optionalKey(Schema.String) }),
)

/**
 * What a turn used, as its answer says it. SEEN in the two agents offered by name: both send `usage`
 * and, beside it, what each model used. One counts what it read from the cache in `inputTokens` and
 * the other beside it, so what was read in full is what the total leaves.
 */
const SaidUsage = Schema.Struct({
	usage: Schema.Struct({
		totalTokens: Schema.Int,
		outputTokens: Schema.Int,
		cachedReadTokens: Schema.optionalKey(Schema.NullOr(Schema.Int)),
	}),
	_meta: Schema.optionalKey(Schema.Unknown),
})
const readUsage = Schema.decodeUnknownOption(SaidUsage)
const readModelUsage = Schema.decodeUnknownOption(
	Schema.Struct({
		quota: Schema.Struct({
			model_usage: Schema.Array(
				Schema.Struct({
					model: Schema.String,
					token_count: Schema.Struct({ totalTokens: Schema.Finite }),
				}),
			),
		}),
	}),
)

const spentOf = (answer: unknown): TurnTokens | null => {
	const said = Option.getOrUndefined(readUsage(answer))
	if (said === undefined || said.usage.totalTokens <= 0) {
		return null
	}
	const { totalTokens, outputTokens, cachedReadTokens } = said.usage
	const models = Option.getOrUndefined(readModelUsage(said._meta))?.quota.model_usage ?? []
	const most = models.toSorted(
		(one, other) => other.token_count.totalTokens - one.token_count.totalTokens,
	)[0]
	const cached = cachedReadTokens ?? 0
	const spent = {
		input: totalTokens - outputTokens - cached,
		output: outputTokens,
		cached,
		model: most?.model ?? null,
	}
	return isTurnTokens(spent) ? spent : null
}

/** How a turn ended, and what it used where the agent says it. */
interface TurnEnd {
	readonly why: string
	readonly spent: TurnTokens | null
}

/** What an agent is told of one session beside the protocol's own words, by the name the agent gave it. */
type SessionMeta = Readonly<Record<string, Schema.Json>>

/** A spoken line with the agent: a connection, for as long as its scope lasts. */
interface AcpConnection {
	/** Says hello. The agent's answer, or why there was none. */
	readonly initialize: Effect.Effect<AgentAbout, AcpError>
	/** A session in a folder, with kira's tools when it was given them. */
	readonly newSession: (
		cwd: string,
		tools?: KiraTools | null,
		servers?: ReadonlyArray<AgentServer>,
		meta?: SessionMeta,
	) => Effect.Effect<Opened, AcpError>
	/** A session again, with what it kept: what the agent replays of its history is not said again.
	 * Null where the agent refused to; any other failure is the agent's own. */
	readonly loadSession: (
		sessionId: string,
		cwd: string,
		tools?: KiraTools | null,
		servers?: ReadonlyArray<AgentServer>,
		meta?: SessionMeta,
	) => Effect.Effect<Opened | null, AcpError>
	/** A conversation kira was not in, opened, with all that was said in it. Null where the agent refused. */
	readonly openConversation: (
		sessionId: string,
		cwd: string,
		tools?: KiraTools | null,
		servers?: ReadonlyArray<AgentServer>,
		meta?: SessionMeta,
	) => Effect.Effect<
		{ readonly opened: Opened; readonly said: ReadonlyArray<Replayed> } | null,
		AcpError
	>
	/** The conversations it keeps of a folder, as it lists them: about this many. */
	readonly listSessions: (
		cwd: string,
		most: number,
	) => Effect.Effect<ReadonlyArray<ListedSession>, AcpError>
	/** Has the session work in one of the ways the agent offers, from now on, also in a turn. */
	readonly setMode: (sessionId: string, mode: string) => Effect.Effect<void, AcpError>
	/** Sets one of the things the agent lets be set, and answers how they all stand after. */
	readonly setOption: (
		sessionId: string,
		option: string,
		value: string,
	) => Effect.Effect<ReadonlyArray<AgentOption>, AcpError>
	/** One turn: what is asked, as text. Answers how the turn ended. */
	readonly prompt: (
		sessionId: string,
		text: string,
		attached?: ReadonlyArray<AttachedItem>,
	) => Effect.Effect<TurnEnd, AcpError>
	/** Asks what is used of the plan it runs on: the answer comes with `updates`. An agent that will not say is no failure. */
	readonly askLimits: Effect.Effect<void>
	/** Stops the turn under way; every ask it left open is answered as taken back. */
	readonly cancel: (sessionId: string) => Effect.Effect<void>
	/** All it said since this was last read, in order, at once: by a turn's answer, all of the turn. */
	readonly updates: Effect.Effect<ReadonlyArray<Update>>
	/** Where it asks to run something gated, and the ways it may be answered. */
	readonly permissionAsks: Stream.Stream<PermissionAsk>
	/** Answers one of those: the way picked, or null for no. */
	readonly answerPermission: (id: number | string, optionId: string | null) => Effect.Effect<void>
	/** When the agent is gone, and whether it went of itself. */
	readonly ended: Effect.Effect<"closed" | "died", never>
	/** What it wrote last, kept for a word after it died. */
	readonly whatItSaid: Effect.Effect<string>
	/** Whether it ever wrote a line at all: a probe reads this to tell a tool from a talker. */
	readonly saidAnything: Effect.Effect<boolean>
	/** Whether it wrote on its standard out a line that was not protocol: a normal app run. */
	readonly saidPlainly: Effect.Effect<boolean>
	/** Stops the agent: asked first, then killed where it will not go within the time given. */
	readonly kill: Effect.Effect<void>
}

export interface AcpFactory {
	readonly run: (options: {
		readonly command: string
		readonly cwd: string
		readonly env?: Readonly<Record<string, string>> | undefined
	}) => Effect.Effect<AcpConnection, AcpError, Scope.Scope>
}

/** Everything one connection keeps while the agent runs: changed only through its Ref. */
interface Conn {
	readonly nextId: number
	/** the calls waiting for their answer */
	readonly pending: ReadonlyMap<RequestId, Deferred.Deferred<unknown, AcpError>>
	/** the asks left open, by their wire id, with the session they are in */
	readonly openAsks: ReadonlyMap<RequestId, string>
	/** the kind of each call under way, by its id: an ask on one may leave it out */
	readonly kinds: ReadonlyMap<string, string>
	/** what the agent wrote last */
	readonly tail: string
	readonly words: boolean
	/** the agent wrote a line on its standard out that was not protocol */
	readonly plainOut: boolean
	/** while a session is being loaded, what the agent replays of its history is dropped */
	readonly replaying: boolean
	/** set when the process is gone: no call can be answered after */
	readonly gone: AcpGone | null
}

/** Where a call stands when it is made: refused for an agent already gone, or waiting under its id. */
type Placement =
	| { readonly _tag: "Gone"; readonly gone: AcpGone }
	| { readonly _tag: "Placed"; readonly id: number }

/** Shorter than this is no key, and hiding it, as a "1", would only spoil the words around it. */
const HIDDEN_FROM = 8

/** What an agent wrote, without what was set for it: its last words are told to everyone who sees the session. */
const hiding = (env: Readonly<Record<string, string>> = {}) => {
	// the longest first: one may begin with another
	const values = Object.values(env)
		.filter((value) => value.length >= HIDDEN_FROM)
		.toSorted((a, b) => b.length - a.length)
	return (said: string) =>
		values.reduce((words, value) => words.replaceAll(value, "[hidden]"), said)
}

/** Starts agents in ACP mode, one connection a call, for as long as its scope lasts. */
export const makeAcp = Effect.gen(function* () {
	const spawner = yield* ChildProcessSpawner

	const run = (options: {
		/** the start command, as the machine's owner set it: run through the shell */
		readonly command: string
		readonly cwd: string
		readonly env?: Readonly<Record<string, string>> | undefined
	}): Effect.Effect<AcpConnection, AcpError, Scope.Scope> =>
		Effect.gen(function* () {
			const hide = hiding(options.env)
			const processScope = yield* Scope.fork(yield* Effect.scope)
			const child = yield* spawner
				.spawn(
					ChildProcess.make("/bin/sh", ["-c", options.command], {
						cwd: options.cwd,
						env: options.env ?? {},
						extendEnv: true,
						stdin: "pipe",
						// asked first, and killed only where it will not go
						killSignal: "SIGTERM",
						forceKillAfter: STOP_TAKES,
					}),
				)
				.pipe(
					Scope.provide(processScope),
					Effect.mapError(
						() =>
							new AcpGone({
								message: "The agent could not be started.",
								tail: "",
								exit: null,
							}),
					),
				)

			const conn = yield* Ref.make<Conn>({
				nextId: 1,
				pending: new Map(),
				openAsks: new Map(),
				kinds: new Map(),
				tail: "",
				words: false,
				plainOut: false,
				replaying: false,
				gone: null,
			})
			const outbox = yield* Queue.bounded<string, Cause.Done>(OUTBOX_MOST)
			const updates = yield* Queue.bounded<Update, Cause.Done>(UPDATES_MOST)
			const asks = yield* Queue.bounded<PermissionAsk, Cause.Done>(ASKS_MOST)
			const ended = yield* Deferred.make<"closed" | "died">()
			/** what is said again of a conversation being opened; null while none is, and only the reader adds to it */
			const replayed = yield* Ref.make<Array<Replayed> | null>(null)

			const broken = yield* Deferred.make<void>()
			const pipeFailed = Effect.asVoid(Deferred.succeed(broken, undefined))
			// one protocol message a line: a frame without its newline is not a frame
			yield* Effect.forkIn(
				Stream.fromQueue(outbox).pipe(
					Stream.map((line) => `${line}\n`),
					Stream.encodeText,
					Stream.run(child.stdin),
					Effect.catch(() => pipeFailed),
				),
				processScope,
			)

			const note = (line: string, fromStdout: boolean) =>
				Ref.update(conn, (state) => ({
					...state,
					// what it said in words, never the protocol's own frames, which are no words to a person
					tail:
						fromStdout && Option.isSome(readWire(line.trim()))
							? state.tail
							: hide(`${state.tail}${line}\n`).slice(-TAIL_KEPT),
					...(line.trim() === ""
						? {}
						: {
								words: true,
								// a tool that talks but not in protocol lines, on its standard out: a normal app run
								plainOut: state.plainOut || (fromStdout && !line.trim().startsWith("{")),
							}),
				}))

			const send = (message: unknown) =>
				Queue.offer(outbox, JSON.stringify(message)).pipe(Effect.asVoid)

			/** takes the waiting call for an id out, so it is answered once */
			const takePending = (id: RequestId) =>
				Ref.modify(conn, (state) => {
					const wait = state.pending.get(id)
					if (wait === undefined) {
						return [undefined, state] as const
					}
					const rest = new Map(state.pending)
					rest.delete(id)
					return [wait, { ...state, pending: rest }] as const
				})

			const call = <A>(
				method: string,
				params: unknown,
				answer: Schema.ConstraintDecoder<A>,
				/** how long the answer may take; a turn is unbounded, its agent's death ends it */
				takes: Duration.Input | null = HANDSHAKE_TAKES,
			): Effect.Effect<A, AcpError> => {
				const spoken = Effect.gen(function* () {
					const wait = yield* Deferred.make<unknown, AcpError>()
					const register = Ref.modify(conn, (state): readonly [Placement, Conn] => {
						if (state.gone !== null) {
							return [{ _tag: "Gone", gone: state.gone }, state]
						}
						const pending = new Map(state.pending)
						pending.set(state.nextId, wait)
						return [
							{ _tag: "Placed", id: state.nextId },
							{ ...state, nextId: state.nextId + 1, pending },
						]
					})
					const result = yield* Effect.acquireUseRelease(
						register,
						(placed) =>
							placed._tag === "Gone"
								? Effect.fail(placed.gone)
								: send({ jsonrpc: "2.0", id: placed.id, method, params }).pipe(
										Effect.andThen(Deferred.await(wait)),
									),
						(placed) =>
							placed._tag === "Gone" ? Effect.void : Effect.asVoid(takePending(placed.id)),
					)
					const tail = yield* Ref.get(conn).pipe(Effect.map((state) => state.tail))
					return yield* Schema.decodeUnknownEffect(answer)(result).pipe(
						Effect.mapError(
							() =>
								new AcpRefused({
									message: `The agent answered ${method} in a shape this build does not know.`,
									tail,
								}),
						),
					)
				})
				return takes === null
					? spoken
					: spoken.pipe(
							Effect.timeoutOrElse({
								duration: takes,
								orElse: () =>
									Ref.get(conn).pipe(
										Effect.flatMap((state) =>
											Effect.fail(
												new AcpLost({
													message: "The agent stopped answering.",
													tail: state.tail,
												}),
											),
										),
									),
							}),
						)
			}

			const onRequest = (id: RequestId, method: string, params: unknown) =>
				Effect.gen(function* () {
					if (method === "session/request_permission") {
						const read = readPermissionParams(params)
						if (Option.isNone(read)) {
							yield* send({
								jsonrpc: "2.0",
								id,
								error: { code: -32_602, message: "Invalid params" },
							})
							return
						}
						const ways = (read.value.options ?? []).flatMap((each) =>
							Option.toArray(readPermissionOption(each)).map((way) => ({
								id: way.optionId,
								name: way.name,
								kind: way.kind,
							})),
						)
						const sessionId = read.value.sessionId ?? ""
						const toolCall = read.value.toolCall
						const { kinds } = yield* Ref.get(conn)
						yield* Ref.update(conn, (state) => ({
							...state,
							openAsks: new Map(state.openAsks).set(id, sessionId),
						}))
						yield* Queue.offer(asks, {
							id,
							sessionId,
							// the ask is said on the call it belongs to, so the gate lands on its card
							toolCallId: toolCall?.toolCallId ?? null,
							title: toolCall?.title ?? ways[0]?.name ?? "",
							kind: toolCall?.kind ?? kinds.get(toolCall?.toolCallId ?? ""),
							rawInput: inputSaid(toolCall?.rawInput, options.cwd),
							diffs: diffsIn(toolCall?.content ?? [], options.cwd),
							folder: folderIn(toolCall?.rawInput, options.cwd),
							options: ways,
						})
						return
					}
					// a thing this build does not do: said so, in the protocol's own words
					yield* send({
						jsonrpc: "2.0",
						id,
						error: { code: -32_601, message: `Method not found: ${method}` },
					})
				})

			const limitsSaid = (said: unknown) =>
				Option.match(readLimits(said), {
					onNone: () => Effect.void,
					onSome: (limits) =>
						Effect.asVoid(Queue.offer(updates, { _tag: "limits", limits: limitsOf(limits) })),
				})

			const onLine = (line: string): Effect.Effect<void> =>
				Effect.gen(function* () {
					yield* note(line, true)
					const read = readWire(line.trim())
					if (Option.isNone(read)) {
						return
					}
					const message = read.value
					// an answer to one of ours
					if (message.id !== undefined && message.method === undefined) {
						const wait = yield* takePending(message.id)
						if (wait === undefined) {
							return
						}
						if (message.error !== undefined) {
							const tail = yield* Ref.get(conn).pipe(Effect.map((state) => state.tail))
							const resets =
								message.error.code === PLAN_USED_UP ? resetsIn(message.error.data) : null
							yield* Deferred.fail(
								wait,
								new AcpRefused({
									message: hide(message.error.message ?? "The agent refused."),
									tail,
									...(message.error.code === undefined ? {} : { code: message.error.code }),
									...(resets === null ? {} : { resets }),
								}),
							)
							return
						}
						yield* Deferred.succeed(wait, message.result)
						return
					}
					// it asks us for a thing
					if (message.id !== undefined && message.method !== undefined) {
						yield* onRequest(message.id, message.method, message.params)
						return
					}
					// it says what is used of the plan it runs on
					if (message.method === "quota/status_update") {
						yield* limitsSaid(message.params)
						return
					}
					// it says a thing of the session
					if (message.method === "session/update") {
						const { replaying } = yield* Ref.get(conn)
						const keeping = yield* Ref.get(replayed)
						const heard = readUpdateParams(message.params)
						if (keeping !== null) {
							const asked = Option.getOrUndefined(
								Option.flatMap(heard, ({ update }) => readAsked(update)),
							)
							const text = asked === undefined ? null : textOf(asked.content)
							if (text !== null) {
								keeping.push({ _tag: "asked", text })
								return
							}
						}
						const update = heard.pipe(
							Option.flatMap((params) => readUpdate(params.update)),
							Option.flatMap((wire) => Option.fromNullishOr(updateOf(wire, options.cwd))),
						)
						if (Option.isSome(update) && update.value._tag === "tool_call") {
							const { id, kind, status } = update.value
							yield* Ref.update(conn, (state) => {
								const kinds = new Map(state.kinds)
								if (status === "completed" || status === "failed") {
									kinds.delete(id)
								} else if (kind !== undefined) {
									kinds.set(id, kind)
								}
								return { ...state, kinds }
							})
						}
						// not through the queue: nobody reads that until the conversation is open
						if (keeping !== null && Option.isSome(update) && update.value._tag !== "commands") {
							keeping.push(update.value)
							if (keeping.length > 2 * REPLAY_MOST) {
								keeping.splice(0, keeping.length - REPLAY_MOST)
							}
						}
						// the commands it takes are what stands now, not its history
						if (Option.isSome(update) && (!replaying || update.value._tag === "commands")) {
							yield* Queue.offer(updates, update.value)
						}
					}
				})

			// one line at a time, as the stream cuts them: a cut at a read joins its rest
			const reading = yield* Effect.forkIn(
				child.stdout.pipe(
					Stream.decodeText(),
					Stream.splitLines,
					Stream.runForEach(onLine),
					Effect.catch(() => pipeFailed),
				),
				processScope,
			)
			const readingErrors = yield* Effect.forkIn(
				child.stderr.pipe(
					Stream.decodeText(),
					Stream.runForEach((chunk) => note(chunk, false)),
					Effect.ignore,
				),
				processScope,
			)
			const exited = Effect.gen(function* () {
				const code = yield* child.exitCode.pipe(
					Effect.map(Number),
					Effect.orElseSucceed(() => null),
				)
				yield* Fiber.await(reading)
				yield* Fiber.await(readingErrors)
				return code
			})
			// A broken pipe can precede the final reply and exit code (including command not found). Give both a bounded chance to arrive.
			const failed = Deferred.await(broken).pipe(
				Effect.andThen(Queue.shutdown(outbox)),
				Effect.andThen(Effect.sleep("250 millis")),
				Effect.as(null),
			)
			yield* Effect.forkScoped(
				Effect.raceFirst(exited, failed).pipe(
					Effect.onExit((exit) =>
						Effect.gen(function* () {
							const code = Exit.isSuccess(exit) ? exit.value : null
							const gone = yield* Ref.modify(conn, (state) => {
								const how = new AcpGone({
									// an exit of 127 is the shell saying the tool is not there, and the probe reads that word
									message:
										code === 0 ? "The agent closed." : `The agent stopped (exit ${code ?? "?"}).`,
									tail: state.tail,
									exit: code,
								})
								return [
									{ how, waiting: [...state.pending.values()] },
									{ ...state, pending: new Map(), openAsks: new Map(), gone: how },
								] as const
							})
							// the agent is gone: what it left waiting is lost, not hung
							for (const wait of gone.waiting) {
								yield* Deferred.fail(wait, gone.how)
							}
							// nothing more is said, and what reads from these ends with what they hold
							yield* Queue.end(updates)
							yield* Queue.end(asks)
							yield* Queue.shutdown(outbox)
							yield* Scope.close(processScope, Exit.void)
							yield* Deferred.succeed(ended, code === 0 ? ("closed" as const) : ("died" as const))
						}),
					),
				),
			)

			/** answers an ask as taken back, in the protocol's own words */
			const takeBack = (id: RequestId) =>
				send({ jsonrpc: "2.0", id, result: { outcome: { outcome: "cancelled" } } })

			const load = (
				sessionId: string,
				cwd: string,
				tools: KiraTools | null,
				servers: ReadonlyArray<AgentServer>,
				meta?: SessionMeta,
				takes?: Duration.Input,
			) =>
				Ref.update(conn, (state) => ({ ...state, replaying: true })).pipe(
					Effect.andThen(
						call(
							"session/load",
							{ sessionId, cwd, mcpServers: mcpServersOf(tools, servers), ...metaOf(meta) },
							Schema.Unknown,
							takes,
						).pipe(
							Effect.map((answer) => ({ sessionId, options: optionsOf(answer) })),
							// only the agent's own refusal is "it cannot": a lost or dead agent is not
							Effect.catchTag("AcpRefused", () => Effect.succeed(null)),
						),
					),
					Effect.ensuring(Ref.update(conn, (state) => ({ ...state, replaying: false }))),
				)

			const killKindly = child
				.kill({ killSignal: "SIGTERM", forceKillAfter: STOP_TAKES })
				.pipe(Effect.ignore)

			return {
				initialize: call(
					"initialize",
					{
						protocolVersion: 1,
						clientCapabilities: {
							fs: { readTextFile: false, writeTextFile: false },
							terminal: false,
						},
						clientInfo: { name: "kira", version: "1" },
					},
					InitializeAnswer,
				).pipe(
					Effect.map((answer): AgentAbout => ({
						name: answer.agentInfo?.name ?? null,
						version: answer.agentInfo?.version ?? null,
						protocolVersion: answer.protocolVersion ?? 1,
						authMethods: (answer.authMethods ?? []).flatMap((each) =>
							each.name === undefined ? [] : [each.name],
						),
						loadSession: answer.agentCapabilities?.loadSession === true,
						listsSessions: (answer.agentCapabilities?.sessionCapabilities?.list ?? null) !== null,
						mcpHttp: answer.agentCapabilities?.mcpCapabilities?.http === true,
						saysLimits:
							answer.agentCapabilities?.quota !== undefined &&
							answer.agentCapabilities.quota !== null,
					})),
				),
				newSession: (
					cwd: string,
					tools: KiraTools | null = null,
					servers: ReadonlyArray<AgentServer> = [],
					meta?: SessionMeta,
				) =>
					call(
						"session/new",
						{ cwd, mcpServers: mcpServersOf(tools, servers), ...metaOf(meta) },
						Schema.Unknown,
					).pipe(
						Effect.flatMap((answer) =>
							Schema.decodeUnknownEffect(NewSessionAnswer)(answer).pipe(
								Effect.mapBoth({
									onSuccess: ({ sessionId }) => ({ sessionId, options: optionsOf(answer) }),
									onFailure: () =>
										new AcpRefused({
											message:
												"The agent answered session/new in a shape this build does not know.",
											tail: "",
										}),
								}),
							),
						),
					),
				loadSession: (
					sessionId: string,
					cwd: string,
					tools: KiraTools | null = null,
					servers: ReadonlyArray<AgentServer> = [],
					meta?: SessionMeta,
				) => load(sessionId, cwd, tools, servers, meta),
				openConversation: (
					sessionId: string,
					cwd: string,
					tools: KiraTools | null = null,
					servers: ReadonlyArray<AgentServer> = [],
					meta?: SessionMeta,
				) =>
					Effect.gen(function* () {
						const said: Array<Replayed> = []
						yield* Ref.set(replayed, said)
						// a long conversation is read back whole before the agent answers
						const opened = yield* load(sessionId, cwd, tools, servers, meta, REPLAY_TAKES)
						return opened === null ? null : { opened, said: said.slice(-REPLAY_MOST) }
					}).pipe(Effect.ensuring(Ref.set(replayed, null))),
				listSessions: (cwd: string, most: number) =>
					Effect.gen(function* () {
						const found: Array<ListedSession> = []
						let cursor: string | null = null
						for (let page = 0; page < LIST_PAGES_MOST && found.length < most; page += 1) {
							const answer: typeof SessionList.Type = yield* call(
								"session/list",
								{ cwd, ...(cursor === null ? {} : { cursor }) },
								SessionList,
							)
							found.push(...answer.sessions)
							cursor = answer.nextCursor ?? null
							if (cursor === null) {
								break
							}
						}
						return found
					}),
				setMode: (sessionId: string, mode: string) =>
					Effect.asVoid(call("session/set_mode", { sessionId, modeId: mode }, Schema.Unknown)),
				setOption: (sessionId: string, option: string, value: string) =>
					Effect.map(
						call(
							"session/set_config_option",
							{ sessionId, configId: option, value },
							Schema.Unknown,
						),
						settingsIn,
					),
				prompt: (sessionId: string, text: string, attached: ReadonlyArray<AttachedItem> = []) =>
					call(
						"session/prompt",
						{
							sessionId,
							// what kira read for the words comes first, a block of its own, as data
							prompt: [
								...(attached.length === 0 ? [] : [{ type: "text", text: attachedBlock(attached) }]),
								{ type: "text", text },
							],
						},
						Schema.Unknown,
						// a turn takes as long as it takes
						null,
					).pipe(
						Effect.map((answer) => ({
							why: Option.getOrUndefined(readPromptAnswer(answer))?.stopReason ?? "end_turn",
							spent: spentOf(answer),
						})),
					),
				askLimits: call("quota/status", {}, Schema.Unknown).pipe(
					Effect.flatMap(limitsSaid),
					Effect.ignore,
				),
				cancel: (sessionId: string) =>
					// the asks it left open are answered as taken back: the spec asks that much
					Effect.gen(function* () {
						const open = yield* Ref.modify(conn, (state) => {
							const mine = [...state.openAsks].filter(
								([, openSession]) => openSession === sessionId || openSession === "",
							)
							const rest = new Map(state.openAsks)
							for (const [id] of mine) {
								rest.delete(id)
							}
							return [mine.map(([id]) => id), { ...state, openAsks: rest }] as const
						})
						for (const id of open) {
							yield* takeBack(id)
						}
						yield* send({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId } })
					}),
				updates: Queue.clear(updates),
				permissionAsks: Stream.fromQueue(asks),
				answerPermission: (id: number | string, optionId: string | null) =>
					Ref.update(conn, (state) => {
						const rest = new Map(state.openAsks)
						rest.delete(id)
						return { ...state, openAsks: rest }
					}).pipe(
						Effect.andThen(
							send({
								jsonrpc: "2.0",
								id,
								result: {
									outcome:
										optionId === null
											? { outcome: "cancelled" }
											: { outcome: "selected", optionId },
								},
							}),
						),
					),
				ended: Deferred.await(ended),
				whatItSaid: Ref.get(conn).pipe(Effect.map((state) => state.tail)),
				saidAnything: Ref.get(conn).pipe(Effect.map((state) => state.words)),
				saidPlainly: Ref.get(conn).pipe(Effect.map((state) => state.plainOut)),
				kill: killKindly,
			}
		})

	return { run }
})

/** Whether the agent's own words say it wants its person signed in before it will work. */
export const wantsSignIn = (message: string): boolean => /auth|sign|log ?in/iu.test(message)

/** What an agent that started says of itself: hello, and whether it opens a session. It never fails:
 * each way it could not is said as one of the ways a person is told, and it is stopped after. */
const probe = (connection: AcpConnection, dir: string): Effect.Effect<ProbeResult> => {
	/** No hello: what it wrote, and whether it talked plainly, tell a tool from an app. */
	const worded = (error: AcpError): Effect.Effect<ProbeResult> =>
		connection.saidPlainly.pipe(Effect.map((plain) => classify(error, plain)))
	return connection.initialize.pipe(
		Effect.flatMap((about) =>
			connection.newSession(dir).pipe(
				Effect.map((): ProbeResult => ({
					_tag: "Works",
					name: about.name,
					version: about.version,
					authMethods: about.authMethods,
					loadSession: about.loadSession,
				})),
				// a session it will not open until its person signed in says so; any other way it
				// refused is its own words, as are a lost or dead agent
				Effect.catchTags({
					AcpRefused: (refused): Effect.Effect<ProbeResult> =>
						Effect.succeed(
							wantsSignIn(refused.message)
								? { _tag: "SignInFirst", detail: refused.message }
								: { _tag: "NoAnswer", detail: refused.message },
						),
					AcpLost: (lost): Effect.Effect<ProbeResult> =>
						Effect.succeed({ _tag: "NoAnswer", detail: lost.message }),
					AcpGone: (gone): Effect.Effect<ProbeResult> =>
						Effect.succeed({ _tag: "NoAnswer", detail: gone.message }),
				}),
			),
		),
		// each way it did not say hello is its own to word
		Effect.catch(worded),
		// the agent is stopped whichever way the probe ends
		Effect.ensuring(connection.kill),
	)
}

/** Asks a start command whether it speaks the protocol, in a folder of its own. */
export const probeWith =
	(acp: AcpFactory) =>
	(
		command: string,
		cwd: string,
		env?: Readonly<Record<string, string>>,
	): Effect.Effect<ProbeResult, never, FileSystem.FileSystem> =>
		Effect.scoped(
			Effect.flatMap(FileSystem.FileSystem, (fs) =>
				fs.makeTempDirectoryScoped().pipe(
					Effect.flatMap((dir) =>
						acp.run({ command, cwd: dir, env }).pipe(
							Effect.flatMap((connection) => probe(connection, dir)),
							// the shell itself would not start it: the one way `run` fails, said as the shell said
							Effect.catch((error: AcpError): Effect.Effect<ProbeResult> =>
								Effect.succeed(classify(error, false)),
							),
						),
					),
					// a folder that could not be made is no word about the tool
					Effect.catchTag("PlatformError", (error): Effect.Effect<ProbeResult> =>
						Effect.succeed({ _tag: "NoAnswer", detail: error.message }),
					),
				),
			),
		)

/** Why a probe failed, said as one of the ways a person is told. */
const classify = (error: AcpError, saidPlainly: boolean): ProbeResult => {
	const said = error.tail
	// a tool that is not there: the shell says so, as exit 127 or its words
	if (
		error._tag === "AcpGone" &&
		(error.exit === 127 || /command not found/u.test(`${error.message} ${said}`))
	) {
		return { _tag: "NotInstalled", detail: last(said) }
	}
	// something that talked on its standard out, but not in lines of JSON: a normal app run
	if (saidPlainly) {
		return { _tag: "NotAcp", detail: last(said) }
	}
	return { _tag: "NoAnswer", detail: last(said) || "The agent never answered." }
}

/** The end of what was written, for a person to read. */
const last = (said: string): string => said.slice(-400)
