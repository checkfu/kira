import { asksList } from "../AsksRoom.ts"
import { SecretValue } from "@kira/board/SecretRefs"
import type { SecretAskShown } from "@kira/board/SecretAsks"
import * as stylex from "@stylexjs/stylex"
import { Option, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "../Asked.ts"
import { ConnectionOffersOf, DeclineAsked, failureText, GiveAsked, SecretAsksOf } from "../Kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { guarded, PressGuard } from "../ui/uicontext/components/PressGuard.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "../StillOpen.ts"

// What a bot has asked its person for, as a card in the bot's chat: a secret, such as the key to a
// service. The card says in plain words where it would be sent and how, and why the bot asks; the
// person types the value in its own field, which this component keeps in no state: it goes to the
// server by the ask's id and is kept as the ask named it. The bot is told in the chat when it is
// saved or declined, and never sees the value.

const styles = stylex.create({
	list: {
		display: "flex",
		flexDirection: "column-reverse",
		gap: space.sm,
		margin: 0,
		marginBlockEnd: space.sm,
		padding: 0,
		listStyle: "none",
	},
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.md,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	title: { margin: 0, fontSize: font.base, fontWeight: 600 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
})

/** Where a secret would go and how, in plain words: the address, the header, and what the header holds. */
export const wherewords = (ask: Pick<SecretAskShown, "site" | "header" | "before">): string =>
	`It would be sent to ${ask.site} (and everything under it), in the ${ask.header} header${
		ask.before.trim() === "" ? "" : `, after "${ask.before.trim()}"`
	}, with nothing else.`

/** The same of one that is to be the bot's own: whose it is, who may have it, and from when. */
export const ownWords = (
	bot: string,
	ask: Pick<SecretAskShown, "name" | "site" | "header" | "before">,
): string =>
	`${bot}'s commands would use it. It would be sent to any address on ${new URL(ask.site).host} and nowhere else, in the ${ask.header} header${
		ask.before.trim() === "" ? "" : `, after "${ask.before.trim()}"`
	}. ${bot} never reads it. It works in your conversations begun after you save it: reset this one to use it here. While ${bot} has a secret it asks before each command, unless it is set to Trust it. It replaces a secret ${bot} already has called ${ask.name}. You can take it away on ${bot}'s page.`

/** What the bot is told in its chat once its person has saved it. */
export const savedWords = ({ name, own }: Pick<SecretAskShown, "name" | "own">): string =>
	own
		? `I saved ${name} as a secret of your own. You can't read it, and this conversation doesn't have it: your commands do in conversations begun from now on.`
		: `I saved ${name}. You can't read it: name it as {{secrets.${name}}} in a header of an automation's web step.`

/** What the bot is told once its person has said no. */
const declinedWords = (name: string): string =>
	`I said no to giving you ${name}. Go another way, or ask me what I'd rather.`

const SecretAsksMessage = UiSchema.TaggedEnum({
	/** a value was typed in a card's form, which holds it: what was wrong with it is taken down */
	Typed: {},
	Submitted: {
		ask: Schema.String,
		fields: Schema.Redacted(Schema.Record(Schema.String, Schema.String)),
	},
	Declined: { ask: Schema.String },
	Settled: {
		ask: Schema.String,
		error: Schema.NullOr(Schema.String),
		tell: Schema.NullOr(Schema.String),
	},
})

const SecretAsksEvents = UiSchema.TaggedEnum({
	/** an ask was saved or declined: what its bot should be told, for the chat to say to it */
	Answered: { tell: Schema.String },
})

export const SecretAskCards = Html.component({
	name: "SecretAskCards",
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	// the ask that is being answered, so no other card is
	model: Schema.Struct({ asked: Asked, on: Schema.NullOr(Schema.String) }),
	message: SecretAsksMessage,
	events: SecretAsksEvents,
	// a value being typed is the form's alone, and nothing of it is kept for Back or a reload
	restore: false,
	queries: {
		asks: { query: SecretAsksOf, args: ({ props }) => ({ bot: props.bot }) },
		// the cards under these in the chat: one that comes or goes moves them
		offers: { query: ConnectionOffersOf, args: ({ props }) => ({ bot: props.bot }) },
	},
}).make({
	init: () => ({ asked: IDLE, on: null }),
	update: ($, message) => {
		const asks = Option.getOrElse(
			stillOpen($.queries.asks),
			(): ReadonlyArray<SecretAskShown> => [],
		)
		return SecretAsksMessage.match(message, {
			Typed: () => $.evolve({ asked: withoutFailure }),
			Submitted: ({ ask, fields }) => {
				const found = asks.find((each) => each.id === ask)
				if (found === undefined || isBusy($.model.asked)) {
					return $.model
				}
				const value = (Redacted.value(fields)["secret-value"] ?? "").trim()
				if (!Schema.is(SecretValue)(value)) {
					return $.evolve({
						on: ask,
						asked: ended("Its value is 8 characters or more, with no spaces."),
					})
				}
				return $.evolve({ on: ask, asked: BUSY }).run(
					GiveAsked.make({ id: ask, bot: $.props.bot, value: Redacted.make(value) }).pipe(
						Command.map(({ error }) =>
							SecretAsksMessage.Settled({
								ask,
								error,
								tell: error === null ? savedWords(found) : null,
							}),
						),
					),
				)
			},
			Declined: ({ ask }) => {
				const found = asks.find((each) => each.id === ask)
				if (found === undefined || isBusy($.model.asked)) {
					return $.model
				}
				return $.evolve({ on: ask, asked: BUSY }).run(
					DeclineAsked.make({ id: ask, bot: $.props.bot }).pipe(
						Command.match({
							onSuccess: () =>
								SecretAsksMessage.Settled({ ask, error: null, tell: declinedWords(found.name) }),
							onFailure: (failure: Parameters<typeof failureText>[0]) =>
								SecretAsksMessage.Settled({ ask, error: failureText(failure), tell: null }),
						}),
					),
				)
			},
			// refused, its form stays as it was typed; answered, the bot hears of it in the chat
			Settled: ({ error, tell }) => {
				const next = $.evolve({ asked: ended(error), on: error === null ? null : $.model.on })
				return tell === null ? next : next.emit(SecretAsksEvents.Answered({ tell }))
			},
		})
	},
	view: (h, model) => {
		const asks = Option.getOrElse(
			stillOpen(h.queries.asks),
			(): ReadonlyArray<SecretAskShown> => [],
		)
		if (asks.length === 0) {
			return h.div
		}
		const busy = isBusy(model.asked)
		const among = [
			...asks,
			...Option.getOrElse(
				stillOpen(h.queries.offers),
				(): ReadonlyArray<{ readonly id: string }> => [],
			),
		]
			.map(({ id }) => id)
			.join(" ")
		return h.ul
			.attrs({ "aria-label": "Secrets asked for", ...asksList, ...sx(styles.list) })
			.children(
				asks.map((ask) =>
					h.li
						.key(ask.id)
						.attrs(sx(styles.card))
						.children(
							h.p.attrs(sx(styles.title)).children(`${h.props.name} asks for ${ask.name}`),
							h.p.attrs(sx(styles.note)).children(`${h.props.name} says: ${ask.why}`),
							h.p
								.attrs(sx(styles.note))
								.children(ask.own ? ownWords(h.props.name, ask) : wherewords(ask)),
							// kira's own words, from the connection it holds: not the bot's
							ask.connection !== null &&
								h.p
									.attrs(sx(styles.note))
									.children(
										`This is the key to your connection to ${URL.canParse(ask.site) ? new URL(ask.site).hostname : ask.site}: it goes into ${h.props.name}'s own vault for that address, and the address is the connection's, not ${h.props.name}'s to say.`,
									),
							ask.outside &&
								InlineNotice(h, {
									tone: "warning",
									text: `${h.props.name} had read words from outside this chat when it asked. Give it only if you know the service.`,
								}),
							h.form
								.attrs({ "aria-label": `Give ${ask.name}`, ...sx(styles.card) })
								.on("submit", ({ fields }) =>
									SecretAsksMessage.Submitted({ ask: ask.id, fields: Redacted.make(fields) }),
								)
								.children(
									FormField(
										h,
										{ id: `secret-value-${ask.id}`, label: `Value of ${ask.name}` },
										(attrs) =>
											Input(h, { size: "sm" })
												.attrs({
													...attrs,
													type: "password",
													name: "secret-value",
													autocomplete: "off",
													spellcheck: "false",
												})
												.on("input", SecretAsksMessage.Typed()),
									),
									model.on === ask.id &&
										failureOf(model.asked) !== null &&
										InlineNotice(h, { tone: "danger", text: failureOf(model.asked) ?? "" }),
									h.div.attrs(sx(styles.row, guarded)).children(
										Button(h, { size: "sm", tone: "primary", type: "submit" })
											.attrs({ disabled: busy ? "" : undefined })
											.children(busy && model.on === ask.id ? "Saving…" : "Save"),
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({ disabled: busy ? "" : undefined })
											.on("click", SecretAsksMessage.Declined({ ask: ask.id }))
											.children("Decline"),
										PressGuard(h, among),
									),
								),
						),
				),
			)
	},
})
