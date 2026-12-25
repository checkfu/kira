import * as stylex from "@stylexjs/stylex"
import { Effect, Schedule, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { answerWords, settledText } from "../ApprovalCards.ts"
import { AnswerBotAsk } from "../BrowserPane.ts"
import type { FeedHeard, Turn } from "../CodeRun.ts"
import {
	AnswerApproval,
	ApprovalsOf,
	BotVoicesOf,
	failureText,
	GetMe,
	RefreshAll,
	RefreshInbox,
} from "../Kira.ts"
import { ConnectionsOf } from "../kira/Connections.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { canDictate, hear, saidAfter } from "../ui/uicontext/components/Dictation.ts"
import { canSpeak, speak } from "../ui/uicontext/components/Speaking.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotAsksOf } from "./Asks.ts"
import { SendToBot } from "./Chat.ts"
import { answerIn, askAloud, isYes, repeatAloud, SpokenAsk, waitingFor } from "./SpokenAsks.ts"
import type { Waiting } from "./SpokenAsks.ts"
import { saidOver, sentencesOf } from "./Talk.ts"
import { voiceOf } from "./Voice.ts"

// A call with a bot: its person speaks, the bot's answer is said aloud as it is written, and
// speaking over it stops it. It is the same conversation as typing in: what was said goes as a
// message and the answer is read from the page's own turns, so a call can do nothing typing can't.
// The browser hears and speaks; kira keeps no sound.
//
// An approval is never answered by one spoken word. It is read out with the microphone let go of,
// so the bot's own voice can't answer it; what its person then says is said back, the microphone
// let go of again; and only a second yes sends it. What can't be read out whole, what is its
// person's own to look at and whatever a marked bot asks wait on the screen (SpokenAsks.ts, and the
// server, which refuses such an answer said by voice).

/** Whether this browser can hold a call: it hears and it speaks. */
export const canCall = (): boolean => canDictate() && canSpeak()

/** The conversation's last turn, as a call follows it. */
const CallTurn = Schema.Struct({
	id: Schema.String,
	/** at work, resting on its person's answer, or over */
	standing: Schema.Literals(["working", "asking", "over"]),
	/** what the bot has said in it, in Markdown */
	said: Schema.String,
	/** and what it is writing now */
	coming: Schema.String,
})
type CallTurn = typeof CallTurn.Type

/** A turn as a call follows it. */
export const callTurn = (
	turn: Turn | undefined,
	preview: FeedHeard["preview"],
): CallTurn | null => {
	if (turn === undefined) {
		return null
	}
	// the line that says it stopped to ask is its last while it rests, and goes once it is answered
	const items = turn.state === "asked" ? turn.items.slice(0, -1) : turn.items
	const said: Array<string> = []
	let coming = ""
	for (const item of items) {
		if (item._tag === "Text" && item.id === preview?.id) {
			coming = item.body
		} else if (item._tag === "Text") {
			said.push(item.body)
		}
	}
	return {
		id: turn.id,
		standing: turn.state === "running" ? "working" : turn.state === "asked" ? "asking" : "over",
		said: [...said, ...(turn.failure === undefined ? [] : [turn.failure.said])].join("\n\n"),
		coming,
	}
}

const sentencesIn = (turn: CallTurn): ReadonlyArray<string> => [
	...sentencesOf(turn.said, true),
	...sentencesOf(turn.coming, false),
]

/** How far an approval put aloud has come. */
const AskStep = UiSchema.TaggedEnum({
	/** it is being read out; `again` where what was said to it was no answer */
	Reading: { again: Schema.Boolean },
	/** what its person says now is their answer */
	Hearing: { again: Schema.Boolean },
	/** what was heard is being said back */
	Repeating: { yes: Schema.Boolean },
	/** a yes now sends it */
	Confirming: { yes: Schema.Boolean },
	Sending: { yes: Schema.Boolean },
})

const CallState = UiSchema.TaggedEnum({
	/** nothing to say and nothing at work: the person's turn to speak */
	Listening: {},
	/** the bot works; `after` is how many messages the conversation had told of when one was last sent */
	Thinking: { after: Schema.Int },
	/** these words are being said, up to this sentence of the turn */
	Speaking: { words: Schema.String, upto: Schema.Int },
	/** the bot waits for its person's answer, and what it asks is not read yet */
	Checking: {},
	/** one thing waits for its person's yes, and the call asks them for it: just as it was read out */
	Asking: { ask: SpokenAsk, step: AskStep },
	/** the bot waits for its person's answer, on the screen; `told` once that was said aloud */
	Held: { told: Schema.Boolean },
	/** the browser would not go on, with why */
	Over: { why: Schema.String },
})

const CallModel = Schema.Struct({
	state: CallState,
	/** the turn being read out, and how many of its sentences were said or passed over */
	read: Schema.Struct({ turn: Schema.NullOr(Schema.String), sentences: Schema.Int }),
	/** what the person said since their last message, settled, and what is still being heard */
	words: Schema.String,
	passing: Schema.String,
	/** counts each time the microphone is opened afresh */
	ear: Schema.Int,
	/** what the bot said while the microphone was open: it may have heard that too */
	echo: Schema.String,
	/** what waited for a yes and this call is through with, by id: answered, or left to the screen */
	past: Schema.Array(Schema.String),
	/** what went wrong last: a message that did not go, or words that could not be said */
	problem: Schema.NullOr(Schema.String),
})
type CallModel = typeof CallModel.Type

const CallProps = Schema.Struct({
	chat: Schema.String,
	bot: Schema.String,
	/** the bot by its name */
	name: Schema.String,
	turn: Schema.NullOr(CallTurn),
	/** how many of its person's messages the conversation has told of */
	heard: Schema.Int,
})
type CallProps = typeof CallProps.Type

/** The conversation as the call finds it now: its turn, and what waits for its person's yes. */
interface Now extends CallProps {
	readonly waiting: ReadonlyArray<Waiting>
}

/** Of a turn that was spoken over, nothing more is said. */
const NO_MORE = Number.MAX_SAFE_INTEGER
/** As much of what the bot said as is kept to know its voice by. */
const ECHO_MOST = 2000
/** As long as nothing was sent, whatever the conversation has told of is news. */
const NOTHING_SENT = -1

/** Has these words said, with this much of the turn done with once they are. */
const saying = (model: CallModel, words: string, upto: number): CallModel => ({
	...model,
	state: CallState.Speaking({ words, upto }),
	echo: `${model.echo} ${words}`.slice(-ECHO_MOST),
})

const onScreen = (name: string) => `${name} is waiting for your answer. It is on your screen.`

/**
 * Where the call goes from here, read from where it stands and what the conversation now holds:
 * what the bot has said and was not read is said, then the call rests as the bot does. It stays as it
 * is while words are being said by either, and until a message that was sent is in the conversation.
 * An approval put aloud is asked for as long as it waits just as it was read out: settled or changed,
 * whatever was said to it goes with it.
 */
const onward = (now: Now, model: CallModel): CallModel => {
	const { state, read, words, passing } = model
	const { turn } = now
	const waiting = now.waiting.filter(({ id }) => !model.past.includes(id))
	const alone = waiting.length === 1 ? (waiting[0]?.ask ?? null) : null
	if (state._tag === "Asking") {
		return state.step._tag === "Sending" ||
			(alone !== null && alone.id === state.ask.id && alone.says === state.ask.says)
			? model
			: onward(now, {
					...model,
					state: CallState.Thinking({ after: NOTHING_SENT }),
					words: "",
					passing: "",
				})
	}
	if (
		state._tag === "Over" ||
		state._tag === "Speaking" ||
		words !== "" ||
		passing !== "" ||
		(state._tag === "Thinking" && now.heard <= state.after)
	) {
		return model
	}
	if (turn === null) {
		return { ...model, state: CallState.Listening() }
	}
	const at = read.turn === turn.id ? read : { turn: turn.id, sentences: 0 }
	const sentences = sentencesIn(turn)
	if (sentences.length > at.sentences) {
		return saying(
			{ ...model, read: at },
			sentences.slice(at.sentences).join("\n"),
			sentences.length,
		)
	}
	const rested = { ...model, read: at }
	if (turn.standing === "working") {
		return { ...rested, state: CallState.Thinking({ after: NOTHING_SENT }) }
	}
	if (alone !== null) {
		return {
			...rested,
			state: CallState.Asking({ ask: alone, step: AskStep.Reading({ again: false }) }),
			echo: "",
		}
	}
	if (turn.standing === "asking") {
		return state._tag === "Held"
			? rested
			: {
					...rested,
					state: waiting.length === 0 ? CallState.Checking() : CallState.Held({ told: false }),
				}
	}
	// its turn is over, so the conversation goes on whatever waits on the screen: said once
	return waiting.length === 0
		? { ...rested, state: CallState.Listening() }
		: saying(
				{ ...rested, past: [...model.past, ...waiting.map(({ id }) => id)] },
				onScreen(now.name),
				at.sentences,
			)
}

/** A call as it begins: what the conversation already holds is not read out. */
const begun = (now: Now): CallModel =>
	onward(now, {
		state: CallState.Thinking({ after: NOTHING_SENT }),
		read: {
			turn: now.turn?.id ?? null,
			sentences: now.turn === null ? 0 : sentencesIn(now.turn).length,
		},
		words: "",
		passing: "",
		ear: 0,
		echo: "",
		past: [],
		problem: null,
	})

/**
 * The bot stopped speaking, this much of its turn done with. The microphone is opened afresh once it
 * has no more to say, so the end of its own voice is not heard as its person's.
 */
const quieted = (now: Now, model: CallModel, sentences: number): CallModel => {
	const next = onward(now, {
		...model,
		state: CallState.Thinking({ after: NOTHING_SENT }),
		read: { ...model.read, sentences },
	})
	return next.state._tag === "Speaking" ? next : { ...next, ear: next.ear + 1, echo: "" }
}

/** Whether the microphone is open: never while an approval is read out, or waits on the screen. */
const hears = (state: CallModel["state"]): boolean => {
	switch (state._tag) {
		case "Listening":
		case "Thinking":
		case "Speaking":
			return true
		case "Asking":
			return state.step._tag === "Hearing" || state.step._tag === "Confirming"
		case "Checking":
		case "Held":
		case "Over":
			return false
	}
}

/** What the microphone heard: spoken over the bot, the words stop it and are its person's. */
const overheard = (model: CallModel, text: string, final: boolean): CallModel => {
	if (!hears(model.state)) {
		return model
	}
	// nothing is said while an answer is heard: all of it is taken, so more than an answer is none
	if (model.state._tag === "Asking") {
		return final
			? { ...model, words: saidAfter(model.words, text), passing: "" }
			: { ...model, passing: text.trim() }
	}
	const theirs = model.echo === "" ? text.trim() : saidOver(text, model.echo)
	const speaking = model.state._tag === "Speaking"
	if (theirs === "") {
		return { ...model, passing: "", ...(final && !speaking ? { echo: "" } : {}) }
	}
	const over: CallModel = speaking
		? {
				...model,
				state: CallState.Listening(),
				read: { ...model.read, sentences: NO_MORE },
			}
		: model
	return final
		? { ...over, words: saidAfter(over.words, theirs), passing: "", echo: "" }
		: { ...over, passing: theirs }
}

/** A message did not go: said aloud too, unless its person is speaking, as they may not be looking. */
const notSent = (model: CallModel, why: string): CallModel => {
	const words = `That was not sent. ${why}`
	const told: CallModel = { ...model, problem: words }
	if (model.state._tag !== "Thinking") {
		return told
	}
	return model.words !== "" || model.passing !== ""
		? { ...told, state: CallState.Thinking({ after: NOTHING_SENT }) }
		: saying(told, words, model.read.sentences)
}

/** An approval put aloud is left for its person to answer on the screen; `told` where they know it. */
const leftToScreen = (now: Now, model: CallModel, told: boolean): CallModel => {
	if (model.state._tag !== "Asking") {
		return model
	}
	const left: CallModel = {
		...model,
		past: [...model.past, model.state.ask.id],
		words: "",
		passing: "",
	}
	return now.turn?.standing === "asking"
		? { ...left, state: CallState.Held({ told }) }
		: told
			? onward(now, { ...left, state: CallState.Thinking({ after: NOTHING_SENT }) })
			: saying(left, onScreen(now.name), left.read.sentences)
}

/**
 * What its person said to an approval, once they are quiet: a plain answer is said back, and a yes
 * to that sends it. What is no answer has it read out once more, and then it is left to the screen.
 * `heard` is null for words that never settled: no answer either.
 */
const judged = (now: Now, model: CallModel, heard: string | null): CallModel => {
	const { state } = model
	if (state._tag !== "Asking") {
		return model
	}
	const { ask, step } = state
	const at = (next: typeof AskStep.Type): CallModel => ({
		...model,
		state: CallState.Asking({ ask, step: next }),
		words: "",
		passing: "",
	})
	if (step._tag === "Confirming") {
		return at(
			heard !== null && isYes(heard)
				? AskStep.Sending({ yes: step.yes })
				: AskStep.Reading({ again: false }),
		)
	}
	if (step._tag !== "Hearing") {
		return model
	}
	const yes = heard === null ? null : answerIn(heard)
	return yes !== null
		? at(AskStep.Repeating({ yes }))
		: step.again
			? leftToScreen(now, model, false)
			: at(AskStep.Reading({ again: true }))
}

const CallMessage = UiSchema.TaggedEnum({
	/** the conversation told of something */
	Moved: {},
	Heard: { text: Schema.String, final: Schema.Boolean },
	/** the browser stopped hearing by itself, as it does after a silence: it is opened again */
	FellSilent: {},
	/** its person said something and has been quiet since: it goes */
	Paused: {},
	Sent: { error: Schema.NullOr(Schema.String) },
	/** these words are over, with why where the device could not say them; `cut`, not all were said */
	Said: { words: Schema.String, why: Schema.NullOr(Schema.String), cut: Schema.Boolean },
	/** what the bot waits for could not be read for a while */
	NotShown: {},
	/** an approval's answer was taken, with what the bot is told of it, or was not, with why */
	Answered: {
		id: Schema.String,
		error: Schema.NullOr(Schema.String),
		tell: Schema.NullOr(Schema.String),
	},
	ClickedQuiet: {},
	/** the browser won't hear, with why */
	Stopped: { why: Schema.String },
	ClickedAgain: {},
	ClickedEnd: {},
})

const CallEvents = UiSchema.TaggedEnum({
	/** a message went from the call */
	Spoke: {},
	/** an approval was answered: what its bot should be told, for the chat to say to it */
	Answered: { tell: Schema.String },
	Ended: {},
})

const EndButton = Html.ref("BotCall.end", "button")

/** How long a person is quiet before what they said goes. */
const QUIET = "900 millis"
/** How long what the bot waits for may stay unread before its person is sent to the screen. */
const UNREAD_FOR = "5 seconds"

/** Hears for as long as it is held: opened again each time the browser stops by itself. */
const hearing = hear.pipe(
	Stream.takeUntil((heard) => heard._tag === "Ended"),
	Stream.repeat(Schedule.spaced("250 millis")),
	Stream.map((heard) =>
		heard._tag === "Words"
			? CallMessage.Heard({ text: heard.text, final: heard.final })
			: heard.why === null
				? CallMessage.FellSilent()
				: CallMessage.Stopped({ why: heard.why }),
	),
	Stream.takeUntil((message) => message._tag === "Stopped"),
)

/** What is said aloud now, and what tells it from what is said next. */
const sayingOf = ({ state, read }: CallModel, name: string) => {
	switch (state._tag) {
		case "Speaking":
			return { words: state.words, of: [read.turn, state.upto, state.words] }
		case "Held":
			return state.told ? null : { words: onScreen(name), of: [read.turn] }
		case "Asking": {
			const { ask, step } = state
			const words =
				step._tag === "Reading"
					? askAloud(name, ask, step.again)
					: step._tag === "Repeating"
						? repeatAloud(step.yes)
						: null
			return words === null ? null : { words, of: [ask.id, words] }
		}
		case "Listening":
		case "Thinking":
		case "Checking":
		case "Over":
			return null
	}
}

const askStanding = (step: typeof AskStep.Type, name: string): string => {
	switch (step._tag) {
		case "Reading":
			return `${name} is waiting for your yes. Listen first, then answer.`
		case "Hearing":
			return "Say allow or deny."
		case "Repeating":
			return `You said ${step.yes ? "allow" : "deny"}.`
		case "Confirming":
			return `You said ${step.yes ? "allow" : "deny"}. Say yes to ${step.yes ? "allow" : "deny"} it.`
		case "Sending":
			return "Sending your answer."
	}
}

/** Sends the answer its person gave twice, as one that was spoken. */
const sendAnswer = (chat: string, ask: SpokenAsk, yes: boolean) =>
	SpokenAsk.match(ask, {
		Call: ({ id }) =>
			AnswerBotAsk.make({ id: chat, ask: id, allow: yes, why: null, spoken: true }).pipe(
				Command.match({
					onSuccess: () => CallMessage.Answered({ id, error: null, tell: null }),
					onFailure: (error: string) => CallMessage.Answered({ id, error, tell: null }),
				}),
			),
		Command: ({ id, command, shown }) =>
			AnswerApproval.make({ id, yes, spoken: true }).pipe(
				Command.match({
					onSuccess: (settled) =>
						CallMessage.Answered({
							id,
							error: null,
							tell: answerWords({ command, shown }, yes, settledText(settled)),
						}),
					onFailure: (failure) =>
						CallMessage.Answered({ id, error: failureText(failure), tell: null }),
				}),
			),
	})

/** How the call stands, in a line. */
const standing = ({ state, words, passing }: CallModel, name: string): string => {
	if (words !== "" || passing !== "") {
		return "Listening…"
	}
	switch (state._tag) {
		case "Listening":
			return "Listening. Speak when you like."
		case "Thinking":
			return `${name} is working. You can go on speaking.`
		case "Speaking":
			return `${name} is speaking. Speak over it to stop it.`
		case "Checking":
			return `${name} is waiting for your answer.`
		case "Asking":
			return askStanding(state.step, name)
		case "Held":
			return `${name} is waiting for your answer, here on the screen.`
		case "Over":
			return state.why
	}
}

const CALL_NOTE =
	"Your browser turns what you say into words, and may send the sound to its maker to do it. kira keeps no sound."

const styles = stylex.create({
	call: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		marginBlockEnd: space.sm,
		padding: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.panel,
	},
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	state: { flexGrow: 1, minWidth: 0, margin: 0, fontSize: font.base, color: color.fg },
	words: { margin: 0, fontSize: font.base, color: color.muted, overflowWrap: "anywhere" },
	note: { margin: 0, fontSize: font.xs, color: color.muted },
	error: { margin: 0, fontSize: font.sm, color: color.danger, overflowWrap: "anywhere" },
})

export const Call = Html.component({
	name: "BotCall",
	props: CallProps,
	model: CallModel,
	message: CallMessage,
	events: CallEvents,
	queries: {
		voices: { query: BotVoicesOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}), onChange: () => CallMessage.Moved() },
		connections: {
			query: ConnectionsOf,
			args: () => ({}),
			onChange: () => CallMessage.Moved(),
		},
		asks: {
			query: BotAsksOf,
			args: ({ props }) => (props.turn?.standing === "asking" ? { id: props.chat } : undefined),
			// what an earlier turn waited for is not this one's
			dropPrevious: true,
			onChange: () => CallMessage.Moved(),
		},
		approvals: {
			query: ApprovalsOf,
			args: () => ({}),
			onChange: () => CallMessage.Moved(),
		},
	},
	// a call that was left is over: nobody's microphone is opened by Back or a reload
	restore: false,
}).make({
	// what waits is told of as it is read
	init: ($) => begun({ ...$.props, waiting: [] }),
	onPropsChange: () => CallMessage.Moved(),
	subscriptions: ($) => {
		const { state, words, passing, ear } = $.model
		const saying = sayingOf($.model, $.props.name)
		const { voice, speed } = voiceOf($.queries.voices, $.props.bot)
		return [
			hears(state) && Subscription.make("call-ear", ear, () => hearing),
			state._tag === "Checking" &&
				Subscription.make("call-check", null, () =>
					Stream.fromEffect(Effect.sleep(UNREAD_FOR)).pipe(
						Stream.map(() => CallMessage.NotShown()),
					),
				),
			saying !== null &&
				Subscription.make("call-voice", saying.of, () =>
					speak(saying.words, { voice, speed }).pipe(
						Stream.filter((said) => said._tag === "Ended"),
						Stream.map(({ why, cut }) => CallMessage.Said({ words: saying.words, why, cut })),
					),
				),
			words !== "" &&
				passing === "" &&
				Subscription.make("call-quiet", words, () =>
					Stream.fromEffect(Effect.sleep(QUIET)).pipe(Stream.map(() => CallMessage.Paused())),
				),
		]
	},
	update: ($, message) => {
		const { model, props } = $
		const now: Now = {
			...props,
			waiting: waitingFor(props.bot, props.turn?.standing, $.queries),
		}
		// what the bot asked in its last turn may not be read yet: a held command moves no pulse
		const rests = (next: CallModel) =>
			next.state._tag === "Listening" && model.state._tag !== "Listening"
				? $.set(next).run(RefreshInbox.make({}).pipe(Command.asNoop))
				: next
		return CallMessage.match(message, {
			Moved: () => rests(onward(now, model)),
			Heard: ({ text, final }) => onward(now, overheard(model, text, final)),
			FellSilent: () => {
				const words = saidAfter(model.words, model.passing)
				// words that never settled are no answer to an approval
				return model.state._tag === "Asking" && model.passing !== ""
					? judged(now, model, null)
					: { ...model, words, passing: "" }
			},
			Paused: () => {
				if (model.words === "") {
					return model
				}
				if (model.state._tag === "Asking") {
					const next = model.passing === "" ? judged(now, model, model.words) : model
					return next.state._tag === "Asking" && next.state.step._tag === "Sending"
						? $.set(next).run(sendAnswer(props.chat, next.state.ask, next.state.step.yes))
						: next
				}
				return $.set({
					...model,
					state: CallState.Thinking({ after: props.heard }),
					words: "",
					problem: null,
				})
					.emit(CallEvents.Spoke())
					.run(
						SendToBot.make({ id: props.chat, text: model.words, how: "spoken" }).pipe(
							Command.match({
								onSuccess: () => CallMessage.Sent({ error: null }),
								onFailure: (error: string) => CallMessage.Sent({ error }),
							}),
						),
					)
			},
			Sent: ({ error }) => (error === null ? model : notSent(model, error)),
			Said: ({ words, why, cut }) => {
				// told of words no longer being said, it says nothing of those that are
				if (sayingOf(model, props.name)?.words !== words) {
					return model
				}
				const told: CallModel = why === null ? model : { ...model, problem: why }
				switch (told.state._tag) {
					case "Speaking":
						return rests(quieted(now, told, told.state.upto))
					case "Held":
						return { ...told, state: CallState.Held({ told: true }) }
					case "Asking": {
						// not all of it was heard, so nothing said now would answer it
						if (why !== null || cut) {
							return leftToScreen(now, told, false)
						}
						const { ask, step } = told.state
						const next =
							step._tag === "Reading"
								? AskStep.Hearing({ again: step.again })
								: step._tag === "Repeating"
									? AskStep.Confirming({ yes: step.yes })
									: step
						return { ...told, state: CallState.Asking({ ask, step: next }) }
					}
					case "Listening":
					case "Thinking":
					case "Checking":
					case "Over":
						return told
				}
			},
			NotShown: () =>
				model.state._tag === "Checking"
					? { ...model, state: CallState.Held({ told: false }) }
					: model,
			Answered: ({ id, error, tell }) => {
				if (error !== null) {
					return leftToScreen(now, { ...model, problem: error }, false)
				}
				const next = $.set(
					onward(now, {
						...model,
						state: CallState.Thinking({ after: NOTHING_SENT }),
						past: [...model.past, id],
						problem: null,
					}),
				)
				// a yes can file, change or archive records: every screen reads again
				return tell === null
					? next
					: next.emit(CallEvents.Answered({ tell })).run(RefreshAll.make({}).pipe(Command.asNoop))
			},
			// the button pressed goes away: the one beside it takes the keyboard
			ClickedQuiet: () =>
				model.state._tag === "Speaking" || model.state._tag === "Asking"
					? $.set(
							model.state._tag === "Speaking"
								? quieted(now, model, NO_MORE)
								: leftToScreen(now, model, true),
						).run(HtmlCommand.focus(EndButton, () => Component.noop))
					: model,
			Stopped: ({ why }) => ({
				...model,
				state: CallState.Over({ why }),
				words: "",
				passing: "",
			}),
			ClickedAgain: () => begun(now),
			ClickedEnd: () => $.set(model).emit(CallEvents.Ended()),
		})
	},
	view: (h, model) => {
		const { name } = h.props
		const { state } = model
		const said = saidAfter(model.words, model.passing)
		return h.section.attrs({ "aria-label": `Call with ${name}`, ...sx(styles.call) }).children(
			h.div.attrs(sx(styles.row)).children(
				h.p
					.attrs({ role: state._tag === "Over" ? "alert" : "status", ...sx(styles.state) })
					.children(standing(model, name)),
				state._tag === "Speaking" &&
					Button(h, { size: "sm" })
						.on("click", CallMessage.ClickedQuiet())
						.children("Stop talking"),
				state._tag === "Asking" &&
					state.step._tag !== "Sending" &&
					Button(h, { size: "sm" })
						.on("click", CallMessage.ClickedQuiet())
						.children("Answer on the screen"),
				state._tag === "Over" &&
					Button(h, { size: "sm" }).on("click", CallMessage.ClickedAgain()).children("Try again"),
				Button(h, { size: "sm" })
					.ref(EndButton)
					.on("click", CallMessage.ClickedEnd())
					.children(state._tag === "Over" ? "Close" : "End call"),
			),
			said !== "" && h.p.attrs(sx(styles.words)).children(said),
			model.problem !== null && h.p.attrs(sx(styles.error)).children(model.problem),
			h.p.attrs(sx(styles.note)).children(CALL_NOTE),
		)
	},
})
