import type { AttachedItem } from "@kira/wire/Machine"
import { CHANGE_TEXT_MOST, CodeChange, CodeEvent, PLAN_TOOL } from "@kira/wire/MachineApi"
import * as Schema from "effect/Schema"
import { withoutSecrets } from "./Secrets.ts"
import type { PermissionAsk, Update } from "./Acp.ts"

// An agent's sayings as kira's feed carries them. The types are the very ones a
// hosted session's feed uses (apps/server/src/CheckfuEvents.ts), so turnsOf and
// the session page read an ACP session exactly as they read a hosted one, and
// no screen changes for the new kind of session.
//
// The feed keeps a little state per session: message chunks gather into one
// saying, a tool call is said once and then only as it changes, and every event
// gets a place of its own, so (session, seq) stays one event a place.

/** The feed's types, as the hosted feed says them. */
export const FEED_TYPES = {
	userMessage: "user.message",
	agentMessage: "agent.message",
	toolUse: "agent.tool_use",
	toolResult: "agent.tool_result",
	running: "session.status_running",
	idle: "session.status_idle",
	terminated: "session.status_terminated",
	startedOver: "session.started_over",
} as const

type FeedEvent = CodeEvent

/** What the feed needs to place an event: where the session's count begins, and the id to grow from. */
interface FeedPlace {
	readonly seq: number
	readonly id: string
}

/** What the feed remembers of one tool call, from its first word to its result. */
interface ToolSaid {
	readonly title: string
	readonly kind: string
	/** the diffs already said, by their file */
	readonly saidPaths: Set<string>
	/** the result is said: nothing says it twice */
	readonly resultSaid: boolean
	readonly output: string | null
}

/** The asks left open, by their wire id: the answer lands on the call it belongs to. */
interface AskSaid {
	readonly toolCallId: string | null
	readonly title: string
	readonly kind: string
}

/** The little state one ACP session's feed keeps. */
export interface AcpFeed {
	/** the next place any event will take */
	readonly nextSeq: () => number
	/** what the agent may run without asking, as it has said: kept, not said in chat */
	readonly commands: () => ReadonlyArray<string>
	/** the mode it is working in, as last said */
	readonly mode: () => string | null
	/** the person's words: where every turn opens */
	readonly userSaid: (text: string, attached?: ReadonlyArray<AttachedItem>) => FeedEvent
	/** the turn under way */
	readonly running: () => FeedEvent
	/** one saying or change of the agent, as feed events (none where there is nothing to say) */
	readonly update: (update: Update) => ReadonlyArray<FeedEvent>
	/** where the agent asks to run something gated */
	readonly ask: (ask: PermissionAsk) => ReadonlyArray<FeedEvent>
	/** the answer to one of those: the gate lands on the call it belongs to, and the turn is at work again; none for an ask that is not open */
	readonly answered: (
		askId: number | string,
		optionId: string | null,
		optionKind?: string,
	) => ReadonlyArray<FeedEvent>
	/** the turn is over, and why */
	readonly ended: (why: string, tokens: number) => ReadonlyArray<FeedEvent>
	/** the agent died: what it wrote last is said */
	readonly died: (tail: string) => ReadonlyArray<FeedEvent>
	/** the agent began a new session where it had one: it remembers none of the earlier turns */
	readonly startedOver: () => ReadonlyArray<FeedEvent>
}

/** A text with what looks like a secret taken out, before anything leaves the machine. */
const said = (text: string): string => withoutSecrets(text)

/** One line of it, for a call's input: what it actually ran or opened. */
const oneLine = (text: string): string => said(text).replaceAll(/\s+/gu, " ").trim().slice(0, 400)

/** The kinds of answer the page knows a way by; a way of another kind is a yes, once. */
const isWay = Schema.is(
	Schema.Literals(["allow_once", "allow_always", "reject_once", "reject_always"]),
)
type Way = NonNullable<CodeEvent["ask"]>["choices"][number]["kind"]

/** How a way answers: the kind the agent gave where the page knows it, else its name (reject_* is a no), else a yes. */
const kindOf = (option: { readonly id: string; readonly kind?: string | undefined }): Way =>
	option.kind !== undefined && isWay(option.kind)
		? option.kind
		: option.id.startsWith("reject")
			? "reject_once"
			: "allow_once"

/** One of the agent's own ways to answer, as the feed carries it to the page. */
const wayOf = (
	option: PermissionAsk["options"][number],
): NonNullable<CodeEvent["ask"]>["choices"][number] => ({
	id: option.id,
	name: option.name,
	kind: kindOf(option),
})

/** How the protocol's kind of call is said in the feed. */
const KIND_OF = new Map([
	["read", "read"],
	["edit", "write"],
	["delete", "write"],
	["move", "write"],
	["search", "search"],
	["execute", "execute"],
	["fetch", "web"],
	["think", "other"],
	["other", "other"],
])

/** How one of the agent's diffs becomes the feed's change: the whole file after, cut where long. */
const changeOf = (diff: {
	readonly path: string
	readonly oldText: string | null
	readonly newText: string
}): CodeChange => {
	const cut =
		(diff.oldText?.length ?? 0) > CHANGE_TEXT_MOST || diff.newText.length > CHANGE_TEXT_MOST
	const before = cut ? (diff.oldText ?? "").slice(0, CHANGE_TEXT_MOST) : (diff.oldText ?? "")
	const after = cut ? diff.newText.slice(0, CHANGE_TEXT_MOST) : diff.newText
	return CodeChange.make({
		path: diff.path,
		edits: [{ before, after }],
		whole: diff.oldText === null,
		cut,
	})
}

/** The feed of one ACP session, holding what it needs to say each thing once. */
export const make = (
	place: FeedPlace,
	now: () => string = () => new Date().toISOString(),
): AcpFeed => {
	let seq = place.seq
	let count = 0
	let buffer: string | null = null
	const tools = new Map<string, ToolSaid>()
	const asks = new Map<number | string, AskSaid>()
	let commands: ReadonlyArray<string> = []
	let mode: string | null = null

	/** one place for one event: a fresh seq and a fresh id each time */
	const next = (): FeedPlace => {
		count += 1
		return { seq: seq++, id: `${place.id}-${count}` }
	}

	const event = (parts: Omit<FeedEvent, "seq" | "id" | "at">): FeedEvent => {
		const at = next()
		return CodeEvent.make({ seq: at.seq, id: at.id, at: now(), ...parts })
	}

	/** the gathered words of the agent, said once */
	const flush = (): FeedEvent | null => {
		if (buffer === null || buffer.trim() === "") {
			buffer = null
			return null
		}
		const text = buffer
		buffer = null
		return event({
			type: FEED_TYPES.agentMessage,
			text: said(text),
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
		})
	}
	/** the turn under way */
	const running = (): FeedEvent =>
		event({
			type: FEED_TYPES.running,
			text: "",
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
		})

	return {
		nextSeq: () => seq,
		commands: () => commands,
		mode: () => mode,
		userSaid: (text, attached = []) =>
			event({
				type: FEED_TYPES.userMessage,
				text: said(text),
				...(attached.length === 0
					? {}
					: { attached: attached.map(({ name, title }) => ({ name, title })) }),
				tool: null,
				toolId: null,
				kind: null,
				isError: false,
				tokens: 0,
			}),
		running,
		update: (update) => {
			switch (update._tag) {
				// the agent's words gather: one reply, not one bubble a chunk
				case "message": {
					buffer = buffer === null ? update.text : `${buffer}${update.text}`
					return []
				}
				// its thinking is its own to say; v1 keeps it out of the chat
				case "thinking":
					return []
				case "tool_call": {
					// the gathered words are said before the call: the reply comes before what it did
					const spoken = flush()
					const events: Array<FeedEvent> = spoken === null ? [] : [spoken]
					const known = tools.get(update.id)
					const title = said(update.title ?? known?.title ?? "")
					const kind = KIND_OF.get(update.kind ?? known?.kind ?? "other") ?? "other"
					const input = update.rawInput !== undefined ? oneLine(update.rawInput) : ""
					// the call is said once, at its first word; a later word only changes it
					const held: ToolSaid =
						known === undefined
							? {
									title,
									kind,
									saidPaths: new Set(),
									resultSaid: false,
									output: update.output ?? null,
								}
							: {
									...known,
									...(title !== "" ? { title } : {}),
									...(update.output !== undefined && known.output === null
										? { output: update.output }
										: {}),
								}
					tools.set(update.id, held)
					// a call that came with its diffs says them, not a card for the call besides
					if (known === undefined && (update.diffs?.length ?? 0) === 0) {
						events.push(
							event({
								type: FEED_TYPES.toolUse,
								// what it actually ran or opened, where the protocol said one
								text: input !== "" ? input : title,
								tool: title === "" ? "tool" : title,
								toolId: update.id,
								kind,
								isError: false,
								tokens: 0,
							}),
						)
					}
					// each diff is said once, by its file
					for (const diff of update.diffs ?? []) {
						if (held.saidPaths.has(diff.path)) {
							continue
						}
						held.saidPaths.add(diff.path)
						events.push(
							event({
								type: FEED_TYPES.toolUse,
								text: title,
								tool: title === "" ? "tool" : title,
								toolId: update.id,
								kind: "write",
								isError: false,
								tokens: 0,
								change: changeOf(diff),
							}),
						)
					}
					// what it printed is kept for the result
					if (update.output !== undefined && held.output === null) {
						tools.set(update.id, { ...held, output: update.output })
					}
					// the result is said once, on the word that finished it
					const finished = update.status === "completed" || update.status === "failed"
					if (finished && !held.resultSaid) {
						tools.set(update.id, { ...held, resultSaid: true })
						events.push(
							event({
								type: FEED_TYPES.toolResult,
								// the agent's own error, where it gave one
								text:
									update.status === "failed"
										? said(update.output ?? "It did not go through.")
										: said(update.output ?? ""),
								tool: null,
								toolId: update.id,
								kind: null,
								isError: update.status === "failed",
								tokens: 0,
							}),
						)
					}
					return events
				}
				case "plan": {
					// the gathered words are said before the plan
					const spoken = flush()
					// the card's own id names its call: no place is taken for the id, or the count would have a hole
					const at = next()
					const card = CodeEvent.make({
						seq: at.seq,
						id: at.id,
						at: now(),
						type: "agent.custom_tool_use",
						text: said(update.entries.join("\n")),
						tool: PLAN_TOOL,
						toolId: at.id,
						kind: null,
						isError: false,
						tokens: 0,
					})
					return spoken === null ? [card] : [spoken, card]
				}
				case "command":
					// kept as data for the composer's later use; nothing says them in chat
					commands = update.commands
					return []
				case "mode":
					mode = update.mode
					return []
			}
		},
		ask: (ask) => {
			// the gathered words are said before the ask: the reply comes before what it waits on
			const spoken = flush()
			const meta = {
				toolCallId: ask.toolCallId,
				title: ask.title,
				kind: ask.toolCallId !== null ? (tools.get(ask.toolCallId)?.kind ?? "execute") : "execute",
			}
			asks.set(ask.id, meta)
			const card = event({
				type: FEED_TYPES.toolUse,
				text: said(ask.title),
				tool: ask.title,
				// the gate lands on the card of the call it belongs to
				toolId: meta.toolCallId ?? `ask_${String(ask.id)}`,
				kind: meta.kind,
				isError: false,
				tokens: 0,
				gate: "asked",
				// the ask by its id, and the agent's own ways to answer it: the page words and
				// orders them the same for every agent, and sends the one its person picks back
				ask: { id: String(ask.id), choices: ask.options.map(wayOf) },
			})
			// the turn rests on the ask until it is answered: the page says it needs its person
			const rests = event({
				type: FEED_TYPES.idle,
				text: "requires_action",
				tool: null,
				toolId: null,
				kind: null,
				isError: false,
				tokens: 0,
			})
			return spoken === null ? [card, rests] : [spoken, card, rests]
		},
		answered: (askId, optionId, optionKind) => {
			const ask = asks.get(askId)
			if (ask === undefined) {
				return []
			}
			asks.delete(askId)
			// a taking-back is a no: the feed has no word between yes and no. The agent's own
			// ways say which they are: reject_* is a no, anything else a yes.
			const gate = event({
				type: "user.tool_confirmation",
				text: "",
				tool: null,
				toolId: ask.toolCallId ?? `ask_${String(askId)}`,
				kind: null,
				isError: false,
				tokens: 0,
				gate:
					optionId === null || kindOf({ id: optionId, kind: optionKind }).startsWith("reject")
						? "denied"
						: "allowed",
			})
			// answered, the turn goes on: said as any turn at work is, so the page stops waiting too
			return [gate, running()]
		},
		ended: (why, tokens) => {
			const last = flush()
			return [
				...(last === null ? [] : [last]),
				event({
					type: FEED_TYPES.idle,
					text: why,
					tool: null,
					toolId: null,
					kind: null,
					isError: false,
					tokens,
				}),
			]
		},
		startedOver: () => [
			event({
				type: FEED_TYPES.startedOver,
				text: "",
				tool: null,
				toolId: null,
				kind: null,
				isError: false,
				tokens: 0,
			}),
		],
		died: (tail) => {
			const last = flush()
			return [
				...(last === null ? [] : [last]),
				event({
					type: FEED_TYPES.terminated,
					text: said(tail),
					tool: null,
					toolId: null,
					kind: null,
					isError: true,
					tokens: 0,
				}),
			]
		},
	}
}

/** The feed's events decode as the board's own feed does: the same schema proves it. */
export const decodesAsCodeEvent = Schema.is(CodeEvent)
