import type { Board as TheBoard } from "@kira/board/Board"
import { BOT_CARRY_ON_MOST } from "@kira/board/CarryOn"
import { ASK_WAIT, cappedWords } from "@kira/board/BotTasks"
import { MACHINE_AWAY, MACHINE_AWAY_MOST, MACHINE_NOT_KNOWN } from "@kira/board/BotMachines"
import {
	BOT_PAUSED,
	NAME_KNOWN,
	runNote,
	SEND_GIVE_UP,
	SEND_NOT_KNOWN,
	STILL_BUSY,
} from "@kira/board/ConversationRuns"
import type { Heard } from "@kira/board/BotTasks"
import { HOST_AWAY_MOST } from "@kira/board/HostAway"
import { limitStopOf } from "@kira/board/SpendLimits"
import { noteOf } from "@kira/board/SentWith"
import type { KnownNote } from "@kira/board/SentWith"
import { nothingSent } from "@kira/board/ServerForms"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import * as Option from "effect/Option"
import { bytesAt } from "./FromWeb.ts"
import { backClock, onBackup } from "./BackupModel.ts"
import { carryOn } from "./CarryOnLook.ts"
import { notTaken, sendNext } from "./CodeWaitingSend.ts"
import { chatNotes } from "./ChatNotes.ts"
import type { Checkfu, CheckfuError, HostTurn } from "./Checkfu.ts"
import { helperClock } from "./HelperClock.ts"
import { faultOf } from "./HostWhy.ts"
import { NO_REVIEWING } from "./BotReviewing.ts"
import type { BotReviewing } from "./BotReviewing.ts"
import { usedBy, usedUnseen } from "./BotUse.ts"
import { isGone } from "./CodeRuns.ts"
import { recovering } from "./Recover.ts"
import type { Clock } from "./Scheduler.ts"
import { againAfter } from "./Backoff.ts"
import { isAway } from "./HostAway.ts"
import { askedAgainAt, NEVER_MOVED } from "./HostMoved.ts"
import type { HostMoved } from "./HostMoved.ts"
import { shownAsk } from "./FormAsks.ts"
import { Board, Host, HostMoved as Moved } from "./Services.ts"
import { watchedApps } from "./WatchedApps.ts"

/** How many watched pages one ring reads, and the most bytes of one. */
const PAGES_A_RING = 5
const PAGE_BYTES = 2 * 1024 * 1024
/** How often a chat a task started is asked after, until its bot has answered. */
export const ASK_EVERY = 30_000
/** How long to wait for evidence of a result when the host has no current answer. */
export const GIVE_UP_AFTER = 30 * 60_000
/** How long until what could not begin while the agent service was away is tried again, at first and at most. */
const BEGIN_AGAIN_AFTER = 60_000
const BEGIN_AGAIN_MOST = 2 * 60_000
/** How often a chat that waits on its person is asked after: whether the host still holds what it waits for. */
export const HELD_EVERY = 60 * 60_000
/** How many of them one ring asks after. */
const HELD_A_RING = 20
/** How often a coding session a bot started is asked after, until it stops. */
export const CODE_EVERY = 60_000
/** How long a coding session is waited on: past this its bot stops waiting, untold. */
export const CODE_WAIT_MOST = 24 * 60 * 60_000
/** As much of a coding session's last words as its bot is told. */
const CODE_SAID_MOST = 2000

/** What the bot is told, in its chat, when a coding session it started stops. */
/**
 * How a coding session a bot started came to stop, each its own case: it never started; its
 * turn ended, with its last words if it said any; or it stopped to ask for a yes, which nobody
 * on kira's host is there to give, and was stopped. `what` is the tool it wanted the yes for.
 */
type CodeStopped =
	| { readonly _tag: "Failed"; readonly failure: string }
	| { readonly _tag: "Said"; readonly said: string | null }
	| { readonly _tag: "Asked"; readonly what: string | null }

/** What a bot is told when the bot it handed work to has stopped: what came of it, to tell its person. */
const handedBackText = (to: string, person: string, how: CodeStopped): string =>
	[
		`kira here, not ${person}: ${to}, the bot of theirs you handed work to, ${
			how._tag === "Failed"
				? `couldn't start: ${how.failure}`
				: how._tag === "Asked"
					? "stopped before it finished: it asked for a yes nobody there can give, so kira stopped its turn."
					: "has stopped."
		}`,
		how._tag !== "Said" || how.said === null
			? ""
			: `Its last words:\n\n${how.said.length > CODE_SAID_MOST ? `${how.said.slice(0, CODE_SAID_MOST - 1)}…` : how.said}`,
		`Tell ${person} in a few lines what came of it, and what's next if anything.`,
	]
		.filter((line) => line !== "")
		.join("\n\n")

const codeStoppedText = (
	follow: {
		readonly code: string
		readonly title: string
		readonly person: string
		readonly handedTo?: string | null
	},
	how: CodeStopped,
) =>
	follow.handedTo !== null && follow.handedTo !== undefined
		? handedBackText(follow.handedTo, follow.person, how)
		: [
				`kira here, not ${follow.person}: the coding session "${follow.title}" (${follow.code}) that you started on kira's host ${
					how._tag === "Failed"
						? `couldn't start: ${how.failure}`
						: how._tag === "Asked"
							? `stopped before it finished: it asked for a yes nobody there can give${how.what === null ? "" : ` (to use ${how.what.slice(0, 40)})`}, so kira stopped its turn.`
							: "has stopped."
				}`,
				how._tag !== "Said" || how.said === null
					? ""
					: `Its last words:\n\n${how.said.length > CODE_SAID_MOST ? `${how.said.slice(0, CODE_SAID_MOST - 1)}…` : how.said}`,
				how._tag === "Asked"
					? `Tell ${follow.person} in a few lines what it got done and what it stopped on. get with code "${follow.code}" reads it; CodeSay tells it another way to go on.`
					: `Tell ${follow.person} in a few lines what came of it, and what's next if anything. get with code "${follow.code}" reads it; CodeSay asks more of it.`,
			]
				.filter((line) => line !== "")
				.join("\n\n")

/** The line a conversation shows for it: who stopped, and the first line of what they said. */
const codeStoppedNote = (
	follow: { readonly title: string; readonly handedTo?: string | null },
	how: CodeStopped,
): KnownNote => {
	const handed = follow.handedTo ?? null
	const who = handed ?? `Session "${follow.title}"`
	const said = how._tag === "Said" ? (how.said ?? "").trim().split("\n")[0] : ""
	return noteOf(
		handed === null ? "code-stopped" : "handed-back",
		how._tag === "Failed"
			? `${who} couldn't start`
			: how._tag === "Asked"
				? `${who} stopped: it asked for a yes`
				: `${who} finished${said === "" ? "" : `: ${said}`}`,
	)
}

/**
 * The clocks of bots that live in kira: one that starts each task's chat when its time comes,
 * one that asks the host after those chats until each bot has answered, then leaves
 * the answer unread for its person, one for the coding sessions bots started, and one that wakes a bot
 * that messages name. `started` runs after chats were started: the server starts their runs
 * as it does any chat's. With no host, there is nothing to start or ask after.
 */
/** What a bot's finished turn said, as the board hears it: its words, or that it said none. */
const heardOf = (said: string | null): Heard =>
	said === null || said.trim() === "" ? { _tag: "Silent" } : { _tag: "Said", text: said }

/** How a turn that is over ended: stopped short, and by what, or with what it said. */
const endOf = (turn: HostTurn, answer: string | null, chat: MayHalt): Heard => {
	const stop = limitStopOf(turn.stopped)
	if (stop !== null) {
		return { _tag: "Limited", stop }
	}
	// one on its person's machine is cut off by the pause itself
	if (turn.interrupted === true || (chat.paused && turn.cut !== undefined)) {
		return { _tag: "Halted", by: chat.over ? "over" : chat.paused ? "paused" : "stop" }
	}
	return turn.cut === undefined ? heardOf(answer) : { _tag: "Cut", why: turn.cut }
}

/** A chat that may be one whose turn is to be stopped: its bot is paused, it is over, or it was put away. */
interface MayHalt {
	readonly chat: string
	readonly paused: boolean
	readonly over: boolean
	readonly putAway: boolean
}
const halts = (chat: MayHalt): boolean => chat.paused || chat.over || chat.putAway
const halted = (chats: ReadonlyArray<MayHalt>) =>
	chats.flatMap((chat) => (halts(chat) ? [chat.chat] : []))

/**
 * The chats a clock has tried to stop: one that is new is stopped at once, and one that could not
 * be is tried again as often as the clock asks. Kept in memory: a workspace that slept tries again.
 */
const makeHalting = () => {
	let tried = new Set<string>()
	return {
		/** Whether one of these is to be stopped and was not tried yet. */
		fresh: (chats: ReadonlyArray<MayHalt>): boolean => {
			const now = halted(chats)
			// one that went on since is new again if it is to be stopped again
			tried = new Set(now.filter((chat) => tried.has(chat)))
			return now.some((chat) => !tried.has(chat))
		},
		tried: (chats: ReadonlyArray<MayHalt>): void => {
			tried = new Set(halted(chats))
		},
	}
}

export const makeBotClocks = (
	started: Effect.Effect<void>,
	/** looks at a held call before its person is told of it, for the bots whose person chose that */
	reviewing: BotReviewing = NO_REVIEWING,
) =>
	Effect.map(
		Effect.all([Board, Effect.serviceOption(Host), Effect.serviceOption(Moved)]),
		([board, host, moved]) =>
			botClocksOf(
				board,
				Option.getOrUndefined(host),
				started,
				Option.getOrElse(moved, () => NEVER_MOVED),
				reviewing,
			),
	)

const botClocksOf = (
	board: TheBoard,
	checkfu:
		| Pick<
				Checkfu,
				| "latest"
				| "message"
				| "wanted"
				| "interrupt"
				| "used"
				| "turnCosts"
				| "capRead"
				| "carryOn"
				| "runsOn"
				| "runOn"
				| "goOnWith"
				| "modelsBeside"
				| "prices"
				| "asks"
				| "confirm"
				| "answerQuestion"
				| "credentials"
				| "testTools"
				| "twin"
				| "runAutomation"
				| "automationRun"
				| "stepOutput"
		  >
		| undefined,
	started: Effect.Effect<void>,
	/** when the agent service last said a session moved: what is asked after on a timer is asked at once then */
	moved: HostMoved,
	reviewing: BotReviewing,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		// with no agent service nothing will check a connection: it is broken at once, and says why
		return [
			{
				name: "connection checks",
				nextDue: (now) => Effect.sync(() => (board.connections.expiresAt() === null ? null : now)),
				tend: (now) => Effect.sync(() => board.connections.expire(now, "unchecked")),
			},
		]
	}
	/**
	 * Runs of tasks and watches that land in their person's conversation: each is sent to the bot
	 * when the conversation is at rest, under its own name so the host takes it once however often
	 * it is sent. One that waited longer than its interval is skipped, and says it was still busy;
	 * one the host would not take for ten minutes fails. While the host is away a task's time waits
	 * for it until the next one comes, and a watch's for some hours: neither is the task's failure.
	 * One the host was asked to take and never answered for may be in the conversation: it is asked for
	 * again under its name, and is never said to have been skipped, or not taken. Finished runs are
	 * removed after thirty days.
	 */
	const deliver = (now: number) => {
		const due = board.conversationRuns.due()
		return Effect.forEach(
			due,
			({ run, where }) => {
				const { sentAt } = run
				// of a task's times that waited together only the last goes
				const passed =
					run.source === "task" &&
					due.some((other) => other.run.sourceId === run.sourceId && other.run.slot > run.slot)
				const notKnown =
					run.chat !== null && board.hosted.onMachine(run.chat) ? MACHINE_NOT_KNOWN : SEND_NOT_KNOWN
				if (where._tag !== "Rests" || (sentAt !== null && run.chat !== where.chat)) {
					if (now - run.slot <= run.patience) {
						return Effect.void
					}
					if (sentAt === null) {
						return Effect.sync(() =>
							board.conversationRuns.ended(
								run.id,
								"skipped",
								where._tag === "Busy"
									? STILL_BUSY
									: where._tag === "Paused"
										? BOT_PAUSED
										: "its conversation is gone",
								now,
							),
						)
					}
					// what the conversation is at may be this very run
					return where._tag !== "Nowhere" && now - sentAt < NAME_KNOWN
						? Effect.void
						: Effect.sync(() => board.conversationRuns.ended(run.id, "failed", notKnown, now))
				}
				if (passed && sentAt === null) {
					return Effect.sync(() => board.conversationRuns.ended(run.id, "skipped", STILL_BUSY, now))
				}
				if (passed || (sentAt !== null && now - sentAt >= NAME_KNOWN)) {
					return Effect.sync(() => board.conversationRuns.ended(run.id, "failed", notKnown, now))
				}
				board.conversationRuns.going(run.id, where.chat, now)
				// a no to a later try says nothing of an earlier one that was never answered for
				const never = (error: CheckfuError) => sentAt === null && notTaken(error)
				const along = chatNotes(board, where.chat, run.text, now)
				return checkfu
					.message(where.host, run.text, [], run.id, undefined, { kira: runNote(run) }, along.notes)
					.pipe(
						Effect.flatMap(() =>
							Effect.sync(() => {
								along.told()
								board.conversationRuns.sent(run.id, where.chat, now)
							}),
						),
						Effect.catch((error) =>
							Effect.logWarning("bots: a run could not be sent to its conversation", {
								run: run.id,
								conversation: where.chat,
								...faultOf(error),
							}).pipe(
								Effect.tap(() =>
									Effect.sync(() => {
										if (never(error)) {
											board.conversationRuns.notTaken(run.id)
										}
									}),
								),
								Effect.andThen(
									// a machine is waited for longer, as it may be asleep: then that time is
									// skipped, which is no failure of the task's
									board.hosted.onMachine(where.chat)
										? now - run.slot > Math.min(run.patience, MACHINE_AWAY_MOST)
											? Effect.sync(() => {
													if (never(error)) {
														board.conversationRuns.ended(run.id, "skipped", MACHINE_AWAY, now)
													} else {
														board.conversationRuns.ended(run.id, "failed", MACHINE_NOT_KNOWN, now)
													}
												})
											: Effect.void
										: isAway(error) && run.source !== "automation"
											? now - run.slot >
												(run.source === "task"
													? Math.min(run.patience, HOST_AWAY_MOST)
													: HOST_AWAY_MOST)
												? Effect.sync(() => {
														board.conversationRuns.ended(run.id, "failed", SEND_NOT_KNOWN, now)
														if (run.source === "task") {
															board.tasks.neverSent(run.sourceId, run.slot, SEND_NOT_KNOWN, now)
														}
													})
												: Effect.void
											: now - run.slot > SEND_GIVE_UP
												? Effect.sync(() => {
														board.conversationRuns.ended(
															run.id,
															"failed",
															never(error) ? "the agent service did not take it" : SEND_NOT_KNOWN,
															now,
														)
														// a task that could not be put to its bot three times in a row is paused
														if (run.source === "task") {
															board.tasks.ranBadly(run.sourceId, now)
														}
													})
												: Effect.void,
								),
							),
						),
					)
			},
			{ discard: true, concurrency: 4 },
		).pipe(Effect.andThen(Effect.sync(() => board.conversationRuns.prune(now))), Effect.asVoid)
	}
	const tasks: Clock = {
		name: "bot tasks",
		nextDue: () => Effect.sync(() => board.tasks.nextDue()),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => board.tasks.due(now)),
				(chats) => Effect.andThen(deliver(now), chats.length === 0 ? Effect.void : started),
			),
	}
	/** A task's chat whose machine did not come for it within the hour: that time is skipped. */
	const away: Clock = {
		name: "bot tasks whose machine is away",
		nextDue: () => Effect.sync(() => board.botMachines.overdueAt()),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => {
					for (const { chat, why } of board.botMachines.overdue(now)) {
						board.tasks.away(chat, why, now)
					}
				}),
				started,
			),
	}
	// a run that waits for its conversation to rest is looked at again, until it is sent or skipped
	let deliveredAt = 0
	const delivering: Clock = {
		name: "bot runs in conversations",
		nextDue: () =>
			Effect.sync(() =>
				board.conversationRuns.waiting() ? askedAgainAt(moved, deliveredAt, ASK_EVERY) : null,
			),
		tend: (now) =>
			Effect.suspend(() => {
				deliveredAt = now
				return deliver(now)
			}),
	}
	// When each asking clock last asked: it is due again its interval after that, so at once
	// when there is something new to ask after. Kept in memory: a workspace that slept asks again.
	let heardAt = 0
	let codeAt = 0
	const heardHalting = makeHalting()
	const heard: Clock = {
		name: "bot answers",
		nextDue: (now) =>
			Effect.sync(() =>
				!board.tasks.listening()
					? null
					: heardHalting.fresh(board.tasks.unheard())
						? now
						: askedAgainAt(moved, heardAt, ASK_EVERY),
			),
		tend: (now) =>
			Effect.suspend(() => {
				heardAt = now
				return heardOnce(now)
			}),
	}
	/** A turn the host ended at its cap is carried on; one whose model gave out, by a backup model. */
	const goesOn = (
		chat: { readonly chat: string; readonly run: string },
		turn: HostTurn,
		now: number,
	) => carryOn(checkfu, chat.run, turn, BOT_CARRY_ON_MOST, onBackup(board, checkfu, chat, now))
	// A failed host operation says nothing about whether a question was answered.
	const unconfirmed = (chat: string, since: number, now: number, most = ASK_WAIT + GIVE_UP_AFTER) =>
		Effect.sync(() => {
			if (now - since >= most) {
				board.tasks.told(chat, { _tag: "Unconfirmed" }, now)
				usedUnseen(board, chat, now)
			}
		})
	const heardOnce = (now: number) => {
		const unheard = board.tasks.unheard()
		heardHalting.tried(unheard)
		return Effect.forEach(
			unheard,
			(chat) =>
				checkfu.latest(chat.run).pipe(
					// its bot is paused or gone, its person put it away or does no work here now: it goes no further
					Effect.filterOrElse(
						(turn) => !(halts(chat) && (turn.turn === "working" || turn.asks)),
						() => Effect.andThen(checkfu.interrupt(chat.run), checkfu.latest(chat.run)),
					),
					// a turn the host ended at its cap is carried on, and is not its answer: the run answers
					// when its last carried-on turn ends. A paused bot is not carried on, nor one that is over.
					Effect.flatMap((turn) =>
						halts(chat)
							? Effect.succeed({ turn, carried: "not" as const })
							: Effect.map(goesOn(chat, turn, now), (carried) => ({
									turn,
									carried,
								})),
					),
					Effect.tap(({ turn, carried }) => {
						// the service answers: what waits on an answer waits from when it came back
						const spoke = board.hostSilence.answered(chat.chat, now)
						const began = Math.max(chat.startedAt, spoke)
						return carried === "carried"
							? Effect.void
							: carried === "limit"
								? Effect.sync(() => board.tasks.told(chat.chat, { _tag: "Capped" }, now))
								: // At rest on a yes: the host waits for someone to allow a tool. Nobody is in a
									// chat kira started to give one, so the turn would wait for ever. It is stopped on
									// the host, and its person told it stopped to ask: never that it finished.
									turn.turn === "ready" && turn.asks && !halts(chat)
									? Effect.gen(function* () {
											const held = yield* checkfu.asks(chat.run)
											// a form is not waited on: nobody is here to fill it in
											for (const ask of held) {
												const { form } = shownAsk(board, ask)
												if (form !== undefined) {
													yield* checkfu.answerQuestion(
														chat.run,
														ask.id,
														nothingSent(form, "decline"),
													)
													board.tasks.formDeclined(chat.chat, ask.id, form.from, now)
												}
											}
											const waiting = held.filter((ask) => ask.form === undefined)
											if (waiting.length === 0 && held.length > 0) {
												return
											}
											// one that is being reviewed is not its person's yet: it is asked after again
											if (yield* reviewing.look(chat.chat, chat.run, waiting, now)) {
												return
											}
											const first = waiting[0]
											const waited = now - Math.max(turn.at ?? chat.startedAt, spoke)
											if (first !== undefined) {
												// its person is told once for the run, however many calls it holds, and has
												// half an hour to answer them in its chat; then they are refused for want of
												// an answer, and they are told what was not done
												board.tasks.waitingOnYes(chat.chat, first.tool, waiting.length, now)
												if (waited >= ASK_WAIT) {
													let denied = 0
													for (const ask of waiting) {
														// A person can answer another call while the previous denial is in flight.
														if (
															ask !== first &&
															!(yield* checkfu.asks(chat.run)).some((held) => held.id === ask.id)
														) {
															continue
														}
														yield* checkfu.confirm(chat.run, ask.id, false, "Nobody answered")
														denied += 1
													}
													board.tasks.told(
														chat.chat,
														{ _tag: "Unanswered", what: first.tool, count: denied },
														now,
													)
												}
											} else if (waited >= ASK_WAIT) {
												// the service lists nothing it waits on: stopped, as a run nobody can answer was
												const what = yield* Effect.option(checkfu.wanted(chat.run))
												yield* checkfu.interrupt(chat.run)
												board.tasks.told(
													chat.chat,
													{ _tag: "Asked", what: what._tag === "Some" ? what.value : null },
													now,
												)
											}
										}).pipe(
											Effect.catchTag("CheckfuError", () =>
												unconfirmed(chat.chat, Math.max(turn.at ?? chat.startedAt, spoke), now),
											),
										)
									: Effect.sync(() => {
											if (turn.turn === "working") {
												board.tasks.waitsNoMore(chat.chat)
												return
											}
											// told to stop, and the host has not yet: it is asked after again
											if (turn.asks) {
												return
											}
											// a turn that stopped before the bot was woken is not its answer; without the
											// host's time, idle before it said anything may be its run not begun yet
											const answer = turn.current === undefined ? turn.said : turn.current
											const early =
												turn.at === undefined
													? turn.turn === "ready" && answer === null && now - began < ASK_EVERY * 4
													: turn.at <= chat.startedAt
											if (!early) {
												board.tasks.told(chat.chat, endOf(turn, answer, chat), now, turn.replySeq)
											} else if (now - began > GIVE_UP_AFTER) {
												board.tasks.told(chat.chat, { _tag: "Unconfirmed" }, now)
											}
										})
					}),
					// told, it is over: what it used and cost is counted, as a chat its person opened has
					Effect.tap(({ turn }) =>
						turn.turn === "working" ? Effect.void : usedBy(checkfu, board, chat.chat, chat.run),
					),
					Effect.catchTag("CheckfuError", (error) =>
						isGone(error)
							? unconfirmed(chat.chat, chat.startedAt, now)
							: // counted from when the service fell silent, however long the bot has worked
								Effect.suspend(() =>
									unconfirmed(
										chat.chat,
										board.hostSilence.unanswered(chat.chat, now),
										now,
										isAway(error) ? HOST_AWAY_MOST : undefined,
									),
								),
					),
				),
			{ discard: true, concurrency: 4 },
		).pipe(Effect.andThen(started))
	}
	// A chat its person started is brought to rest by their open page, as it follows the run. With
	// the page closed mid-turn nothing sees the turn end, and its row would say "working" for
	// ever. So a chat left at work is asked after on the host until its turn is over. One that
	// moved a moment ago is left alone: an open page is keeping it.
	let restAt = 0
	const restHalting = makeHalting()
	const rest: Clock = {
		name: "bot chats at work",
		nextDue: (now) =>
			Effect.sync(() => {
				const chats = board.hosted.atWork(Number.MAX_SAFE_INTEGER)
				return chats.length === 0
					? null
					: restHalting.fresh(chats)
						? now
						: askedAgainAt(moved, restAt, ASK_EVERY)
			}),
		tend: (now) =>
			Effect.suspend(() => {
				// the host said something moved: a chat that moved a moment ago is asked after too, as
				// the turn may have ended in that moment
				const pulsed = moved.at() > restAt
				restAt = now
				const chats = board.hosted.atWork(pulsed ? now : now - ASK_EVERY)
				restHalting.tried(chats)
				return Effect.forEach(
					chats,
					(chat) =>
						checkfu.latest(chat.run).pipe(
							// its bot is paused or gone or no longer theirs to use, or they put it away or do no work
							// here now. One at rest is not stopped: its answer would read as cut short
							Effect.flatMap((turn) =>
								!halts(chat) || turn.turn === "ended"
									? Effect.succeed(turn)
									: turn.turn === "working" || turn.asks
										? Effect.andThen(checkfu.interrupt(chat.run), checkfu.latest(chat.run))
										: // what they sent a moment ago may not have begun: it is looked at once more
											Effect.succeed(
												now - chat.movedAt < ASK_EVERY
													? { ...turn, turn: "working" as const }
													: turn,
											),
							),
							Effect.tap(() => Effect.sync(() => board.hostSilence.answered(chat.chat, now))),
							// a turn the host ended at its cap is carried on, unless it was stopped here
							Effect.flatMap((turn) =>
								halts(chat)
									? Effect.succeed({ turn, carried: "not" as const })
									: Effect.map(goesOn(chat, turn, now), (carried) => ({
											turn,
											carried,
										})),
							),
							Effect.tap(({ turn, carried }) =>
								Effect.sync(() => {
									if (turn.turn === "working") {
										return
									}
									// carried on: at work again, its turns' use counted as it goes
									if (carried === "carried") {
										board.tasks.goesOn(chat.chat, now)
										return
									}
									// when the host says the turn stopped, so the list keeps its order; never
									// before the row last moved
									const at =
										turn.at !== undefined && Number.isFinite(turn.at)
											? Math.max(turn.at, chat.movedAt)
											: chat.movedAt
									// carried on as often as it is: it needs its person, who is told in the inbox
									if (carried === "limit") {
										board.hosted.stood(chat.chat, "waiting", at)
										board.notices.fromBot(
											{
												person: chat.person,
												bot: chat.bot,
												chat: chat.chat,
												said: cappedWords,
												key: `bot_capped:${chat.chat}:${turn.endedAt ?? at}`,
											},
											now,
										)
										return
									}
									// stopped to ask for a yes in its person's own chat: theirs to answer
									board.hosted.stood(
										chat.chat,
										turn.turn === "ready" && turn.asks ? "waiting" : "idle",
										at,
									)
								}),
							),
							// its turn is over: what the chat has used so far is counted
							Effect.tap(({ turn }) =>
								turn.turn === "working" ? Effect.void : usedBy(checkfu, board, chat.chat, chat.run),
							),
							// at rest, what its person left to wait for it goes, the oldest, once
							Effect.tap(({ turn, carried }) =>
								turn.turn === "ready" && !turn.asks && carried === "not"
									? Effect.ignore(sendNext(board, checkfu, chat.chat, chat.run, now))
									: Effect.void,
							),
							// a run the host no longer has is at work on nothing; a host that cannot be
							// reached is asked again, until it has been silent as long as the answer clock waits:
							// then the chat rests, and its page, opened, asks the host itself. One that is to
							// be stopped is asked until it is
							Effect.catch((error) =>
								Effect.sync(() => {
									if (
										isGone(error) ||
										(!halts(chat) &&
											now - board.hostSilence.unanswered(chat.chat, now) >=
												(isAway(error) ? HOST_AWAY_MOST : GIVE_UP_AFTER))
									) {
										board.hosted.stood(chat.chat, "idle", chat.movedAt)
										usedUnseen(board, chat.chat, now)
									}
								}),
							),
						),
					{ discard: true, concurrency: 4 },
				)
			}),
	}
	// A chat that waits on its person says so until they answer. The host can lose what they would
	// answer: its session is gone, or the question is over there. Then nobody can answer it, so the
	// chat rests. When each was last asked after is kept in memory: after a restart each is due at once.
	let heldAsked: ReadonlyMap<string, number> = new Map()
	const heldDue = (chat: string) => (heldAsked.get(chat) ?? -HELD_EVERY) + HELD_EVERY
	const waits: Clock = {
		name: "bot chats that wait for an answer",
		nextDue: () =>
			Effect.sync(() => {
				const due = board.hosted.waitingThere().map(({ chat }) => heldDue(chat))
				return due.length === 0 ? null : Math.min(...due)
			}),
		tend: (now) =>
			Effect.suspend(() => {
				const waiting = board.hosted.waitingThere()
				const due = waiting.filter(({ chat }) => heldDue(chat) <= now).slice(0, HELD_A_RING)
				const asked = new Set(due.map(({ chat }) => chat))
				heldAsked = new Map(
					waiting.flatMap(({ chat }) => {
						const at = asked.has(chat) ? now : heldAsked.get(chat)
						return at === undefined ? [] : [[chat, at] as const]
					}),
				)
				return Effect.forEach(
					due,
					({ chat, run, movedAt }) =>
						checkfu.latest(run).pipe(
							// ended at the service's own limit, it waits for its person to say go on, which they still can
							Effect.map((turn) =>
								turn.turn !== "working" && !turn.asks && turn.stopped !== "retries_exhausted"
									? ("over" as const)
									: ("held" as const),
							),
							// one that can't be asked is asked again; only the host's word that it is gone counts
							Effect.catch((error) =>
								Effect.succeed(isGone(error) ? ("gone" as const) : ("held" as const)),
							),
							Effect.flatMap((found) =>
								Effect.sync(() => {
									const still = board.hosted.chat(chat)
									// answered or sent on while the host was asked: it stands as that left it
									const waits = still?.standing === "waiting" && still.updatedAt === movedAt
									if (waits && found === "over") {
										board.hosted.stood(chat, "idle", movedAt)
									} else if (waits && found === "gone") {
										// with its run gone there is no new answer in it to read
										board.hosted.waitsForNothing(chat)
									}
								}),
							),
						),
					{ discard: true, concurrency: 4 },
				)
			}),
	}
	const code: Clock = {
		name: "bots' coding sessions",
		nextDue: () =>
			Effect.sync(() => (board.tasks.following() ? askedAgainAt(moved, codeAt, CODE_EVERY) : null)),
		tend: (now) =>
			Effect.suspend(() => {
				codeAt = now
				return codeOnce(now)
			}),
	}
	const codeOnce = (now: number) =>
		Effect.forEach(
			board.tasks.codeWaiting(),
			(follow) =>
				Effect.suspend(() => {
					const waited = now - follow.startedAt
					const stopWaiting = Effect.sync(() => board.tasks.codeHeard(follow.code, false, now))
					// told in its chat, then the chat waits for the bot's answer for its person's inbox
					const tell = (how: CodeStopped) => {
						const { handed } = follow
						// its last words may carry what it read anywhere, as they do when the bot reads the session
						// itself: the bot is marked before they are sent. In a teammate's conversation it is already
						if (
							how._tag === "Said" &&
							how.said !== null &&
							!board.bots.writesOutside(follow.bot, follow.owner, now) &&
							(handed === null ||
								[follow.startedAt, now].some((at) =>
									board.bots.writesOutside(handed, follow.owner, at),
								))
						) {
							board.bots.mark(
								follow.bot,
								now,
								follow.handedTo === null
									? `coding session ${follow.code}`
									: `words from outside, in what ${follow.handedTo} said of the work handed to it`,
							)
						}
						return (
							checkfu
								// under the follow's name: told again after a tell that ran out of time, the
								// host takes it once
								.message(
									follow.chatRun,
									codeStoppedText(follow, how),
									[],
									`kira-code-stopped-${follow.code}`,
									undefined,
									{ kira: codeStoppedNote(follow, how) },
								)
								.pipe(
									Effect.andThen(Effect.sync(() => board.tasks.codeHeard(follow.code, true, now))),
								)
						)
					}
					if (follow.archived) {
						return stopWaiting
					}
					/**
					 * The host could not be asked or told. It is tried again next time, and said, unless
					 * trying again cannot help: the host no longer has the run, or this has been waited on
					 * too long. Then its bot stops waiting, so one follow that can never be finished does
					 * not hold a place among those asked after for ever.
					 */
					const orGiveUp = <A>(work: Effect.Effect<A, CheckfuError>) =>
						work.pipe(
							Effect.catch((error) =>
								Effect.andThen(
									Effect.logWarning("bots: the coding session could not be followed", {
										session: follow.code,
										...faultOf(error),
									}),
									isGone(error) || waited > CODE_WAIT_MOST ? stopWaiting : Effect.void,
								),
							),
						)
					if (follow.failure !== null) {
						return orGiveUp(tell({ _tag: "Failed", failure: follow.failure }))
					}
					if (follow.run === null) {
						return waited > CODE_WAIT_MOST ? stopWaiting : Effect.void
					}
					const run = follow.run
					return orGiveUp(
						checkfu.latest(run).pipe(
							Effect.flatMap((turn) =>
								// At rest on a yes: nobody on the host can give one, so the turn would wait for
								// ever. It is stopped there, and its bot told it stopped to ask: never that
								// it finished. (The code standings clock stops such a turn too; whichever
								// sees it first does.)
								turn.turn === "ready" && turn.asks
									? Effect.gen(function* () {
											const what = yield* Effect.option(checkfu.wanted(run))
											yield* checkfu.interrupt(run)
											yield* tell({ _tag: "Asked", what: what._tag === "Some" ? what.value : null })
										})
									: turn.turn !== "working" &&
										  (turn.at === undefined || turn.at > follow.startedAt) &&
										  (turn.said !== null || turn.turn === "ended" || waited > 10 * CODE_EVERY)
										? tell({ _tag: "Said", said: turn.said })
										: waited > CODE_WAIT_MOST
											? stopWaiting
											: Effect.void,
							),
						),
					)
					// one follow that dies is said, and leaves the others to be asked after
				}).pipe(
					recovering("bots: following the coding session failed", undefined, "Warn"),
					Effect.annotateLogs({ session: follow.code }),
				),
			{ discard: true, concurrency: 4 },
		).pipe(Effect.andThen(started))
	// a bot named in kira's chat is woken to read what names it, and answers in the threads
	const named: Clock = {
		name: "bot mentions",
		nextDue: (now) => Effect.sync(() => board.tasks.namedDue(now)),
		tend: (now) =>
			Effect.suspend(() => (board.tasks.wakeNamed(now).length > 0 ? started : Effect.void)),
	}
	/** Watches: a chat starts when a person's message in a channel says a watch's phrase. */
	const said: Clock = {
		name: "bot watches",
		nextDue: (now) => Effect.sync(() => board.watches.due(now)),
		tend: (now) =>
			Effect.suspend(() => {
				const woken = board.watches.wake(now).length > 0
				return Effect.andThen(deliver(now), woken ? started : Effect.void)
			}),
	}
	/** The pages bots watch: each read when its time comes, with no model, and a change is a hit of its watch. */
	const pages: Clock = {
		name: "watched pages",
		nextDue: () => Effect.sync(() => board.watches.pagesDue(1)[0]?.due ?? null),
		tend: (now) =>
			Effect.forEach(
				board.watches.pagesDue(PAGES_A_RING).filter(({ due }) => due <= now),
				({ watch, url, refused }) =>
					refused === undefined
						? bytesAt(url, PAGE_BYTES).pipe(
								Effect.match({
									onSuccess: ({ bytes, headers }) =>
										board.watches.pageRead(
											watch,
											new TextDecoder().decode(bytes),
											/html/iu.test(
												Option.getOrElse(Headers.get(headers, "content-type"), () => "html"),
											),
											now,
										),
									onFailure: ({ why }) => board.watches.pageUnread(watch, why, now),
								}),
							)
						: Effect.sync(() => board.watches.pageUnread(watch, refused, now)),
				{ discard: true, concurrency: PAGES_A_RING },
			),
	}
	// an issue given to a bot starts it on the work; one taken from it while it works stops it
	let stopAskedAt = 0
	const delegated: Clock = {
		name: "bot delegations",
		nextDue: (now) =>
			Effect.sync(() =>
				board.delegations.released().length > 0
					? Math.min(
							Math.max(now, stopAskedAt + ASK_EVERY),
							board.delegations.due(now) ?? Number.POSITIVE_INFINITY,
						)
					: board.delegations.due(now),
			),
		tend: (now) =>
			Effect.suspend(() => {
				const woken = board.delegations.wake(now)
				const released = now - stopAskedAt < ASK_EVERY ? [] : board.delegations.released()
				return Effect.forEach(
					released,
					({ chat, run }) =>
						checkfu.interrupt(run).pipe(
							Effect.as(true),
							// one the host has no more, or says no to, is not asked again. One it did not answer for
							// may still be at work on what is no longer its bot's: it is, until it answers
							Effect.catch((error) =>
								Effect.as(
									Effect.logWarning("bots: a run for an issue taken away could not be stopped", {
										chat,
										run,
										...faultOf(error),
									}),
									error.status < 500 && error.status !== 408 && error.status !== 429,
								),
							),
							Effect.andThen((over) =>
								Effect.sync(() => {
									if (over) {
										board.delegations.release(chat)
									} else {
										stopAskedAt = now
									}
								}),
							),
						),
					{ discard: true, concurrency: 4 },
				).pipe(Effect.andThen(woken.length > 0 ? started : Effect.void))
			}),
	}
	// a connection being checked cannot stay "Checking" for ever: past its time it is broken, and says so
	const checks: Clock = {
		name: "connection checks",
		nextDue: (now) =>
			Effect.sync(() => {
				const at = board.connections.expiresAt()
				// a real time, never before now: the alarm refuses one of zero or less
				return at === null ? null : Math.max(now, at)
			}),
		tend: (now) => Effect.sync(() => board.connections.expire(now)),
	}
	/**
	 * What could not begin because the agent service was away (a bot, a key, a conversation) is tried
	 * again: one at a time, a minute on and then less often, until one begins and lets the rest go
	 * (BotTending.ts). Where it was in that is kept in memory: a workspace that slept tries one at once.
	 */
	let begunAgain = { at: 0, tries: 0 }
	const begins: Clock = {
		name: "what waits for the agent service",
		nextDue: () =>
			Effect.sync(() => {
				const last = board.hosted.waitsOnHost()
				if (last === null) {
					return null
				}
				return Math.max(
					last + BEGIN_AGAIN_AFTER,
					begunAgain.at +
						Math.min(againAfter(BEGIN_AGAIN_AFTER, begunAgain.tries), BEGIN_AGAIN_MOST),
				)
			}),
		tend: (now) =>
			Effect.suspend(() => {
				const lately = now - begunAgain.at < 2 * BEGIN_AGAIN_MOST
				begunAgain = { at: now, tries: lately ? begunAgain.tries + 1 : 1 }
				board.hosted.tryWaiting("oldest", now)
				return started
			}),
	}
	const asides: Clock = {
		name: "side questions put away",
		nextDue: () => Effect.sync(() => board.hosted.asideEnds()),
		tend: (now) => Effect.sync(() => board.hosted.endAsides(now)),
	}
	return [
		tasks,
		heard,
		code,
		named,
		said,
		rest,
		delegated,
		checks,
		delivering,
		pages,
		watchedApps(board, checkfu),
		asides,
		away,
		backClock(board, checkfu),
		helperClock(board, checkfu, moved),
		begins,
		waits,
	]
}
