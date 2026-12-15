import type { HostedBot } from "@kira/board/HostedBots"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import {
	CreateAutomation,
	EditAutomation,
	failureText,
	GetMe,
	HostedBots,
	StartBotChat,
} from "./Kira.ts"
import {
	Kept,
	KEPT,
	leaveAsked,
	Leaving,
	SENT,
	STAYING,
	submitRow,
	typedWords,
	UnsavedText,
	unsavedGuard,
	unsavedKey,
	unsavedOf,
} from "./UnsavedText.ts"
import { BotFace } from "./bots/Face.ts"
import { AppRoute, botChatHref, botsYoursHref } from "./routes.ts"
import { Button, ButtonLabel } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { KeepDraft, keptDraftLayer } from "./ui/uicontext/components/KeptDraft.ts"
import { FormField, Select, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// An automation written in plain words: the person says what it should do, and one of their own
// bots that live in Kira drafts it in a chat, saving the draft through the door as any bot does.
// The draft comes back as a new version here, for the person to read, try and turn on: a bot never
// turns one on.

const styles = stylex.create({
	section: { display: "flex", flexDirection: "column", gap: space.sm },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	link: {
		color: color.fg,
		// a finger gets 44px around its words
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	// a control fills its line by default; in the submit row it is only as wide as its words
	picker: { inlineSize: "auto", maxInlineSize: "100%" },
	face: { flexShrink: 0 },
})

/** What a new automation is called until someone names it. */
export const UNTITLED = "Untitled automation"

/** The longest title taken from a person's words, before it is cut at a word. */
const TITLE_MOST = 60

/** A title from what the person asked for: their first line, without its full stop, cut at a word (one character past the most keeps a word that ends there). */
export const titleFrom = (words: string): string => {
	const line = (words.trim().split("\n")[0] ?? "").trim().replace(/[.!?:;,]+$/u, "")
	const cut =
		line.length <= TITLE_MOST ? line : `${line.slice(0, TITLE_MOST + 1).replace(/\s+\S*$/u, "")}…`
	return cut.charAt(0).toUpperCase() + cut.slice(1)
}

/** Where the draft stands: the bot drafting it, or the version it saved since it was asked. */
export const draftingWords = (bot: string, from: number, was: number): string =>
	was > from
		? `${bot} saved a draft: version ${was}. Read it, try it, then turn it on. `
		: `${bot} is drafting it. The draft shows here as a new version when it's saved. `

/** What the bot is asked: the person's words, and how to save what it drafts. */
export const draftAsk = (automation: {
	readonly id: string
	readonly title: string
	/** the newest version's number: 0 before the first */
	readonly was: number
	readonly words: string
	/** its title while that is the one made from the words, for the bot to name it in its place; null once a person named it */
	readonly named: string | null
}) =>
	[
		`Draft the automation "${automation.title}" (id ${automation.id}) from what I want it to do:`,
		"",
		automation.words.trim(),
		"",
		`Read AutomationSaveDraft with describe, and the automation with get, then save the whole definition as a new draft with was = ${automation.was}. If it's refused because a newer version was saved, read it again and save on top of that one.`,
		"A step sees nothing of the steps before it unless you pass it on: put {{nodes.<step id>.output}} in a later step's prompt for what that step gave back.",
		"Give it a budget in cents that a run can live within: a run that spends more is stopped, so 0 stops every run. About 25 cents for each agent step is plenty unless I said otherwise.",
		"Do anything in Kira, such as posting a message or changing an issue, in an agent step: you act in Kira. Tool steps call connected apps, which Kira doesn't hold yet. For a trigger on a change in Kira, say which change starts it (`when`), as AutomationSaveDraft describes. If what I asked for can't be said, tell me rather than leaving it out.",
		...(automation.named === null
			? []
			: [
					`Name it too, in 2 to 5 words that say what it does, such as "Weekly bug list": save the draft with name = { was: ${JSON.stringify(automation.named)}, to: "<its name>" }.`,
				]),
		"Don't turn it on: I read it and turn it on myself. Tell me in a few lines what you drafted and anything you couldn't.",
	].join("\n")

/** The person's bots that can draft one: made on the host, not paused, and allowed to change things. */
export const draftingBots = (bots: ReadonlyArray<HostedBot>) =>
	bots.filter((bot) => bot.state === "ready" && bot.mayWrite && !bot.paused)

/**
 * The bot that drafts it: the one picked; else the one the automation runs as, when it can draft;
 * else the first. Nothing keeps a person's last pick from one page to the next.
 */
const draftingBot = (
	bots: ReadonlyArray<HostedBot>,
	picked: string | null,
	runsAs: string | null | undefined,
) => bots.find((each) => each.id === picked) ?? bots.find((each) => each.id === runsAs) ?? bots[0]

/** What Discard let go of, until it is typed over, asked, or brought back with Undo. */
const LetGo = Schema.Union([Kept, Schema.TaggedStruct("Discarded", { text: Schema.String })])

const PlainWordsMessage = UiSchema.TaggedEnum({
	Typed: { value: Schema.String },
	/** words typed before a reload and not yet asked of a bot: the box's again */
	Restored: { text: Schema.String },
	/** Discard: the words go back to what the bot was last asked, or to nothing */
	Discarded: {},
	/** Undo, after Discard: the words it let go are the box's again */
	Undid: {},
	Picked: { bot: Schema.String },
	Clicked: {},
	Started: { chat: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	/** an automation not yet made, made by being asked for: its id, or why it wasn't */
	Made: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	/** made from the words and its chat started: the words kept for a new one are let go */
	LetGoOf: { made: Schema.String, chat: Schema.String },
	/** a move away while words are typed and not asked of a bot: asked about first */
	Leaving: { attempt: Router.Attempt },
	KeptEditing: {},
	Left: {},
})

/**
 * The words against what a bot was last asked. Asked of a bot, they are sent: nothing asks about
 * them while they are on their way, nor about the page they open once a chat drafts them.
 */
const unsavedHere = (model: {
	readonly words: string
	readonly drafted: string | null
	readonly asked: Asked
}) => unsavedOf(model.drafted ?? "", isBusy(model.asked) ? SENT : typedWords(model.words))

/** Opens one made here: its page, where the draft shows once saved, says the bot is at work in this chat. */
const openDrafting = (made: string, chat: string) =>
	Router.push(
		AppRoute,
		AppRoute.Automation({ params: { id: made }, search: { drafting: chat } }),
	).pipe(Command.asNoop)

const PlainWordsShown = Html.component({
	name: "PlainWordsDraft",
	/** `id` is null for one not made yet: asking a bot to draft it makes it, named from the words */
	props: Schema.Struct({
		id: Schema.NullOr(Schema.String),
		title: Schema.String,
		was: Schema.Int,
		/** the bot its newest version runs as: the one that drafts the next, unless another is picked */
		runsAs: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	model: Schema.Struct({
		words: Schema.String,
		/** the bot picked; null for the first one */
		bot: Schema.NullOr(Schema.String),
		/** starting the chat: on its way, or why it did not start */
		asked: Asked,
		/** the chat drafting it, once started */
		chat: Schema.NullOr(Schema.String),
		/** the newest version when the bot was asked: a newer one is its draft */
		from: Schema.NullOr(Schema.Int),
		/** the title to give an untitled one once its chat starts: from the person's words */
		naming: Schema.NullOr(Schema.String),
		/** one made here by asking for it: its page is opened once its chat starts */
		made: Schema.NullOr(Schema.String),
		/** the words a bot was last asked to draft from: what the box holds beyond them is not used yet */
		drafted: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** a move away asked about while the words are not asked of a bot */
		leaving: Leaving.pipe(Schema.withDecodingDefaultKey(Effect.succeed(STAYING))),
		/** what Discard let go of, for Undo */
		letGo: LetGo.pipe(Schema.withDecodingDefaultKey(Effect.succeed(KEPT))),
	}),
	message: PlainWordsMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		// who is typing: the words are kept for them alone until a bot is asked
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({
		words: "",
		bot: null,
		asked: IDLE,
		chat: null,
		from: null,
		naming: null,
		made: null,
		drafted: null,
		leaving: STAYING,
		letGo: KEPT,
	}),
	subscriptions: ($) =>
		unsavedGuard(
			`plain-words:${$.props.id ?? "new"}`,
			unsavedHere($.model),
			$.model.leaving,
			(attempt) => PlainWordsMessage.Leaving({ attempt }),
		),
	update: ($, message) => {
		/** Asks the bot to draft one just made here, from the words, as its first version. */
		const draftNew = (id: string) => {
			const bot = draftingBot(
				draftingBots(Option.getOrElse(AsyncResult.value($.queries.bots), () => [])),
				$.model.bot,
				$.props.runsAs,
			)
			if (bot === undefined) {
				return $.evolve({ asked: ended("No bot can draft it now."), made: id })
			}
			return $.evolve({ asked: BUSY, made: id, from: 0 }).run(
				StartBotChat.make({
					bot: bot.id,
					text: draftAsk({
						id,
						title: titleFrom($.model.words),
						was: 0,
						words: $.model.words,
						named: titleFrom($.model.words),
					}),
				}).pipe(
					Command.match({
						onSuccess: (chat) => PlainWordsMessage.Started({ chat: chat.id, error: null }),
						onFailure: (failure) =>
							PlainWordsMessage.Started({ chat: null, error: failureText(failure) }),
					}),
				),
			)
		}
		return PlainWordsMessage.match(message, {
			Typed: ({ value }) => $.evolve({ words: value, letGo: KEPT }),
			Restored: ({ text }) => $.evolve({ words: text, letGo: KEPT }),
			Discarded: () =>
				$.evolve({
					words: $.model.drafted ?? "",
					letGo: { _tag: "Discarded", text: $.model.words },
				}),
			Undid: () =>
				$.model.letGo._tag === "Discarded"
					? $.evolve({ words: $.model.letGo.text, letGo: KEPT })
					: $.model,
			Picked: ({ bot }) => $.evolve({ bot }),
			Clicked: () => {
				const bot = draftingBot(
					draftingBots(Option.getOrElse(AsyncResult.value($.queries.bots), () => [])),
					$.model.bot,
					$.props.runsAs,
				)
				if (bot === undefined || $.model.words.trim() === "" || isBusy($.model.asked)) {
					return $.model
				}
				if ($.model.made !== null) {
					// made here before, and its chat didn't start: asked again, of the same one
					return draftNew($.model.made)
				}
				if ($.props.id === null) {
					// nothing is made until it's asked for: made now, named from the words
					return $.evolve({ asked: BUSY }).run(
						CreateAutomation.make({ automation: { title: titleFrom($.model.words) } }).pipe(
							Command.match({
								onSuccess: (made) => PlainWordsMessage.Made({ id: made.id, error: null }),
								onFailure: (failure) =>
									PlainWordsMessage.Made({ id: null, error: failureText(failure) }),
							}),
						),
					)
				}
				const fromWords = titleFrom($.model.words)
				return $.evolve({
					asked: BUSY,
					from: $.props.was,
					naming: $.props.title === UNTITLED ? fromWords : null,
				}).run(
					StartBotChat.make({
						bot: bot.id,
						text: draftAsk({
							id: $.props.id,
							title: $.props.title,
							was: $.props.was,
							words: $.model.words,
							// untitled, it is named from the words as its chat starts, and the bot names it from there
							named: $.props.title === UNTITLED || $.props.title === fromWords ? fromWords : null,
						}),
					}).pipe(
						Command.match({
							onSuccess: (chat) => PlainWordsMessage.Started({ chat: chat.id, error: null }),
							onFailure: (failure) =>
								PlainWordsMessage.Started({ chat: null, error: failureText(failure) }),
						}),
					),
				)
			},
			Made: ({ id, error }) => (id === null ? $.evolve({ asked: ended(error) }) : draftNew(id)),
			LetGoOf: ({ made, chat }) => $.run(openDrafting(made, chat)),
			Started: ({ chat, error }) => {
				const made = $.model.made
				if (made !== null) {
					// not asked: the words stay in the box, unsaved, with why beside them
					if (chat === null) {
						return $.evolve({ asked: ended(error) })
					}
					// made here: the words are let go only now the ask is taken, before its page opens (this
					// one goes, and with it the box that would let them go), so the next new one opens empty
					const key = unsavedKey($.queries.me, "plain-words:new")
					const drafted = $.evolve({ asked: IDLE, chat, drafted: $.model.words })
					return drafted.run(
						key === null
							? openDrafting(made, chat)
							: KeepDraft.make({ key, text: "" }).pipe(
									Command.as(PlainWordsMessage.LetGoOf({ made, chat })),
								),
					)
				}
				if (chat === null) {
					return $.evolve({ asked: ended(error), naming: null })
				}
				// what was asked stays in the box, beside the chat drafting it
				const started = $.evolve({ asked: IDLE, chat, naming: null, drafted: $.model.words })
				const naming = $.model.naming
				// named once its chat has started; if someone named it meanwhile, theirs stands
				return naming === null || naming === "" || $.props.id === null
					? started
					: started.run(
							EditAutomation.make({
								id: $.props.id,
								field: "title",
								was: UNTITLED,
								to: naming,
							}).pipe(
								Command.match({
									onSuccess: () => Component.noop,
									onFailure: () => Component.noop,
								}),
							),
						)
			},
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked($.model.leaving)
				return left === null ? $.model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
		})
	},
	view: (h, model) => {
		const failed = failureOf(model.asked)
		const unsaved = unsavedHere(model)
		const bots = draftingBots(Option.getOrElse(AsyncResult.value(h.queries.bots), () => []))
		const bot = draftingBot(bots, model.bot, h.props.runsAs)
		// the heading names its field; with no bot to draft it there is no field, so no heading either
		return h.section.attrs(sx(styles.section)).children(
			bots.length === 0
				? h.p
						.attrs(sx(styles.note))
						.children(
							"One of your own bots can draft it from what you say: make one that may change things in ",
							h.a.attrs({ href: botsYoursHref(), ...sx(styles.link) }).children("Bots"),
							".",
						)
				: [
						FormField(h, { id: "plain-words", label: "Write it in plain words" }, (attrs) =>
							Textarea(h)
								.attrs({
									...attrs,
									rows: "4",
									placeholder:
										"Every weekday at 9, post yesterday's new issues to the team's channel.",
								})
								.value(model.words)
								.on("input", ({ value }) => PlainWordsMessage.Typed({ value })),
						),
						// the one row every form's submit stands in: Draft it first, and nothing typing
						// brings (Not saved yet, Discard) comes before it
						submitRow(h, {
							before: [
								// the bot that drafts it, by its face, beside the choice of it: thinking while asked
								bot !== undefined &&
									BotFace(h, {
										bot,
										size: "sm",
										state: isBusy(model.asked) ? "thinking" : "idle",
										style: styles.face,
									}),
								bots.length > 1 &&
									// as wide as its names, so the face, it and Draft it share one line
									Select(h, { size: "sm", style: styles.picker })
										.attrs({ "aria-label": "Bot that drafts it" })
										.on("change", ({ value }) => PlainWordsMessage.Picked({ bot: value }))
										.children(
											bots.map((each) =>
												h.option
													.key(each.id)
													.attrs({ value: each.id, selected: each.id === bot?.id ? "" : undefined })
													.children(each.name),
											),
										),
								// typed and not asked of a bot: kept for a reload, asked about before leaving
								UnsavedText(h, {
									key: "unsaved:plain-words",
									props: {
										draftKey: unsavedKey(h.queries.me, `plain-words:${h.props.id ?? "new"}`),
										saved: model.drafted ?? "",
										typed: model.words,
										leaving: model.leaving,
									},
									onEmit: {
										Restored: ({ text }) => PlainWordsMessage.Restored({ text }),
										KeptEditing: () => PlainWordsMessage.KeptEditing(),
										Left: () => PlainWordsMessage.Left(),
									},
								}),
							],
							// while the ask is on its way it says so, in its place; another press sends nothing
							submit: Button(h, { size: "sm" })
								.attrs({
									disabled: !isBusy(model.asked) && model.words.trim() === "" ? "" : undefined,
									"aria-busy": isBusy(model.asked) ? "true" : undefined,
								})
								.on("click", PlainWordsMessage.Clicked())
								.children(
									ButtonLabel(
										h,
										isBusy(model.asked),
										`Draft it with ${bot?.name ?? "your bot"}`,
										`Asking ${bot?.name ?? "your bot"}…`,
									),
								),
							unsaved,
							letGo: model.letGo,
							discard: PlainWordsMessage.Discarded(),
							undo: PlainWordsMessage.Undid(),
						}),
					],
			model.chat !== null &&
				h.p
					.attrs(sx(styles.note))
					.children(
						draftingWords(bot?.name ?? "Your bot", model.from ?? h.props.was, h.props.was),
						h.a
							.attrs({ href: botChatHref(model.chat), ...sx(styles.link) })
							.children("Open the chat"),
					),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})

/** The plain-words box, with where its words are kept: let go here once one is made from them. */
export const PlainWordsDraft = PlainWordsShown.pipe(Component.provide(keptDraftLayer))
