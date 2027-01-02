import type { AttachedItem, KiraNote } from "@kira/wire/Machine"
import {
	ASK_CHANGES_MOST,
	ASK_CHANGES_TEXT_MOST,
	CHANGE_TEXT_MOST,
	CodeChange,
	CodeEvent,
	cutSaying,
	PLAN_LIMIT,
	PLAN_TOOL,
} from "@kira/wire/MachineApi"
import type { ContextUse, NEVER_BEGUN, TurnTokens } from "@kira/wire/MachineApi"
import * as Schema from "effect/Schema"
import { secretsIn, withoutKeys, withoutSecrets, withoutThese } from "./Secrets.ts"
import type { PermissionAsk, Replayed, Update } from "./Acp.ts"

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
	leftOut: "session.servers_left_out",
	fromBefore: "session.from_before",
	error: "session.error",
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
	/** what it runs or opens, as the agent last said it */
	readonly input: string
	/** the same as it was given, for an ask about it */
	readonly asked: string
	/** all that it would change, as the agent last said it: a later word replaces an earlier one whole */
	readonly changes: ReadonlyArray<CodeChange>
	/** the changes the feed has said of it, and which telling of them that was */
	readonly told: { readonly changes: ReadonlyArray<CodeChange>; readonly telling: number }
	/** the result is said: nothing says it twice */
	readonly resultSaid: boolean
	readonly output: string | null
	/** the call that started the helper which made it; none for the agent's own */
	readonly parent: string | undefined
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
	/** the person's words, or kira's with its note: where every turn opens */
	readonly userSaid: (
		text: string,
		attached?: ReadonlyArray<AttachedItem>,
		kira?: KiraNote,
	) => FeedEvent
	/** the turn under way */
	readonly running: () => FeedEvent
	/** one saying or change of the agent, as feed events (none where there is nothing to say) */
	readonly update: (update: Update) => ReadonlyArray<FeedEvent>
	/** the agent's words that gather and are not said yet */
	readonly unsaid: () => string
	/** where the agent asks to run something gated */
	readonly ask: (ask: PermissionAsk) => ReadonlyArray<FeedEvent>
	/** the answer to one of those: the gate lands on the call it belongs to, and the last answer resumes the turn; none for an ask that is not open */
	readonly answered: (
		askId: number | string,
		optionId: string | null,
		optionKind?: string,
	) => ReadonlyArray<FeedEvent>
	/** the turn is over, why, and what it used where the agent said it */
	readonly ended: (why: string, spent: TurnTokens | null) => ReadonlyArray<FeedEvent>
	/** the turn did not go: its person's plan has nothing left, in the agent's own words, and until when where it says */
	readonly usedUp: (words: string, resets?: number) => ReadonlyArray<FeedEvent>
	/** the turn did not begin, and why: its words are in the conversation, and the agent never had them */
	readonly notBegun: (why: string, kind?: typeof NEVER_BEGUN) => ReadonlyArray<FeedEvent>
	/** the agent died: what it wrote last is said */
	readonly died: (tail: string) => ReadonlyArray<FeedEvent>
	/** the agent began a new session where it had one: it remembers none of the earlier turns */
	readonly startedOver: () => ReadonlyArray<FeedEvent>
	/** Tool servers of its project that its agent was not given, each with why. */
	readonly leftOut: (servers: ReadonlyArray<string>) => ReadonlyArray<FeedEvent>
}

/** A text with what looks like a secret taken out, before anything leaves the machine. */
const said = (text: string): string => withoutSecrets(text)

/** The most of a call's input the feed carries: a person allows it by this, so a cut one says so. */
const INPUT_MOST = 4000
/** The most of it where its person is asked: they say yes to what they read. */
const ASK_SHOWN_MOST = 20_000
/** The most of the folder a call names that the feed carries. */
const FOLDER_SHOWN_MOST = 1000
/** The most of either that is looked through for secrets: past what is shown, and no more, as it may be a whole file. */
const INPUT_READ_MOST = 2 * ASK_SHOWN_MOST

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

const isSame = Schema.toEquivalence(CodeChange)
const sizeOf = ({ path, edits }: CodeChange): number =>
	edits.reduce((sum, { before, after }) => sum + before.length + after.length, path.length)

/** What an ask says to its person of the changes a yes is for: as whole as they fit, and how many did not. */
const changesAsked = (changes: ReadonlyArray<CodeChange>) => {
	const shown = changes.map((change) => ({
		...change,
		path: withoutKeys(change.path),
		edits: change.edits.map(({ before, after }) => ({
			before: withoutKeys(before),
			after: withoutKeys(after),
		})),
	}))
	const past = shown.findIndex(
		(_, at) =>
			at >= ASK_CHANGES_MOST ||
			shown.slice(0, at + 1).reduce((sum, change) => sum + sizeOf(change), 0) >
				ASK_CHANGES_TEXT_MOST,
	)
	const fitting = past === -1 ? shown : shown.slice(0, past)
	return {
		changes: fitting,
		more: shown.length - fitting.length,
		isWhole:
			fitting.length === changes.length &&
			changes.every((change, at) => {
				const as = fitting[at]
				return !change.cut && as !== undefined && isSame(change, as)
			}),
	}
}

/** The feed of one ACP session, holding what it needs to say each thing once. */
export const make = (
	place: FeedPlace,
	now: () => string = () => new Date().toISOString(),
): AcpFeed => {
	let seq = place.seq
	let buffer: string | null = null
	const tools = new Map<string, ToolSaid>()
	const asks = new Map<number | string, AskSaid>()
	/** the secrets each call has named so far: it may say one again later, where nothing says it is one */
	const named = new Map<string, ReadonlySet<string>>()
	/** How a call's title and input, or an ask's about it, are said to everybody. */
	const hidingOf = (call: string | null, texts: ReadonlyArray<string>) => {
		const found = secretsIn(texts)
		const secrets = new Set([...((call === null ? undefined : named.get(call)) ?? []), ...found])
		if (call !== null && found.size > 0) {
			named.set(call, secrets)
		}
		return (text: string): string => withoutThese(text, secrets)
	}
	/** how full its context is, as the agent last said: a turn's end carries it */
	let context: ContextUse | null = null

	/** one place for one event, named by it: a restart goes on from the last, so no name comes twice */
	const next = (): FeedPlace => {
		const at = { seq, id: `${place.id}-${seq}` }
		seq += 1
		return at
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
	/**
	 * What the feed has not said yet of a call's changes. More of them are said beside those before.
	 * Others than before are told again, all of them, as the call's next telling: at once where a file
	 * is new, else once the call is `settled`, as an agent may say one change over and over while it writes it.
	 */
	const changesOf = (id: string, settled: boolean): ReadonlyArray<FeedEvent> => {
		const held = tools.get(id)
		if (held === undefined || held.changes === held.told.changes) {
			return []
		}
		const { changes, told } = held
		const isMore = told.changes.every((change, at) => {
			const now = changes[at]
			return now !== undefined && isSame(change, now)
		})
		const isNewFile = changes.some(({ path }) => !told.changes.some((each) => each.path === path))
		if (!isMore && !settled && !isNewFile) {
			return []
		}
		const telling = isMore ? told.telling : told.telling + 1
		tools.set(id, { ...held, told: { changes, telling } })
		return (isMore ? changes.slice(told.changes.length) : changes).map((change) =>
			event({
				type: FEED_TYPES.toolUse,
				text: held.title,
				tool: held.title === "" ? "tool" : held.title,
				toolId: id,
				kind: "write",
				isError: false,
				tokens: 0,
				change: telling === 0 ? change : { ...change, telling },
				...(held.parent === undefined ? {} : { parent: held.parent }),
			}),
		)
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

	const ended: AcpFeed["ended"] = (why, spent) => {
		const last = flush()
		// a call its agent never said the end of is as settled as it gets
		const unsaid = [...tools.keys()].flatMap((id) => changesOf(id, true))
		return [
			...(last === null ? [] : [last]),
			...unsaid,
			event({
				type: FEED_TYPES.idle,
				text: why,
				tool: null,
				toolId: null,
				kind: null,
				isError: false,
				tokens: spent === null ? 0 : spent.input + spent.output + spent.cached,
				...(spent === null ? {} : { spent }),
				...(context === null ? {} : { context }),
			}),
		]
	}

	return {
		nextSeq: () => seq,
		userSaid: (text, attached = [], kira) =>
			event({
				type: FEED_TYPES.userMessage,
				text: said(text),
				...(attached.length === 0
					? {}
					: { attached: attached.map(({ name, title }) => ({ name, title })) }),
				...(kira === undefined ? {} : { kira }),
				tool: null,
				toolId: null,
				kind: null,
				isError: false,
				tokens: 0,
			}),
		running,
		unsaid: () => buffer ?? "",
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
					const given = (update.rawInput ?? "").trim()
					const read = given.slice(0, INPUT_READ_MOST)
					const hide = hidingOf(update.id, [update.title ?? "", read])
					const title = hide(update.title ?? known?.title ?? "")
					const kind = KIND_OF.get(update.kind ?? known?.kind ?? "other") ?? "other"
					// as it was given, its lines kept: joined, a script would read as another one
					const input =
						cutSaying(hide(read), INPUT_MOST, given.length - read.length) || (known?.input ?? "")
					const asked = given || (known?.asked ?? "")
					// the call is said once, at its first word; a later word only changes it
					const output = update.output ?? known?.output ?? null
					const finished = update.status === "completed" || update.status === "failed"
					const resultSaid = finished || known?.resultSaid === true
					const held: ToolSaid = {
						title: title || known?.title || "",
						kind: known?.kind ?? kind,
						input,
						asked,
						changes:
							update.diffs === undefined || update.diffs.length === 0
								? (known?.changes ?? [])
								: update.diffs.map(changeOf),
						told: known?.told ?? { changes: [], telling: 0 },
						resultSaid,
						output: resultSaid ? null : output,
						parent: update.parent ?? known?.parent,
					}
					tools.set(update.id, held)
					const helped = held.parent === undefined ? {} : { parent: held.parent }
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
								...helped,
								...(update.background === undefined ? {} : { background: update.background }),
							}),
						)
					}
					events.push(...changesOf(update.id, finished))
					if (finished && !known?.resultSaid) {
						events.push(
							event({
								type: FEED_TYPES.toolResult,
								text: said(output ?? (update.status === "failed" ? "It did not go through." : "")),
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
				case "context":
					context = update.use
					return []
				case "mode":
				case "commands":
				case "options":
				case "limits":
					return []
			}
		},
		ask: (ask) => {
			// the gathered words are said before the ask: the reply comes before what it waits on
			const spoken = flush()
			const call = ask.toolCallId === null ? undefined : tools.get(ask.toolCallId)
			// what a yes would change: what the ask says, else what its call last said
			const own = (ask.diffs ?? []).map(changeOf)
			const changes = own.length > 0 ? own : (call?.changes ?? [])
			if (ask.toolCallId !== null && call !== undefined) {
				tools.set(ask.toolCallId, { ...call, changes })
			}
			const before = ask.toolCallId === null ? [] : changesOf(ask.toolCallId, true)
			const asked = changesAsked(changes)
			// all that a yes would run: what the ask says, else what its call last said
			const whole = (ask.rawInput ?? "").trim() || call?.asked || ask.title
			const read = whole.slice(0, INPUT_READ_MOST)
			const unread = whole.length - read.length
			const readTitle = ask.title.slice(0, INPUT_READ_MOST)
			const titled = (text: string) =>
				cutSaying(text, ASK_SHOWN_MOST, ask.title.length - readTitle.length)
			const shown = withoutKeys(read)
			// its person says yes to this, so it is as whole as it can be. Everybody in the workspace reads the
			// event: its own words are those of any call
			const theirs = {
				title: titled(withoutKeys(readTitle)),
				input: cutSaying(shown, ASK_SHOWN_MOST, unread),
				...(changes.length === 0 ? {} : { changes: asked.changes }),
				...(asked.more === 0 ? {} : { moreChanges: asked.more }),
			}
			const hide = hidingOf(ask.toolCallId, [readTitle, read])
			const text = cutSaying(hide(read).trim(), INPUT_MOST, unread)
			const meta = {
				toolCallId: ask.toolCallId,
				title: titled(hide(readTitle)),
				kind: call?.kind ?? "execute",
			}
			const isCut = unread > 0 || shown.length > ASK_SHOWN_MOST
			// a yes to what is not all shown is for that once; to a command cut short there is none here
			const isWhole = !isCut && shown === whole && theirs.title === ask.title && asked.isWhole
			const choices = ask.options
				.map(wayOf)
				.filter(
					({ kind }) =>
						kind.startsWith("reject") ||
						isWhole ||
						(kind === "allow_once" && (!isCut || meta.kind === "write")),
				)
			// everybody may read this one, as they may the event's own words
			const folder = said((ask.folder ?? "").slice(0, INPUT_READ_MOST))
			asks.set(ask.id, meta)
			const card = event({
				type: FEED_TYPES.toolUse,
				text,
				tool: meta.title,
				// the gate lands on the card of the call it belongs to
				toolId: meta.toolCallId ?? `ask_${String(ask.id)}`,
				kind: meta.kind,
				isError: false,
				tokens: 0,
				gate: "asked",
				// the ask by its id, and the agent's own ways to answer it: the page words and
				// orders them the same for every agent, and sends the one its person picks back
				ask: {
					id: String(ask.id),
					choices,
					...(folder === "" ? {} : { folder: cutSaying(folder, FOLDER_SHOWN_MOST) }),
					...(theirs.title === meta.title && theirs.input === text && changes.length === 0
						? {}
						: { whole: theirs }),
				},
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
			return [...(spoken === null ? [] : [spoken]), ...before, card, rests]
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
			return asks.size === 0 ? [gate, running()] : [gate]
		},
		ended,
		usedUp: (words, resets) => {
			const last = flush()
			return [
				...(last === null ? [] : [last]),
				event({
					type: FEED_TYPES.error,
					text: said(words),
					tool: null,
					toolId: null,
					kind: PLAN_LIMIT,
					isError: true,
					tokens: 0,
					...(resets === undefined ? {} : { resets }),
				}),
				...ended("end_turn", null),
			]
		},
		notBegun: (why, kind) => [
			event({
				type: FEED_TYPES.error,
				text: said(why),
				tool: null,
				toolId: null,
				kind: kind ?? null,
				isError: true,
				tokens: 0,
			}),
			...ended("interrupted", null),
		],
		leftOut: (servers) => [
			event({
				type: FEED_TYPES.leftOut,
				text: said(servers.join("\n")),
				tool: null,
				toolId: null,
				kind: null,
				isError: false,
				tokens: 0,
			}),
		],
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

/**
 * A conversation had before kira knew of it, as events from the first place on: its turns, and after
 * them a word that all of it is from before. Told again it is the same events, so one cut off on its
 * way is only told again.
 */
export const fromBefore = (
	id: string,
	replayed: ReadonlyArray<Replayed>,
	now: () => string,
): ReadonlyArray<FeedEvent> => {
	const feed = make({ seq: 1, id }, now)
	const events: Array<FeedEvent> = []
	let asked: string | null = null
	let isTurning = false
	const begin = () => {
		if (asked !== null) {
			events.push(
				...(isTurning ? feed.ended("end_turn", null) : []),
				feed.userSaid(asked),
				feed.running(),
			)
			asked = null
			isTurning = true
		}
	}
	for (const each of replayed) {
		// an agent may say one message of the person's in parts
		if (each._tag === "asked") {
			asked = asked === null ? each.text : `${asked}\n\n${each.text}`
			continue
		}
		begin()
		// the end of a longer one may begin in the middle of a turn, whose words are gone
		if (isTurning) {
			events.push(...feed.update(each))
		}
	}
	begin()
	const at = feed.nextSeq
	events.push(...(isTurning ? feed.ended("end_turn", null) : []))
	const seq = at()
	return [
		...events,
		CodeEvent.make({
			seq,
			id: `${id}-${seq}`,
			at: now(),
			type: FEED_TYPES.fromBefore,
			text: "",
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
		}),
	]
}

/** The feed's events decode as the board's own feed does: the same schema proves it. */
export const decodesAsCodeEvent = Schema.is(CodeEvent)
