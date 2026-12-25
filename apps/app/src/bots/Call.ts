import * as stylex from "@stylexjs/stylex"
import { Effect, Schedule, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import type { FeedHeard, Turn } from "../CodeRun.ts"
import { BotVoicesOf } from "../Kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { canDictate, hear, saidAfter } from "../ui/uicontext/components/Dictation.ts"
import { canSpeak, speak } from "../ui/uicontext/components/Speaking.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { SendToBot } from "./Chat.ts"
import { saidOver, sentencesOf } from "./Talk.ts"
import { voiceOf } from "./Voice.ts"

// A call with a bot: its person speaks, the bot's answer is said aloud as it is written, and
// speaking over it stops it. It is the same conversation as typing in: what was said goes as a
// message and the answer is read from the page's own turns, so a call can do nothing typing can't.
// The browser hears and speaks; kira keeps no sound. A spoken word answers no approval: those wait
// on the screen, the microphone is let go of meanwhile, and the server refuses a spoken message then.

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

const CallState = UiSchema.TaggedEnum({
	/** nothing to say and nothing at work: the person's turn to speak */
	Listening: {},
	/** the bot works; `after` is how many messages the conversation had told of when one was last sent */
	Thinking: { after: Schema.Int },
	/** these words are being said, up to this sentence of the turn */
	Speaking: { words: Schema.String, upto: Schema.Int },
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

/** Of a turn that was spoken over, nothing more is said. */
const NO_MORE = Number.MAX_SAFE_INTEGER
/** As much of what the bot said as is kept to know its voice by. */
const ECHO_MOST = 2000
/** As long as nothing was sent, whatever the conversation has told of is news. */
const NOTHING_SENT = -1

/**
 * Where the call goes from here, read from where it stands and what the conversation now holds:
 * what the bot has said and was not read is said, then the call rests as the bot does. It stays as it
 * is while words are being said by either, and until a message that was sent is in the conversation.
 */
const onward = (props: CallProps, model: CallModel): CallModel => {
	const { state, read, words, passing } = model
	const { turn } = props
	if (
		state._tag === "Over" ||
		state._tag === "Speaking" ||
		words !== "" ||
		passing !== "" ||
		(state._tag === "Thinking" && props.heard <= state.after)
	) {
		return model
	}
	if (turn === null) {
		return { ...model, state: CallState.Listening() }
	}
	const at = read.turn === turn.id ? read : { turn: turn.id, sentences: 0 }
	const sentences = sentencesIn(turn)
	if (sentences.length > at.sentences) {
		const next = sentences.slice(at.sentences).join("\n")
		return {
			...model,
			read: at,
			state: CallState.Speaking({ words: next, upto: sentences.length }),
			echo: `${model.echo} ${next}`.slice(-ECHO_MOST),
		}
	}
	return {
		...model,
		read: at,
		state:
			turn.standing === "asking"
				? state._tag === "Held"
					? state
					: CallState.Held({ told: false })
				: turn.standing === "working"
					? CallState.Thinking({ after: NOTHING_SENT })
					: CallState.Listening(),
	}
}

/** A call as it begins: what the conversation already holds is not read out. */
const begun = (props: CallProps): CallModel =>
	onward(props, {
		state: CallState.Thinking({ after: NOTHING_SENT }),
		read: {
			turn: props.turn?.id ?? null,
			sentences: props.turn === null ? 0 : sentencesIn(props.turn).length,
		},
		words: "",
		passing: "",
		ear: 0,
		echo: "",
		problem: null,
	})

/**
 * The bot stopped speaking, this much of its turn done with. The microphone is opened afresh once it
 * has no more to say, so the end of its own voice is not heard as its person's.
 */
const quieted = (props: CallProps, model: CallModel, sentences: number): CallModel => {
	const next = onward(props, {
		...model,
		state: CallState.Thinking({ after: NOTHING_SENT }),
		read: { ...model.read, sentences },
	})
	return next.state._tag === "Speaking" ? next : { ...next, ear: next.ear + 1, echo: "" }
}

/** What the microphone heard: spoken over the bot, the words stop it and are its person's. */
const overheard = (model: CallModel, text: string, final: boolean): CallModel => {
	if (model.state._tag === "Held" || model.state._tag === "Over") {
		return model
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
		: {
				...told,
				state: CallState.Speaking({ words, upto: model.read.sentences }),
				echo: `${model.echo} ${words}`.slice(-ECHO_MOST),
			}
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
	/** what was being said is over, with why where the device could not say it */
	Said: { why: Schema.NullOr(Schema.String) },
	ClickedQuiet: {},
	/** the browser won't hear, with why */
	Stopped: { why: Schema.String },
	ClickedAgain: {},
	ClickedEnd: {},
})

const CallEvents = UiSchema.TaggedEnum({
	/** a message went from the call */
	Spoke: {},
	Ended: {},
})

const EndButton = Html.ref("BotCall.end", "button")

/** How long a person is quiet before what they said goes. */
const QUIET = "900 millis"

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
			return state.told
				? null
				: { words: `${name} is waiting for your answer. It is on your screen.`, of: [read.turn] }
		case "Listening":
		case "Thinking":
		case "Over":
			return null
	}
}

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
		case "Held":
			return `${name} is waiting for your answer, here on the screen.`
		case "Over":
			return state.why
	}
}

const CALL_NOTE = "Your browser turns what you say into words. kira keeps no sound."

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
	queries: { voices: { query: BotVoicesOf, args: () => ({}) } },
	// a call that was left is over: nobody's microphone is opened by Back or a reload
	restore: false,
}).make({
	init: ($) => begun($.props),
	onPropsChange: () => CallMessage.Moved(),
	subscriptions: ($) => {
		const { state, words, passing, ear } = $.model
		const saying = sayingOf($.model, $.props.name)
		const { voice, speed } = voiceOf($.queries.voices, $.props.bot)
		return [
			state._tag !== "Held" &&
				state._tag !== "Over" &&
				Subscription.make("call-ear", ear, () => hearing),
			saying !== null &&
				Subscription.make("call-voice", saying.of, () =>
					speak(saying.words, { voice, speed }).pipe(
						Stream.filter((said) => said._tag === "Ended"),
						Stream.map(({ why }) => CallMessage.Said({ why })),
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
		return CallMessage.match(message, {
			Moved: () => onward(props, model),
			Heard: ({ text, final }) => onward(props, overheard(model, text, final)),
			FellSilent: () => ({
				...model,
				words: saidAfter(model.words, model.passing),
				passing: "",
			}),
			Paused: () =>
				model.words === ""
					? model
					: $.set({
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
							),
			Sent: ({ error }) => (error === null ? model : notSent(model, error)),
			Said: ({ why }) => {
				const told = why === null ? model : { ...model, problem: why }
				return told.state._tag === "Speaking"
					? quieted(props, told, told.state.upto)
					: told.state._tag === "Held"
						? { ...told, state: CallState.Held({ told: true }) }
						: told
			},
			// the button pressed goes away: the one beside it takes the keyboard
			ClickedQuiet: () =>
				model.state._tag === "Speaking"
					? $.set(quieted(props, model, NO_MORE)).run(
							HtmlCommand.focus(EndButton, () => Component.noop),
						)
					: model,
			Stopped: ({ why }) => ({
				...model,
				state: CallState.Over({ why }),
				words: "",
				passing: "",
			}),
			ClickedAgain: () => begun(props),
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
