import type { BotVoice } from "@kira/board/HostedBots"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { Component, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { BotChatGet, BotVoicesOf } from "../Kira.ts"
import { voiceOf } from "./Voice.ts"
import { canSpeak, hold, Manner, speak } from "../ui/uicontext/components/Speaking.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { footerAction } from "../ui/uicontext/components/TurnFooter.ts"
import { spokenAnswer } from "./Spoken.ts"
import { stillOpen } from "../StillOpen.ts"

const styles = stylex.create({
	root: {
		display: { default: "inline-flex", ":empty": "none" },
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.sm,
	},
	note: { fontSize: font.xs, color: color.muted },
	error: { fontSize: font.xs, color: color.danger },
})

const OTHER_VOICE = "The voice you chose isn't on this device. It uses its own."

const Speech = UiSchema.TaggedEnum({
	Silent: {},
	/** in the voice that was chosen as it began */
	Speaking: { manner: Manner },
	Paused: { manner: Manner },
})

const ListenMessage = UiSchema.TaggedEnum({
	Started: {},
	/** the answer was finished while its conversation was open */
	Finished: {},
	Paused: {},
	Resumed: {},
	Stopped: {},
	/** it was read to its end, or something else took its place */
	Ended: { why: Schema.NullOr(Schema.String) },
	UsedOtherVoice: {},
})

const ListenButton = Html.ref("Listen.button", "button")

/** How the bot of the conversation is heard. */
const chosenVoice = (queries: {
	readonly chat: AsyncResult.AsyncResult<{ readonly bot: string }, unknown>
	readonly voices: AsyncResult.AsyncResult<ReadonlyArray<BotVoice>, unknown>
}) => voiceOf(queries.voices, Option.getOrUndefined(stillOpen(queries.chat))?.bot)

/**
 * Reads one answer aloud, with the voice its person chose for the bot. Nothing where the browser
 * can't speak. It is there from the turn's start, so an answer that finishes under its reader's eyes
 * can be read by itself; one that was finished when the page opened never is.
 */
export const Listen = Html.component({
	name: "Listen",
	props: Schema.Struct({
		chat: Schema.String,
		/** the answer in Markdown, or null until it is finished */
		answer: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({
		speech: Speech,
		note: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: ListenMessage,
	queries: {
		chat: { query: BotChatGet, args: ({ props }) => ({ id: props.chat }) },
		voices: { query: BotVoicesOf, args: () => ({}) },
	},
}).make({
	init: () => ({ speech: Speech.Silent(), note: null, error: null }),
	onPropsChange: (props, previous) =>
		props.answer !== null && previous.answer === null ? ListenMessage.Finished() : undefined,
	subscriptions: ($) => {
		const { speech } = $.model
		const answer = $.props.answer
		return [
			speech._tag !== "Silent" &&
				answer !== null &&
				Subscription.make("listen", "on", () =>
					speak(spokenAnswer(answer), speech.manner).pipe(
						Stream.map((said) =>
							said._tag === "OtherVoice"
								? ListenMessage.UsedOtherVoice()
								: ListenMessage.Ended({ why: said.why }),
						),
					),
				),
			speech._tag === "Paused" && Subscription.make("listen-held", "on", () => hold),
		]
	},
	update: ($, message) => {
		const chosen = chosenVoice($.queries)
		const begun = () => $.evolve({ speech: Speech.Speaking({ manner: chosen }), error: null })
		return ListenMessage.match(message, {
			Started: begun,
			Finished: () => (chosen.aloud && canSpeak() ? begun() : $.model),
			Paused: () =>
				$.model.speech._tag === "Speaking"
					? $.evolve({ speech: Speech.Paused({ manner: $.model.speech.manner }) })
					: $.model,
			Resumed: () =>
				$.model.speech._tag === "Paused"
					? $.evolve({ speech: Speech.Speaking({ manner: $.model.speech.manner }) })
					: $.model,
			// the button pressed goes away: the one that is left takes the keyboard
			Stopped: () =>
				$.evolve({ speech: Speech.Silent() }).run(
					HtmlCommand.focus(ListenButton, () => Component.noop),
				),
			Ended: ({ why }) => $.evolve({ speech: Speech.Silent(), error: why }),
			UsedOtherVoice: () => $.evolve({ note: OTHER_VOICE }),
		})
	},
	view: (h, { speech, note, error }) => {
		const { answer } = h.props
		if (answer === null || !canSpeak() || spokenAnswer(answer) === "") {
			return h.span.attrs(sx(styles.root)).children()
		}
		const main = {
			Silent: { icon: "speaker", label: "Listen", pressed: ListenMessage.Started() },
			Speaking: { icon: "pause", label: "Pause", pressed: ListenMessage.Paused() },
			Paused: { icon: "speaker", label: "Go on listening", pressed: ListenMessage.Resumed() },
		} as const
		const { icon, label, pressed } = main[speech._tag]
		return h.span.attrs(sx(styles.root)).children(
			// one button through all of it, so it keeps the keyboard as it changes
			footerAction(h, icon, label, pressed).key("listen").ref(ListenButton),
			speech._tag !== "Silent" &&
				footerAction(h, "square", "Stop listening", ListenMessage.Stopped()),
			note !== null && h.span.attrs({ role: "status", ...sx(styles.note) }).children(note),
			error !== null && h.span.attrs({ role: "alert", ...sx(styles.error) }).children(error),
		)
	},
})
