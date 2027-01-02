import { asksStack } from "../AsksRoom.ts"
import type { AskOnMachine, CodeEvent } from "@kira/board/CodeFeed"
import { ASK_TOOL, callStates, HANDOFF_TOOL, questionOf } from "@kira/board/CodeFeed"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import { AsyncResult } from "effect/reactivity"
import { Command, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import type { Connection } from "@kira/board/Connections"
import { runWritten } from "@kira/board/Approvals"
import { appNameOf, isServerOf } from "@kira/board/Connections"
import { AnswerBotAsk } from "../BrowserPane.ts"
import { call } from "../CodeRun.ts"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { ConnectionsOf } from "../kira/Connections.ts"
import { BotApi, HeldCalls } from "@kira/wire/BotApi"
import type { HeldCall } from "@kira/wire/BotApi"
import { BotClient } from "../BotClient.ts"
import { doingOf, doingOn, leftOutOf, readingOf } from "../CallReading.ts"
import { answering, QuestionCard } from "../QuestionCard.ts"
import { FormCard } from "../FormCard.ts"
import type { FormShown } from "@kira/board/ServerForms"
import { Approval } from "../ui/uicontext/components/Approval.ts"
import { accepted, Outcome, pending, refused } from "../ui/uicontext/components/domain/Outcome.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "../StillOpen.ts"
import { WhyNot } from "../WhyNot.ts"

// What a bot's run waits on a yes for, on the agents' host: each tool call it stopped to ask about,
// in the bot's conversation, for its person to allow once, or deny with a reason the bot is told.
// (Always allow is a rule of its own, and not here.)

const ASKS_AWAITED = "1 second"
const ASKS_HELD = "5 seconds"

/** What the host holds a chat's run on, for its person: read afresh while the card is up. */
export class BotAsksOf extends UiHttpApi.QueryService<BotAsksOf>()("kira/BotAsks", {
	api: BotApi,
	client: BotClient,
	group: "chat",
	endpoint: "asks",
	args: { id: Schema.String },
	request: ({ id }) => ({ params: { id } }),
	staleTime: 0,
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) && (result.value.asks.length > 0 || result.value.atLimit === true)
			? ASKS_HELD
			: ASKS_AWAITED,
}) {}

/**
 * What the host holds a chat's run on, read once for the inbox: it asks of each conversation that
 * waits, not while a card is up, so it is a command and not a query that stays read.
 */
export class ReadBotAsks extends AppCommand.Service<ReadBotAsks>()("bots/ReadBotAsks", {
	args: { id: Schema.String },
	success: HeldCalls,
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(BotClient),
			(bot) =>
				({ id }) =>
					bot.chat.asks({ params: { id } }).pipe(Effect.mapError(() => "The host did not say.")),
		),
	)
}

/**
 * Its person drops a wait the agent service can no longer show: the question is gone with its
 * session, and the chat rests. Refused while the service still holds a call on the run.
 */
export class DropBotAsk extends AppCommand.Service<DropBotAsk>()("bots/DropBotAsk", {
	args: { id: Schema.String, run: Schema.optional(Schema.String) },
	success: Schema.Void,
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, run }) =>
					call(
						http,
						HttpClientRequest.post(`/api/bots/chats/${id}/asks-dropped`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ run }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Its person's answer to the bot's question: the words are what the bot is told. */
export class AnswerBotQuestion extends AppCommand.Service<AnswerBotQuestion>()(
	"bots/AnswerBotQuestion",
	{
		args: { id: Schema.String, ask: Schema.String, answer: Schema.String },
		success: Schema.Void,
		error: Schema.String,
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, ask, answer }) =>
					call(
						http,
						HttpClientRequest.post(`/api/bots/chats/${id}/asks/${encodeURIComponent(ask)}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ answer }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** A held call in words, and the address it goes to: null for one that goes to no app. */
interface AskWords {
	readonly title: string
	readonly goesTo: string | null
}

/**
 * A held call as the card says it: what the bot wants to do, in kira's words, and where it would
 * go. A tool of a connection is said by the app's name (from its address, which kira holds: the bot
 * does not say it) and the tool's name; the address a call goes to is the connection's, apart from
 * what the call carries, which is the bot's.
 */
export const askWords = (
	ask: {
		readonly tool: string
		readonly server?: string | undefined
		readonly on?: AskOnMachine | undefined
		readonly form?: Pick<FormShown, "from" | "goesTo"> | undefined
	},
	connections: ReadonlyArray<Pick<Connection, "id" | "server" | "label">>,
): AskWords => {
	if (ask.form !== undefined) {
		return {
			title: `It has a form for you from ${ask.form.from === "" ? "a connected server" : ask.form.from}`,
			goesTo: ask.form.goesTo,
		}
	}
	if (ask.on !== undefined) {
		return { title: doingOn(ask.on).title, goesTo: null }
	}
	const connection =
		ask.server === undefined
			? undefined
			: connections.find((each) => isServerOf(each, ask.server ?? ""))
	if (connection !== undefined) {
		return {
			title: `It wants to use ${appNameOf(connection)}: ${ask.tool}`,
			goesTo: connection.server,
		}
	}
	return {
		title:
			ask.tool === ASK_TOOL
				? "It has a question for you"
				: `It wants to ${doingOf(ask.tool).wants}`,
		goesTo: null,
	}
}

/** What a yes would do on a person's own computer: that it is theirs, the folder where it names one, all it would do. */
const onMachineFields = (ask: HeldCall, on: AskOnMachine) => [
	{ label: "On", value: `Your own computer, ${on.machine}`, kind: "text" as const },
	...(on.folder === null
		? []
		: [{ label: "In the folder", value: runWritten(on.folder), kind: "code" as const }]),
	// what its agent calls it, where that is more than the act itself, whole or with a secret taken out
	...(ask.input.includes(ask.tool) || ask.tool.includes("[hidden]")
		? []
		: [{ label: "It says", value: runWritten(ask.tool), kind: "long" as const }]),
	{ label: doingOn(on).label, value: readingOf(ask.input), kind: "code" as const },
]

const styles = stylex.create({
	// set off from the message box under it
	list: { display: "flex", flexDirection: "column", gap: 8, marginBlockEnd: 8 },
	ask: { display: "flex", flexDirection: "column", gap: 6 },
	late: { margin: 0, color: color.muted, fontSize: font.sm },
	words: { display: "flex", flexDirection: "column", gap: 8 },
	// as tall as its words, up to a good part of a phone's screen
	field: { fieldSizing: "content", minBlockSize: 32, maxBlockSize: "40vh" },
})

const CHOICES = [
	{ id: "allow", label: "Allow once", answered: "Allowed", primary: true },
	{ id: "deny", label: "Deny", answered: "Denied", dismiss: true },
] as const
const EDIT = { id: "edit", label: "Edit" } as const

/** A held call's words as its person has them now, by field. */
const Draft = Schema.Record(Schema.String, Schema.String)
type Draft = typeof Draft.Type

/** The fields whose words are no longer the bot's; none when all are. */
const changesIn = (ask: HeldCall, draft: Draft): Draft | undefined => {
	const changed = (ask.editable?.fields ?? []).flatMap(({ name, value }) => {
		const now = draft[name]
		return now === undefined || now === value ? [] : [[name, now] as const]
	})
	return changed.length === 0 ? undefined : Object.fromEntries(changed)
}

/** The answers while its words are open to change: the changed call, or the card as it was. */
const choicesOf = (ask: HeldCall, draft: Draft | undefined) =>
	draft === undefined
		? ask.editable === undefined
			? CHOICES
			: [EDIT, ...CHOICES]
		: [
				{
					id: "allow",
					label: changesIn(ask, draft) === undefined ? "Allow once" : "Allow with changes",
					answered: "Allowed",
					primary: true,
				},
				{ id: "cancel", label: "Cancel", dismiss: true },
			]

/** A field as it is read: "issue_title" and "issueTitle" are "Issue title". */
const labelOf = (name: string): string => {
	const words = name
		.replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2")
		.replaceAll(/[_-]+/gu, " ")
		.trim()
		.toLowerCase()
	return words === "" ? name : `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`
}

const RetryAsks = AppCommand.make("RetryBotAsks", { args: { id: Schema.String } }, (args) =>
	BotAsksOf.invalidate(args),
)
const BotAsksMessage = UiSchema.TaggedEnum({
	Typed: { ask: Schema.String, why: Schema.String },
	/** `changes`: with a yes, the words that go in place of the bot's */
	Picked: { ask: Schema.String, allow: Schema.Boolean, changes: Schema.optional(Draft) },
	/** its words open to change, or the bot's are put back */
	ClickedEdit: { ask: Schema.String },
	ClickedCancel: { ask: Schema.String },
	Changed: { ask: Schema.String, field: Schema.String, value: Schema.String },
	/** the answer to the bot's question is sent */
	Submitted: { ask: Schema.String, answer: Schema.String },
	Answered: { ask: Schema.String, failed: Schema.Boolean, text: Schema.String },
	/** a server's form was answered on its own card */
	FormAnswered: { ask: Schema.String },
	ClickedRetry: {},
	Retried: {},
	ClickedDrop: { run: Schema.optional(Schema.String) },
	Dropped: { error: Schema.NullOr(Schema.String) },
})

// The board, transcript and host's pending list refresh independently, including in another tab.
export const botWait = (events: ReadonlyArray<CodeEvent>, waiting: boolean) => {
	const stateOf = callStates(events)
	const settled: Array<string> = []
	let answered = false
	let pendingCall = false
	for (const event of events) {
		if (event.type === "user.message") {
			answered = false
			pendingCall = false
		} else if (event.gate === "asked") {
			if (stateOf(event)._tag === "Waiting") {
				pendingCall = true
			} else {
				settled.push(event.id)
				answered = true
			}
		}
	}
	return { settled, waiting: waiting && (!answered || pendingCall) }
}

export const BotAsks = Html.component({
	name: "BotAsks",
	props: Schema.Struct({
		id: Schema.String,
		bot: Schema.String,
		/** the bot by its name, as its question is put */
		name: Schema.String,
		/** kira's board says the chat waits on its person: a card that is not drawn is then said */
		waiting: Schema.Boolean,
		settled: Schema.Array(Schema.String),
	}),
	model: Schema.Struct({
		/** what its person typed as a reason, by call: told to the bot with a Deny */
		why: Schema.Record(Schema.String, Schema.String),
		/** the calls whose words are open to change, and the words typed there so far */
		drafts: Schema.Record(Schema.String, Draft),
		outcome: Schema.NullOr(Outcome),
		answered: Schema.Array(Schema.String),
		/** dropping a wait that cannot be shown: sent, and what came back if it was refused */
		dropping: Schema.Boolean,
		dropFailed: Schema.NullOr(Schema.String),
	}),
	message: BotAsksMessage,
	queries: {
		asks: { query: BotAsksOf, args: ({ props }) => ({ id: props.id }) },
		// where each connected tool's call would go: the connection's own address
		connections: { query: ConnectionsOf, args: () => ({}) },
	},
}).make({
	init: () => ({
		why: {},
		drafts: {},
		answered: [],
		outcome: null,
		dropping: false,
		dropFailed: null,
	}),
	update: ($, message) =>
		BotAsksMessage.match(message, {
			Typed: ({ ask, why }) => $.evolve({ why: { ...$.model.why, [ask]: why } }),
			ClickedEdit: ({ ask }) => $.evolve({ drafts: { ...$.model.drafts, [ask]: {} } }),
			ClickedCancel: ({ ask }) =>
				$.evolve({
					drafts: Object.fromEntries(Object.entries($.model.drafts).filter(([id]) => id !== ask)),
					// why the changed words were refused says nothing of the bot's own
					outcome: $.model.outcome?.request === ask ? null : $.model.outcome,
				}),
			Changed: ({ ask, field, value }) =>
				$.evolve({
					drafts: { ...$.model.drafts, [ask]: { ...$.model.drafts[ask], [field]: value } },
				}),
			Picked: ({ ask, allow, changes }) => {
				if ($.props.settled.includes(ask) || $.model.answered.includes(ask)) {
					return $.model
				}
				const why = ($.model.why[ask] ?? "").trim()
				return $.evolve({ outcome: pending(ask) }).run(
					AnswerBotAsk.make({
						id: $.props.id,
						ask,
						allow,
						why: allow || why === "" ? null : why,
						...(changes === undefined ? {} : { changes }),
					}).pipe(
						Command.match({
							onSuccess: () =>
								BotAsksMessage.Answered({
									ask,
									failed: false,
									text: allow ? "Allowed: it goes on." : "Denied: it was told.",
								}),
							onFailure: (said) => BotAsksMessage.Answered({ ask, failed: true, text: said }),
						}),
					),
				)
			},
			Submitted: ({ ask, answer }) =>
				$.model.answered.includes(ask)
					? $.model
					: $.evolve({ outcome: pending(ask) }).run(
							AnswerBotQuestion.make({ id: $.props.id, ask, answer }).pipe(
								Command.match({
									onSuccess: () =>
										BotAsksMessage.Answered({ ask, failed: false, text: "Answered: it was told." }),
									onFailure: (said) => BotAsksMessage.Answered({ ask, failed: true, text: said }),
								}),
							),
						),
			Answered: ({ ask, failed, text }) =>
				$.evolve({
					outcome: failed ? refused(ask, text) : accepted(ask),
					answered: failed ? $.model.answered : [...$.model.answered, ask],
				}),
			FormAnswered: ({ ask }) =>
				$.evolve({ outcome: accepted(ask), answered: [...$.model.answered, ask] }),
			ClickedRetry: () =>
				$.set($.model).run(
					RetryAsks.make({ id: $.props.id }).pipe(Command.as(BotAsksMessage.Retried())),
				),
			Retried: () => $.model,
			ClickedDrop: ({ run }) =>
				$.model.dropping
					? $.model
					: $.evolve({ dropping: true, dropFailed: null }).run(
							DropBotAsk.make({ id: $.props.id, run }).pipe(
								Command.match({
									onSuccess: () => BotAsksMessage.Dropped({ error: null }),
									onFailure: (said: string) => BotAsksMessage.Dropped({ error: said }),
								}),
							),
						),
			Dropped: ({ error }) => $.evolve({ dropping: false, dropFailed: error }),
		}),
	view: (h, model) => {
		const read = Option.getOrUndefined(stillOpen(h.queries.asks))
		const connections = Option.getOrElse(stillOpen(h.queries.connections), () => [])
		// the take-over of its browser has a card of its own, beside the browser
		const asks = (read?.asks ?? []).filter(
			(ask) =>
				ask.tool !== HANDOFF_TOOL &&
				!h.props.settled.includes(ask.id) &&
				!model.answered.includes(ask.id),
		)
		const late =
			model.outcome?._tag === "Refused" && !asks.some((ask) => ask.id === model.outcome?.request)
				? model.outcome.reason
				: null
		const waiting =
			h.props.waiting && (model.outcome === null || h.props.settled.includes(model.outcome.request))
		if (
			waiting &&
			AsyncResult.isFailure(h.queries.asks) &&
			(read === undefined || read.asks.length === 0)
		) {
			return h.section
				.attrs(sx(styles.list))
				.children(
					h.p
						.attrs({ role: "status", ...sx(styles.late) })
						.children(
							"Couldn’t check the question with the agent service. The chat is still waiting.",
						),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", BotAsksMessage.ClickedRetry())
						.children("Retry"),
				)
		}
		if (waiting && read?.asks.length === 0 && read.answering !== true) {
			const atLimit = read.atLimit === true
			return h.section
				.attrs({
					"aria-label": atLimit ? "It stopped" : "A question that can't be shown",
					...sx(styles.list),
				})
				.children(
					h.p
						.attrs({ role: "status", ...sx(styles.late) })
						.children(
							atLimit
								? "It stopped because it tried too many times. Write to it and it goes on, or let it rest."
								: "It is waiting on a question that can't be shown: the agent service no longer has it. Drop it and the conversation rests.",
						),
					model.dropFailed !== null && InlineNotice(h, { tone: "danger", text: model.dropFailed }),
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ disabled: model.dropping ? "" : undefined })
						.on("click", BotAsksMessage.ClickedDrop({ run: read.run }))
						.children(atLimit ? "Let it rest" : model.dropping ? "Dropping…" : "Drop the question"),
				)
		}
		if (read === undefined || asks.length === 0) {
			return late === null
				? h.div.attrs({ hidden: "" })
				: h.p.attrs({ role: "status", ...sx(styles.late) }).children(late)
		}
		return h.section
			.attrs({
				"aria-label": asks.every((ask) => ask.tool === ASK_TOOL || ask.form !== undefined)
					? "Waiting for your answer"
					: "Waiting for your approval",
				...sx(styles.list),
			})
			.children(
				late !== null && h.p.attrs({ role: "status", ...sx(styles.late) }).children(late),
				asksStack(
					h,
					...asks.map((ask) => {
						if (ask.form !== undefined) {
							return FormCard(h, {
								key: `form:${ask.id}`,
								props: { of: "chat", id: h.props.id, ask: ask.id, form: ask.form },
								onEmit: only({ Answered: () => BotAsksMessage.FormAnswered({ ask: ask.id }) }),
							})
						}
						const question = ask.tool === ASK_TOOL ? questionOf(ask.input) : undefined
						if (question !== undefined) {
							return QuestionCard(h, {
								key: `question:${ask.id}`,
								props: {
									question,
									agent: h.props.name,
									named: h.props.name,
									...answering(model.outcome, ask.id),
								},
								onEmit: only({
									Answered: ({ answer }) => BotAsksMessage.Submitted({ ask: ask.id, answer }),
								}),
							})
						}
						const draft = ask.editable === undefined ? undefined : model.drafts[ask.id]
						const answeringThis =
							model.outcome?._tag === "Pending" && model.outcome.request === ask.id
						// while its words are in fields, the card says only what is not
						const shown = draft === undefined ? ask.input : (ask.editable?.rest ?? "")
						return h.div
							.key(`ask:${ask.id}`)
							.attrs(sx(styles.ask))
							.children(
								Approval(h, {
									key: `approval:${ask.id}`,
									props: {
										id: ask.id,
										title: askWords(ask, connections).title,
										fields:
											ask.on !== undefined
												? onMachineFields(ask, ask.on)
												: [
														// what kira knows: where it goes; then what the bot would send, which is the bot's
														...(askWords(ask, connections).goesTo === null
															? []
															: [
																	{
																		label: "Goes to",
																		value: askWords(ask, connections).goesTo ?? "",
																		kind: "text" as const,
																	},
																]),
														...(draft !== undefined && shown === ""
															? []
															: [
																	{
																		label:
																			ask.server === undefined
																				? doingOf(ask.tool).label
																				: draft === undefined
																					? "The bot would send"
																					: "Sent with it, as it is",
																		value: readingOf(shown),
																		kind: "code" as const,
																	},
																]),
													],
										warnings: leftOutOf(shown),
										digest: ask.id,
										// Cancel is where Deny was: a second press on it must not be a no
										among: `${asks.map(({ id }) => id).join(" ")}${draft === undefined ? "" : " edited"}`,
										actor: { id: h.props.bot, name: h.props.name, kind: "agent" },
										choices: choicesOf(ask, draft),
										can: ["answer"],
										whoMayAnswer: "Only you: it is your conversation",
										state: { _tag: "Pending" },
										listed: true,
										outcome: model.outcome,
									},
									slots: {
										beforeAnswer:
											draft === undefined
												? WhyNot(h, {
														label: "Why not, told to the bot with a Deny",
														why: model.why[ask.id] ?? "",
														answering: answeringThis,
														typed: (why) => BotAsksMessage.Typed({ ask: ask.id, why }),
														denied: BotAsksMessage.Picked({ ask: ask.id, allow: false }),
													})
												: h.div.attrs(sx(styles.words)).children(
														(ask.editable?.fields ?? []).map(({ name, value }) =>
															FormField(
																h,
																{
																	id: `edit-${ask.id}-${name}`,
																	label: labelOf(name),
																	reserveError: false,
																},
																(attrs) =>
																	Textarea(h, { size: "sm", style: styles.field })
																		.attrs({ ...attrs, rows: "1", dir: "auto" })
																		.value(draft[name] ?? value)
																		.disabled(answeringThis)
																		.on("input", ({ value: typed }) =>
																			BotAsksMessage.Changed({
																				ask: ask.id,
																				field: name,
																				value: typed,
																			}),
																		),
															).key(name),
														),
													),
									},
									onEmit: only({
										RequestedPick: ({ choice }) =>
											choice === "edit"
												? BotAsksMessage.ClickedEdit({ ask: ask.id })
												: choice === "cancel"
													? BotAsksMessage.ClickedCancel({ ask: ask.id })
													: BotAsksMessage.Picked({
															ask: ask.id,
															allow: choice === "allow",
															changes: draft === undefined ? undefined : changesIn(ask, draft),
														}),
									}),
								}),
							)
					}),
				),
			)
	},
})
