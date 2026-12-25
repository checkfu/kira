import { rowOf } from "@kira/board/ModelProviders"
import { UiRpc } from "effect/ui"
import { Effect, Option, Schema } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { CodeTitle, HARNESS_LABELS, titleOfPrompt } from "@kira/board/CodeSessions"
import type { CodeHarness, CodeSessionListed } from "@kira/board/CodeSessions"
import { MachineId, MachineName } from "@kira/board/Machines"
import { StartFrom as StartPick } from "@kira/board/StartFrom"
import { SecureRandom } from "effect/crypto"
import { AppCommand } from "./AppCommand.ts"
import {
	CodeListed,
	CodeSessions,
	KiraClient,
	Machines,
	TeamCodeSessions,
	Thread,
	ChannelPages,
	ChannelThreadOf,
} from "./Kira.ts"
import { Failure, madeOnce } from "./kira/Client.ts"
import { stillOpen } from "./StillOpen.ts"

// Code's side of the screen: start a session on one of your machines, and see how
// the sessions on machines stand. kira starts nothing itself and holds none of a tool's sign-ins.

/** A coding tool's name as people know it. */
export const harnessLabel = (harness: CodeHarness) => HARNESS_LABELS[harness]

/** A session that was started: where to go to see it. */
export const CodeStarted = Schema.Struct({ id: Schema.String })

/** Start a session on one of your machines, by one of its agents, which is asked its first words. */
export class StartCode extends AppCommand.Service<StartCode>()("kira/StartCode", {
	args: {
		/** its id, where files went ahead of it; made here when left out */
		id: Schema.optionalKey(Schema.String),
		prompt: Schema.String,
		project: Schema.NullOr(Schema.String),
		machine: MachineId,
		/** which of the machine's agents runs it */
		agent: Schema.optionalKey(Schema.String),
		/** that agent's name, as its person knows it: kept on the session, to say while its machine is away */
		agentName: Schema.optionalKey(Schema.String),
		/** the message it is started from, when it is: that message then shows the session */
		askedIn: Schema.NullOr(Schema.String),
		/** the session it goes on from */
		after: Schema.optionalKey(Schema.String),
		/** the conversation with that agent on that machine it opens, had before kira */
		conversation: Schema.optionalKey(Schema.String),
		/** what it is called; its first words when left out */
		title: Schema.optionalKey(CodeTitle),
		/** the issue it works on, when it is started from one */
		issue: Schema.optionalKey(Schema.String),
		/** where it starts from: a branch or a pull request of its project; its base branch when left out */
		base: Schema.optionalKey(StartPick),
		/** it is given kira's tools: it reads kira and comments, on a key of its own until it ends */
		tools: Schema.optionalKey(Schema.Boolean),
		/** with those, it may start other sessions of its person's, that work as it does */
		mayStart: Schema.optionalKey(Schema.Boolean),
		/** its agent is given a browser on the machine */
		browser: Schema.optionalKey(Schema.Boolean),
		/** the project's tool servers left out of it, by their keys */
		without: Schema.optionalKey(Schema.Array(Schema.String)),
		/** the project's other repositories left out of it, by their addresses */
		withoutRepos: Schema.optionalKey(Schema.Array(Schema.String)),
	},
	success: CodeStarted,
	error: Failure,
	// a session started from a message shows under it: the threads read again
	invalidates: () => [
		CodeSessions,
		TeamCodeSessions,
		CodeListed,
		Thread,
		ChannelPages,
		ChannelThreadOf,
	],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({
				id: chosen,
				prompt,
				project,
				machine,
				agent,
				agentName,
				askedIn,
				after,
				conversation,
				title,
				issue,
				base,
				tools,
				mayStart,
				browser,
				without = [],
				withoutRepos = [],
			}) =>
				Effect.gen(function* () {
					const id = chosen ?? `code_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const key = yield* random.uuidV4()
					const asked = prompt.trim()
					// another than was asked for, where that conversation is open in a session already
					const started = yield* madeOnce(
						UiRpc.wrap(
							client.CodeStart({
								session: {
									id,
									title: title ?? titleOfPrompt(asked),
									project,
									machine,
									harness: "acp",
									...(agent === undefined ? {} : { agent }),
									...(agentName === undefined ? {} : { agentName }),
									...(asked === "" ? {} : { prompt: asked }),
									...(after === undefined ? {} : { after }),
									...(conversation === undefined ? {} : { conversation }),
									...(issue === undefined ? {} : { issue }),
									...(base === undefined ? {} : { base }),
									...(tools === true ? { tools: true } : {}),
									...(tools === true && mayStart === true ? { mayStart: true } : {}),
									...(browser === true ? { browser: true } : {}),
									...(without.length === 0 ? {} : { without }),
									...(withoutRepos.length === 0 ? {} : { withoutRepos }),
								},
								key,
								...(askedIn === null ? {} : { askedIn }),
							}),
						),
					)
					return { id: started.id }
				}).pipe(UiRpc.wrap)
		}),
	)
}

/** Disconnect one of your machines: its sign-in ends, and its sessions close to everyone. */
export class RevokeMachine extends AppCommand.Service<RevokeMachine>()("kira/RevokeMachine", {
	args: { id: MachineId },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [Machines, CodeSessions, TeamCodeSessions],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			KiraClient,
			(client) =>
				({ id }) =>
					UiRpc.wrap(Effect.asVoid(client.MachineRevoke({ id }))),
		),
	)
}

/** Give one of your machines another name: what its sessions say they run on. */
export class RenameMachine extends AppCommand.Service<RenameMachine>()("kira/RenameMachine", {
	args: { id: MachineId, name: MachineName },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [Machines],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			KiraClient,
			(client) =>
				({ id, name }) =>
					UiRpc.wrap(Effect.asVoid(client.MachineRename({ id, name }))),
		),
	)
}

/** "now", "5m", "3h", "2d" */
export const ageOf = (at: number, now: number | null) => {
	// before the shared clock's first reading there is no age to say
	if (now === null) {
		return ""
	}
	const minutes = Math.max(0, Math.round((now - at) / 60_000))
	if (minutes < 1) {
		return "now"
	}
	if (minutes < 60) {
		return `${minutes}m`
	}
	const hours = Math.round(minutes / 60)
	if (hours < 24) {
		return `${hours}h`
	}
	return `${Math.round(hours / 24)}d`
}

type SessionsResult = AsyncResult.AsyncResult<ReadonlyArray<CodeSessionListed>, unknown>

/** The signed-in person's sessions, the last changed first. */
export const codeSessionsOf = (result: SessionsResult): ReadonlyArray<CodeSessionListed> =>
	Option.match(stillOpen(result), {
		onNone: () => [],
		onSome: (sessions) => sessions.toSorted((a, b) => b.updatedAt - a.updatedAt),
	})

/** A model's id without the route it is reached by. */
const unrouted = (id: string) => id.split("/").at(-1) ?? id

/** A model's id as it is told from another's: with no route, and "5.5" the same as "5-5". */
const sameModel = (id: string) => unrouted(id).replaceAll(".", "-")

/**
 * The models a person picks from, where the route is not theirs to choose: one row a model, named
 * without its route, the first way the host lists it kept. SEEN: "claude-sonnet-5-5" and
 * "cloudflare-ai-gateway/claude-sonnet-5-5" were both offered, as ids, and read as one model twice.
 */
export const modelChoices = (
	ids: ReadonlyArray<string>,
): ReadonlyArray<{ readonly id: string; readonly name: string }> =>
	ids.flatMap((id, at) =>
		ids.findIndex((other) => sameModel(other) === sameModel(id)) === at
			? [{ id, name: modelLabel(unrouted(id)) }]
			: [],
	)

const PROVIDER_NAMES = new Map([
	["openrouter", "OpenRouter"],
	["cloudflare-ai-gateway", "AI Gateway"],
	["cloudflare-workers-ai", "Workers AI"],
	["vercel", "Vercel"],
])

/** The providers a model's family says it is of, by what its name begins with. */
const FAMILIES: ReadonlyArray<readonly [RegExp, string]> = [
	[/^claude/u, "Anthropic"],
	[/^(?:gpt|chatgpt|o\d)/u, "OpenAI"],
	[/^gemini/u, "Google Gemini"],
	[/^glm/u, "Z.ai"],
]

/**
 * Whose model it is, in words, and by which route it is reached when the host names one:
 * "Anthropic", or "Anthropic via AI Gateway". A route that is itself a provider names that
 * provider ("anthropic/…"). Null where nothing says: no provider is guessed.
 */
export const modelProvider = (id: string): string | null => {
	const parts = id.split("/")
	const name = parts.at(-1) ?? id
	const route = parts.length > 1 ? parts[0] : undefined
	const via = route === undefined ? undefined : PROVIDER_NAMES.get(route)
	// a route that is only a way to reach models says nothing of whose it is: the family does
	const owner =
		(via !== undefined || route === undefined ? undefined : rowOf(route)?.label) ??
		FAMILIES.find(([family]) => family.test(name))?.[1]
	return owner === undefined ? (via ?? null) : via === undefined ? owner : `${owner} via ${via}`
}

/**
 * A model's name to show: "claude-sonnet-5-5" reads "Claude Sonnet 5.5", "gpt-6.2-sol" reads
 * "GPT-6.2 Sol", and a routed one names its route: "Claude Sonnet 5.5 · OpenRouter".
 */
export const modelLabel = (id: string) => {
	const parts = id.split("/")
	const name = parts.at(-1) ?? id
	const words = name
		.replaceAll(/(\d)-(\d)/gu, "$1.$2")
		.split("-")
		.map((word) => (word === "gpt" ? "GPT" : word.charAt(0).toUpperCase() + word.slice(1)))
	const shown =
		words[0] === "GPT" && words[1] !== undefined ? [`GPT-${words[1]}`, ...words.slice(2)] : words
	const route = parts.length > 1 ? parts[0] : undefined
	return route === undefined
		? shown.join(" ")
		: `${shown.join(" ")} · ${PROVIDER_NAMES.get(route) ?? route}`
}
