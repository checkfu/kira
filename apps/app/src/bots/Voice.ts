import type { BotVoice } from "@kira/board/HostedBots"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BotVoicesOf, SetBotVoice, settledAs } from "../Kira.ts"
import { failed, part as settings, row, wideRow } from "../settings/parts.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Select } from "../ui/uicontext/components/FormControls.ts"
import { canSpeak, deviceVoices, speak } from "../ui/uicontext/components/Speaking.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { font } from "../ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "../StillOpen.ts"

// How a person hears a bot: which of their device's voices reads its answers, how fast, and whether
// each is read as it is finished. Theirs alone, for this bot.

/** What was chosen for a bot, or how one is heard until something is. */
export const voiceOf = (
	voices: AsyncResult.AsyncResult<ReadonlyArray<BotVoice>, unknown>,
	bot: string | undefined,
): Omit<BotVoice, "bot"> =>
	Option.getOrUndefined(stillOpen(voices))?.find((each) => each.bot === bot) ?? {
		voice: null,
		speed: 1,
		aloud: false,
	}

const styles = stylex.create({
	section: { marginBlockStart: 24 },
	title: { margin: 0, marginBlockEnd: 8, fontSize: font.base, fontWeight: 600 },
	picks: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 },
	voice: { inlineSize: { default: 220, "@media (max-width: 639px)": "100%" }, flexShrink: 0 },
	speed: { inlineSize: 120, flexShrink: 0 },
})

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2]

const DeviceVoice = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	language: Schema.String,
	online: Schema.Boolean,
	usual: Schema.Boolean,
})

const VoiceMessage = UiSchema.TaggedEnum({
	HeardVoices: { voices: Schema.Array(DeviceVoice) },
	PickedVoice: { voice: Schema.NullOr(Schema.String) },
	PickedSpeed: { speed: Schema.Finite },
	ToggledAloud: { on: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
	ToggledSample: {},
	EndedSample: { why: Schema.NullOr(Schema.String) },
})

export const VoiceSettings = Html.component({
	name: "VoiceSettings",
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({
		/** the device's voices, once it has told them */
		device: Schema.Array(DeviceVoice),
		/** what was just chosen, on its way to the board */
		choosing: Schema.NullOr(
			Schema.Struct({
				voice: Schema.NullOr(Schema.String),
				speed: Schema.Finite,
				aloud: Schema.Boolean,
			}),
		),
		sampling: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: VoiceMessage,
	queries: { voices: { query: BotVoicesOf, args: () => ({}) } },
}).make({
	init: () => ({ device: [], choosing: null, sampling: false, error: null }),
	subscriptions: ($) => {
		const { voice, speed } = $.model.choosing ?? voiceOf($.queries.voices, $.props.bot)
		const words = `Hello, I am ${$.props.name}. This is how I sound.`
		return [
			Subscription.make("device-voices", null, () =>
				deviceVoices.pipe(Stream.map((voices) => VoiceMessage.HeardVoices({ voices }))),
			),
			// another voice or speed picked while it speaks begins it again
			$.model.sampling &&
				Subscription.make("voice-sample", `${voice ?? ""} ${speed}`, () =>
					speak(words, { voice, speed }).pipe(
						Stream.filter((said) => said._tag === "Ended"),
						Stream.map(({ why }) => VoiceMessage.EndedSample({ why })),
					),
				),
		]
	},
	update: ($, message) => {
		const now = $.model.choosing ?? voiceOf($.queries.voices, $.props.bot)
		const choose = (change: Partial<typeof now>) => {
			const next = { ...now, ...change }
			return $.evolve({ choosing: next, error: null }).run(
				SetBotVoice.make({ bot: $.props.bot, ...next }).pipe(
					settledAs((reason) => VoiceMessage.Settled({ reason })),
				),
			)
		}
		return VoiceMessage.match(message, {
			HeardVoices: ({ voices }) => $.evolve({ device: voices }),
			PickedVoice: ({ voice }) => choose({ voice }),
			PickedSpeed: ({ speed }) => choose({ speed }),
			ToggledAloud: ({ on }) => choose({ aloud: on }),
			Settled: ({ reason }) => $.evolve({ choosing: null, error: reason }),
			ToggledSample: () => $.evolve({ sampling: !$.model.sampling, error: null }),
			EndedSample: ({ why }) => $.evolve({ sampling: false, error: why }),
		})
	},
	view: (h, model) => {
		if (!canSpeak()) {
			return h.div.children()
		}
		const { voice, speed, aloud } = model.choosing ?? voiceOf(h.queries.voices, h.props.bot)
		const missing =
			voice !== null && model.device.length > 0 && !model.device.some((each) => each.id === voice)
		const heard = model.device.find((each) =>
			voice === null || missing ? each.usual : each.id === voice,
		)
		const whose =
			heard?.online === true
				? "This voice is made online: the words it reads are sent to its maker. Only you hear it."
				: "One of this device's voices. Only you hear it."
		const hint = (words: string) =>
			h.span.attrs(sx(settings.hint, settings.hintWrap)).children(words)
		return h.section.attrs({ "aria-label": "Voice", ...sx(styles.section) }).children(
			h.h2.attrs(sx(styles.title)).children("Voice"),
			h.div.attrs(sx(settings.card, settings.afterHeading)).children(
				wideRow(
					h,
					"Reads answers in",
					hint(
						missing ? `The voice you chose isn't on this device. It uses its own. ${whose}` : whose,
					),
					Select(h, { size: "sm", style: styles.voice })
						.attrs({ "aria-label": "Voice" })
						.value(voice ?? "")
						.on("change", ({ value }) =>
							VoiceMessage.PickedVoice({ voice: value === "" ? null : value }),
						)
						.children(
							h.option
								.key("")
								.attrs({ value: "", selected: voice === null ? "" : undefined })
								.children("The device's own"),
							missing &&
								h.option
									.key(voice)
									.attrs({ value: voice, selected: "" })
									.children("Not on this device"),
							model.device.map((each) =>
								h.option
									.key(each.id)
									.attrs({ value: each.id, selected: each.id === voice ? "" : undefined })
									.children(`${each.name} (${each.language}${each.online ? ", online" : ""})`),
							),
						),
				),
				row(
					h,
					"Speed",
					null,
					h.div.attrs(sx(styles.picks)).children(
						Button(h, { size: "sm" })
							.on("click", VoiceMessage.ToggledSample())
							.children(model.sampling ? "Stop" : "Try it"),
						Select(h, { size: "sm", style: styles.speed })
							.attrs({ "aria-label": "Speed" })
							.value(String(speed))
							.on("change", ({ value }) => VoiceMessage.PickedSpeed({ speed: Number(value) }))
							.children(
								SPEEDS.map((each) =>
									h.option
										.key(String(each))
										.attrs({ value: String(each), selected: each === speed ? "" : undefined })
										.children(each === 1 ? "Normal" : `${each} times`),
								),
							),
					),
				),
				row(
					h,
					"Read answers aloud when they finish",
					hint("While their conversation is open on your screen."),
					Switch(h, {
						key: "aloud",
						checked: aloud,
						ariaLabel: "Read answers aloud when they finish",
						onToggle: (on) => VoiceMessage.ToggledAloud({ on }),
					}),
				),
			),
			failed(h, model.error),
		)
	},
})
