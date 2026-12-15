import * as stylex from "@stylexjs/stylex"
import { UNSURE_AFTER } from "@kira/board/CodeWaiting"
import { withPaths } from "@kira/board/SentWith"
import { Effect, Layer, Schema } from "effect"
import { Command, Query, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { HttpClient, HttpClientRequest } from "effect/http"
import { CodeApi } from "@kira/wire/CodeApi"
import type { WaitingOne } from "@kira/wire/CodeApi"
import { HttpApiClientError } from "effect/http-api"
import { AppCommand } from "./AppCommand.ts"
import { BotClient } from "./BotClient.ts"
import { CodeClient } from "./CodeClient.ts"
import { call } from "./CodeRun.ts"
import { CodeSessions, TeamCodeSessions } from "./Kira.ts"
import { CodeGet } from "./kira/Code.ts"
import { nowOf, nowSource } from "./Now.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What a person wrote while an agent worked and has not been read yet: kept by Kira, listed above the
// box in the order it goes, each with a way to take it back. The same for a session on the host, on
// a machine and a bot's chat. One whose end is not known says it may have been sent, and its person
// sends it again or deletes it. When the session is over, what waited stays here, unsent, to copy.

/** Whose agent they wait for: a coding session's, or a bot's chat's. */
export const WaitingKind = Schema.Literals(["code", "bot"])
export type WaitingKind = typeof WaitingKind.Type

/** Where its routes begin, by what the messages are written to. */
export const waitingPath = (kind: WaitingKind | undefined): string =>
	kind === "bot" ? "/api/bots/chats" : "/api/code/sessions"

export { WaitingOne } from "@kira/wire/CodeApi"

/** How often it is read again, while a message waits: the agent may have taken it. */
const WAITING_HELD = "2 seconds"
/** And when none waits: one may have been written from another screen. */
const WAITING_AWAITED = "10 seconds"

// A session's and a bot chat's lists are declared alike: one is read through `CodeApi`, the other through `BotApi`.
const waitingSchemas = UiHttpApi.schemas({ api: CodeApi, group: "session", endpoint: "waiting" })

/** What waits for a session's agent. `tick` changes with each message sent, to read it again at once. */
export class CodeWaitingList extends Query.Service<CodeWaitingList>()("kira/CodeWaitingList", {
	args: { id: Schema.String, tick: Schema.String, kind: Schema.optional(WaitingKind) },
	success: waitingSchemas.success,
	error: waitingSchemas.error,
	staleTime: 0,
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) && result.value.length > 0 ? WAITING_HELD : WAITING_AWAITED,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const code = yield* CodeClient
			const bot = yield* BotClient
			return ({ id, kind }) => {
				const asked = { params: { id } }
				return HttpApiClientError.wrap(
					kind === "bot" ? bot.chat.waiting(asked) : code.session.waiting(asked),
				)
			}
		}),
	)
}

/** Its owner takes one back. Once the agent has it, it says so. */
export class TakeBackWaiting extends AppCommand.Service<TakeBackWaiting>()("kira/TakeBackWaiting", {
	args: { id: Schema.String, waiting: Schema.String, kind: Schema.optional(WaitingKind) },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [CodeWaitingList],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, waiting, kind }) =>
					call(
						http,
						HttpClientRequest.delete(`${waitingPath(kind)}/${id}/waiting/${waiting}`),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Its owner sends one now: one that may have been sent already goes again, under its own name. */
export class SendWaitingNow extends AppCommand.Service<SendWaitingNow>()("kira/SendWaitingNow", {
	args: { id: Schema.String, waiting: Schema.String, kind: Schema.optional(WaitingKind) },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [CodeWaitingList, CodeSessions, TeamCodeSessions, CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, waiting, kind }) =>
					call(
						http,
						HttpClientRequest.post(`${waitingPath(kind)}/${id}/waiting/${waiting}/send`),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** The reads and commands of what waits, as the app wires them. */
export const WaitingLayers = Layer.mergeAll(
	CodeWaitingList.layer.pipe(Layer.provide([CodeClient.layer, BotClient.layer])),
	TakeBackWaiting.layer,
	SendWaitingNow.layer,
)

/** How what waits looks: the same above a group's box (bots/GroupWaiting.ts). */
export const waitingLook = stylex.create({
	list: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		marginBlockEnd: { default: space.sm, ":empty": 0 },
	},
	// over the words of those it heads
	head: { margin: 0, paddingInline: space.sm, color: color.muted, fontSize: font.sm },
	one: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingBlock: space.xs,
		paddingInline: space.sm,
		borderRadius: corner.control,
		backgroundColor: color.panel,
	},
	body: { flex: 1, minWidth: 0 },
	words: {
		flex: 1,
		minWidth: 0,
		margin: 0,
		fontSize: font.sm,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		display: "-webkit-box",
		WebkitLineClamp: 3,
		WebkitBoxOrient: "vertical",
		overflow: "hidden",
	},
	said: { margin: 0, color: color.muted, fontSize: font.xs },
})

/** A message taken back: its words, for the box they were written in, by the message's id. */
export const Given = Schema.Struct({ id: Schema.String, text: Schema.String })
export type Given = typeof Given.Type

/** What the page hears: put these words back in the box. */
export const WaitingEvents = UiSchema.TaggedEnum({ TookBack: { given: Given } })

const WaitingMessage = UiSchema.TaggedEnum({
	ClickedTakeBack: { given: Given },
	/** deleted, one that may have been sent: its words are not given back, to be sent twice */
	ClickedDelete: { waiting: Schema.String },
	/** it was taken back before the agent had it: its words go to the box */
	TookBack: { given: Given },
	ClickedSendNow: { waiting: Schema.String },
	Settled: { error: Schema.NullOr(Schema.String) },
})

/** The first words of a message, to name its buttons by. */
export const waitingName = (text: string) => {
	const line = text.trim().replaceAll(/\s+/gu, " ")
	return line.length > 40 ? `${line.slice(0, 39)}…` : line
}

export const WaitingMessages = Html.component({
	name: "WaitingMessages",
	props: Schema.Struct({
		/** the session whose agent they wait for */
		id: Schema.String,
		/** changes with each message sent, to read the list at once */
		tick: Schema.String,
		/** the session is over: they stay, unsent, to copy */
		ended: Schema.Boolean,
		/** the machine it is on, by name; left out for one on the host */
		machine: Schema.optionalKey(Schema.String),
		/** a bot's chat, not a coding session: where its routes are */
		kind: Schema.optionalKey(WaitingKind),
	}),
	model: Schema.Struct({
		/** why the last thing asked did not happen, until the next */
		error: Schema.NullOr(Schema.String),
	}),
	message: WaitingMessage,
	events: WaitingEvents,
	reads: { now: nowSource },
	queries: {
		list: {
			query: CodeWaitingList,
			args: ({ props }) => ({
				id: props.id,
				tick: props.tick,
				...(props.kind === undefined ? {} : { kind: props.kind }),
			}),
		},
	},
}).make({
	init: () => ({ error: null }),
	update: ($, message) => {
		const takeBack = (waiting: string) =>
			TakeBackWaiting.make({
				id: $.props.id,
				waiting,
				...($.props.kind === undefined ? {} : { kind: $.props.kind }),
			})
		return WaitingMessage.match(message, {
			ClickedTakeBack: ({ given }) =>
				$.evolve({ error: null }).run(
					takeBack(given.id).pipe(
						Command.match({
							onSuccess: () => WaitingMessage.TookBack({ given }),
							onFailure: (error: string) => WaitingMessage.Settled({ error }),
						}),
					),
				),
			ClickedDelete: ({ waiting }) =>
				$.evolve({ error: null }).run(
					takeBack(waiting).pipe(
						Command.match({
							onSuccess: () => WaitingMessage.Settled({ error: null }),
							onFailure: (error: string) => WaitingMessage.Settled({ error }),
						}),
					),
				),
			TookBack: ({ given }) => $.emit(WaitingEvents.TookBack({ given })),
			ClickedSendNow: ({ waiting }) =>
				$.evolve({ error: null }).run(
					SendWaitingNow.make({
						id: $.props.id,
						waiting,
						...($.props.kind === undefined ? {} : { kind: $.props.kind }),
					}).pipe(
						Command.match({
							onSuccess: () => WaitingMessage.Settled({ error: null }),
							onFailure: (error: string) => WaitingMessage.Settled({ error }),
						}),
					),
				),
			Settled: ({ error }) => $.evolve({ error }),
		})
	},
	view: (h, model) => {
		const waiting = AsyncResult.isSuccess(h.queries.list) ? h.queries.list.value : []
		if (waiting.length === 0 && model.error === null) {
			return h.div.attrs({ hidden: "" })
		}
		const now = nowOf(h)
		const { machine } = h.props
		const note = h.props.ended ? undefined : waiting.find((one) => one.note !== undefined)?.note
		/** claimed and not heard of: it may have been sent, and only its person says to send it again */
		const isUnsure = ({ state, sendingAt }: WaitingOne) =>
			state === "Sending" && sendingAt !== null && now !== null && now - sendingAt >= UNSURE_AFTER
		return h.section
			.attrs({ "aria-label": "Waiting for the agent", ...sx(waitingLook.list) })
			.children(
				waiting.length > 0 &&
					h.p
						.key("head")
						.attrs(sx(waitingLook.head))
						.children(
							h.props.ended
								? "These were written for the agent and not sent:"
								: waiting.every(({ state }) => state === "Offline")
									? "Yours to send:"
									: note !== undefined
										? "Waiting:"
										: waiting.length === 1
											? "Waiting for the agent to finish:"
											: `${waiting.length} waiting for the agent to finish:`,
						),
				note !== undefined && h.p.key("note").attrs(sx(waitingLook.said)).children(note),
				...waiting.map((one, at) => {
					const unsure = isUnsure(one)
					// one its person has to act on holds up those behind it
					const behind =
						one.state === "Waiting" &&
						waiting.slice(0, at).some((each) => each.state === "Offline" || isUnsure(each))
					return h.div
						.key(`waiting:${one.id}`)
						.attrs(sx(waitingLook.one))
						.children(
							h.div
								.attrs(sx(waitingLook.body))
								.children(
									h.p.attrs(sx(waitingLook.words)).children(one.text),
									one.files !== undefined &&
										h.p
											.attrs(sx(waitingLook.said))
											.children(`With ${one.files.map((file) => file.name).join(", ")}`),
									unsure &&
										h.p
											.attrs(sx(waitingLook.said))
											.children(
												`It may have been sent already. Look in the ${machine === undefined ? "conversation" : "terminal"}.`,
											),
									one.state === "Offline" &&
										!h.props.ended &&
										h.p
											.attrs(sx(waitingLook.said))
											.children(
												one.why ??
													`Not sent: the agent on ${machine ?? "its machine"} couldn't be reached.`,
											),
									behind &&
										!h.props.ended &&
										h.p.attrs(sx(waitingLook.said)).children("Goes after the one above."),
									one.state === "Sending" &&
										!unsure &&
										h.p.attrs(sx(waitingLook.said)).children("Sending…"),
								),
							h.props.ended
								? CopyButton(h, {
										key: `copy:${one.id}`,
										props: {
											value: one.text,
											label: "Copy",
											accessibleName: `Copy: ${waitingName(one.text)}`,
										},
									})
								: [
										unsure &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.key(`again:${one.id}`)
												.attr("aria-label", `Send again: ${waitingName(one.text)}`)
												.on("click", WaitingMessage.ClickedSendNow({ waiting: one.id }))
												.children("Send again"),
										one.state === "Offline" &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.key(`send:${one.id}`)
												.attr("aria-label", `Send: ${waitingName(one.text)}`)
												.on("click", WaitingMessage.ClickedSendNow({ waiting: one.id }))
												.children("Send"),
										(one.state !== "Sending" || unsure) &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.key(`back:${one.id}`)
												.attr(
													"aria-label",
													`${unsure ? "Delete" : "Take back"}: ${waitingName(one.text)}`,
												)
												.on(
													"click",
													unsure
														? WaitingMessage.ClickedDelete({ waiting: one.id })
														: WaitingMessage.ClickedTakeBack({
																// the box holds words alone: its files go back as where the agent has them
																given: {
																	id: one.id,
																	text: withPaths(
																		one.text,
																		(one.files ?? []).map((file) => file.path),
																	),
																},
															}),
												)
												.children(unsure ? "Delete" : "Take back"),
									],
						)
				}),
				model.error !== null &&
					h.p
						.key("error")
						.attrs({ role: "status", ...sx(waitingLook.said) })
						.children(model.error),
			)
	},
})
