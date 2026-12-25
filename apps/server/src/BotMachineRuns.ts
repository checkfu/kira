import { chatOfMachineRun } from "@kira/board/BotEngine"
import { NO_FILES_THERE } from "@kira/board/BotMachines"
import type { Board } from "@kira/board/Board"
import { NOT_WHILE_ASKING, NOT_WHILE_WORKING } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import { CheckfuError } from "./Checkfu.ts"
import type { Checkfu, HostAsk, HostTurn } from "./Checkfu.ts"
import type { SayAsked, StopAsked } from "./Machine.ts"
import { PICTURE_KINDS } from "./Relay.ts"
import type { Said } from "./Relay.ts"
import type { Told } from "./ToldWith.ts"
import { TOLD_MOST, toldWith } from "./ToldWith.ts"

// A bot's conversation that is on its person's machine is spoken to, stopped, read and answered with
// the same words as one on the agent service, by all that does so: its page, its tasks' clocks, what
// waits for it. This is the one place that tells the two apart, by the name of the run. A machine is
// given only its person's own words, however they came here.

/** What is asked of a run that a conversation on a machine answers too. */
type Host = Pick<
	Checkfu,
	| "message"
	| "interrupt"
	| "latest"
	| "asks"
	| "confirm"
	| "answerQuestion"
	| "wanted"
	| "used"
	| "turnCosts"
	| "attach"
	| "attachedFile"
	| "liveView"
	| "outputs"
	| "keptOutputs"
	| "outputHistory"
	| "workspaceFile"
	| "workspaceFolder"
	| "workspaceSearch"
>

/** What is asked of a machine. */
interface Hand {
	readonly say: (
		machine: string,
		session: string,
		said: Said,
		toBot: true,
	) => Effect.Effect<SayAsked>
	readonly stop: (machine: string, session: string) => Effect.Effect<StopAsked>
}

/** It was not taken, and nothing of it arrived: 422 is read so wherever a message may wait (CodeWaitingSend.ts). */
const notTaken = (message: string) => new CheckfuError({ status: 422, message, kiras: true })
/** Nobody can say whether it arrived. */
const unsure = (message: string) => new CheckfuError({ status: 504, message, kiras: true })

const AWAY = "Your machine is not connected right now, so this was not sent."
const OVER =
	"This conversation on your machine is over. To go on, choose Reset conversation or start a new one."
const NOT_THERE = "A bot that runs on your own machine doesn't have this."

/** Why words did not go, or null when they did. */
const refusedBy = (asked: SayAsked): CheckfuError | null => {
	switch (asked._tag) {
		case "Offline":
			return notTaken(AWAY)
		case "Outdated":
			return notTaken("Update the connector on your machine: this one can't run a bot.")
		case "Unanswered":
			return unsure("Your machine did not answer, so it may have been sent.")
		case "Answered":
			switch (asked.outcome) {
				case "sent":
				case "steered":
				case "queued":
					return null
				case "busy":
					return notTaken(NOT_WHILE_WORKING)
				case "asks":
					return notTaken(NOT_WHILE_ASKING)
				case "full":
					return notTaken("Too many messages wait for it already. Send this once it has read some.")
				case "no_terminal":
					return notTaken(
						asked.why ??
							"Its agent is not running on your machine now. If the connector just started, try again in a moment.",
					)
				case "failed":
					return unsure("Your machine could not say whether its agent took this.")
			}
	}
}

/** The kinds of kira's own messages that are its person's words: what they set to be said at a time. */
const THEIRS: ReadonlySet<string> = new Set(["task", "automation"])

/** What kira tells it beside them: shared notes are others' words, which it reads itself when it needs them. */
const ownNotes = (notes: ReadonlyArray<Told>): ReadonlyArray<Told> =>
	notes.flatMap((note): ReadonlyArray<Told> => {
		if (note._tag !== "Recalled") {
			return [note]
		}
		const own = note.notes.filter(({ shared }) => !shared)
		return own.length === 0 ? [] : [{ ...note, notes: own }]
	})

/** A read or an act of a run: here for one on a machine, and the agent service's for any other. */
const either =
	<Rest extends ReadonlyArray<unknown>, A>(
		there: (run: string, ...rest: Rest) => A,
		here: (chat: string, ...rest: Rest) => A,
	) =>
	(run: string, ...rest: Rest): A => {
		const chat = chatOfMachineRun(run)
		return chat === null ? there(run, ...rest) : here(chat, ...rest)
	}
const none = () => Effect.succeedNone
const nothing = () => Effect.succeed([])
const notThere = () => Effect.fail(notTaken(NOT_THERE))

export const withMachineRuns = <H extends Host>(board: Board, on: H, hand: Hand) => {
	const host: Host = on
	/** Where a conversation's run is, or why it takes nothing more. */
	const at = (chat: string) =>
		Effect.suspend(() => {
			const there = board.botMachines.where(chat)
			return there === undefined ? Effect.fail(notTaken(OVER)) : Effect.succeed(there.machine)
		})
	const say = (chat: string, said: Said) =>
		at(chat).pipe(
			Effect.flatMap((machine) => hand.say(machine, chat, said, true)),
			Effect.flatMap((asked) => {
				const why = refusedBy(asked)
				return why === null ? Effect.void : Effect.fail(why)
			}),
		)
	const send: Host["message"] = (run, text, pictures = [], once, whileRunning, sent, notes) => {
		const chat = chatOfMachineRun(run)
		if (chat === null) {
			return host.message(run, text, pictures, once, whileRunning, sent, notes)
		}
		// what a watch, another bot, an app or a pull request says is sent to conversations on the
		// service. None is chosen for a machine, and one that is all the same goes no further than here
		if (sent?.kira !== undefined && !THEIRS.has(sent.kira.kind)) {
			return Effect.fail(notTaken("Only its person's own words go to a bot on their machine."))
		}
		if ((sent?.files ?? []).length > 0) {
			return Effect.fail(notTaken(NO_FILES_THERE))
		}
		const before = toldWith(ownNotes(notes ?? []), TOLD_MOST)
		const attached = sent?.attached ?? []
		return say(chat, {
			text,
			mode: whileRunning === "steer" ? "steer" : "rest",
			...(once === undefined ? {} : { id: once }),
			...(before === null ? {} : { before }),
			...(attached.length === 0 ? {} : { attached }),
			...(pictures.length === 0
				? {}
				: {
						pictures: pictures.map(({ mediaType, data }) => ({
							kind: PICTURE_KINDS[mediaType],
							data,
						})),
					}),
		}).pipe(Effect.as("asked" as const))
	}
	/** Whose words these are is for the caller to say, once they went: until then they are nobody's. */
	const message: Host["message"] = (run, ...rest) =>
		Effect.suspend(() => {
			board.hosted.wordGoes(run)
			return send(run, ...rest)
		})

	return {
		...on,
		message,
		interrupt: either(host.interrupt, (chat) =>
			Effect.suspend(() => {
				const there = board.botMachines.where(chat)
				// one that is over has nothing to stop
				return there === undefined
					? Effect.void
					: Effect.flatMap(hand.stop(there.machine, chat), (asked) => {
							switch (asked._tag) {
								case "Offline":
									return Effect.fail(
										notTaken("Your machine is not connected, so nothing was stopped."),
									)
								case "Unanswered":
									return Effect.fail(
										unsure("Your machine did not answer, so it may still be working."),
									)
								case "Answered":
									return asked.outcome === "still_working"
										? Effect.fail(notTaken("It was told to stop, and is still working. Try again."))
										: Effect.void
							}
						})
			}),
		),
		latest: either(host.latest, (chat) =>
			Effect.sync((): HostTurn => {
				const { state, at: stood, said, answer, cut, ended } = board.botMachines.turn(chat)
				return {
					turn:
						state === "ended"
							? "ended"
							: state === null || state === "working"
								? "working"
								: "ready",
					said,
					current: answer,
					asks: state === "waiting",
					...(cut === null ? {} : { cut }),
					...(stood === null ? {} : { at: stood }),
					...(ended === null ? {} : { replySeq: ended, endedAt: ended }),
				}
			}),
		),
		asks: either(host.asks, (chat) =>
			Effect.sync((): ReadonlyArray<HostAsk> =>
				board.botMachines.asks(chat).map(({ call, tool, input, on }) => ({
					id: call,
					tool,
					input,
					on,
				})),
			),
		),
		confirm: either(host.confirm, (chat, call, allow) =>
			Effect.suspend(() => {
				const asked = board.botMachines.asks(chat).find((each) => each.call === call)
				if (asked === undefined) {
					return Effect.fail(notTaken("It is no longer waiting on this."))
				}
				if (allow && asked.yes === null) {
					return Effect.fail(notTaken("Its agent offers no way to say yes to this just once."))
				}
				return say(chat, {
					text: "",
					mode: "rest",
					pick: { ask: asked.ask, option: allow ? asked.yes : asked.no },
				})
			}),
		),
		answerQuestion: either(host.answerQuestion, notThere),
		wanted: either(host.wanted, (chat) =>
			Effect.sync(() => board.botMachines.asks(chat)[0]?.tool ?? null),
		),
		used: either(host.used, (chat) => Effect.sync(() => board.botMachines.used(chat))),
		// its turns are kept with what they used as the machine says them, on its person's own plan
		turnCosts: either(host.turnCosts, nothing),
		attach: (...[session, ...rest]: Parameters<Host["attach"]>) =>
			session !== null && chatOfMachineRun(session) !== null
				? Effect.fail(notTaken(NO_FILES_THERE))
				: host.attach(session, ...rest),
		attachedFile: either(host.attachedFile, none),
		liveView: either(host.liveView, notThere),
		// what it makes there stays there, in its folder
		outputs: either(host.outputs, nothing),
		keptOutputs: either(host.keptOutputs, nothing),
		outputHistory: either(host.outputHistory, () => Effect.succeed({ data: [], next_page: null })),
		workspaceFile: either(host.workspaceFile, none),
		workspaceFolder: either(host.workspaceFolder, none),
		workspaceSearch: either(host.workspaceSearch, notThere),
	}
}
