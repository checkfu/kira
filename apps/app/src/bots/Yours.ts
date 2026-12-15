import { NO_HOST } from "@kira/board/CodeSessions"
import type { HostedBot } from "@kira/board/HostedBots"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { BOT_INSTRUCTIONS_MOST } from "@kira/board/HostedBots"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { modelChoices } from "../Code.ts"
import { CodeModels } from "../CodeRun.ts"
import { BotChatsMine, failureText, GetMe, HostedBots, MakeHostedBot, readFailed } from "../Kira.ts"
import {
	discardedUndo,
	Kept,
	KEPT,
	leaveAsked,
	Leaving,
	CLEAN,
	notSavedYet,
	STAYING,
	UnsavedText,
	unsavedGuard,
	unsavedKey,
} from "../UnsavedText.ts"
import type { Unsaved } from "../UnsavedText.ts"
import type { Failure } from "../kira/Client.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { AppRoute, botChatHref, hostedBotHref } from "../routes.ts"
import { FrameIcon, Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { FormField, Input, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { KeepDraft, keptDraftLayer } from "../ui/uicontext/components/KeptDraft.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { PersonaAvatar } from "../ui/uicontext/components/Persona.ts"
import { nowOf, nowSource } from "../Now.ts"
import { botDoing } from "./Doing.ts"
import { BotFace, FACES, faceMark, faceWords } from "./Face.ts"
import { AS_YOU_MEANS, part, HOST_UNREACHABLE_BOTS, ModelPicker } from "./parts.ts"
import { Templates } from "./Templates.ts"

// The bots that live in Kira that a person made: each one theirs alone, run on the agents' host,
// with Kira's tools to act for them. Making one is a name, a mark and what it should do.

/** What a person sees of how their bot stands. */
export const standingOf = (bot: HostedBot) =>
	bot.state === "failed"
		? "Couldn't be made"
		: bot.state === "making"
			? "Being made…"
			: bot.paused
				? "Paused"
				: bot.behind
					? "Updating…"
					: "Ready"

/** The faces to choose from, each as a bot's stored mark keeps it. */
const MARKS = FACES.map(faceMark)

const YoursMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	TypedName: { value: Schema.String },
	/** what it should do, typed before a reload and not used: the dialog's again */
	RestoredInstructions: { text: Schema.String },
	PickedMark: { value: Schema.String },
	TypedInstructions: { value: Schema.String },
	PickedModel: { value: Schema.String },
	/** More: what it should do and its model, both optional, shown or put away */
	ToggledMore: {},
	ClickedMake: {},
	Made: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	/** made: what it should do, kept for a new one, is let go before its page opens */
	LetGoOf: { made: Schema.String },
	Navigated: {},
	/** a move away while what it should do is typed and the bot not made: asked about first */
	Leaving: { attempt: Router.Attempt },
	KeptEditing: {},
	Left: {},
	/** Undo, after Discard: the dialog opens again as it was */
	UndidDiscard: {},
})

/** What Discard let go of: the dialog as it was, until another is begun or it is brought back with Undo. */
const LetGo = Schema.Union([
	Kept,
	Schema.TaggedStruct("Discarded", {
		name: Schema.String,
		mark: Schema.String,
		instructions: Schema.String,
		model: Schema.String,
	}),
])

const styles = stylex.create({
	// a line said under the form's fields
	said: { margin: 0 },
	// the page header's create action, as the issue list's "New issue" (IssuesPage.ts)
	newBot: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: font.base,
		fontWeight: 500,
		gap: 6,
	},
	fields: { display: "flex", flexDirection: "column", gap: 12 },
	marks: { display: "flex", flexWrap: "wrap", gap: 6 },
	// as a picker's choices: the picked one filled with the selected color, and the focus ring
	// kept for focus, not for which one is picked
	mark: {
		display: "grid",
		placeItems: "center",
		padding: 0,
		// a finger's target on touch
		inlineSize: 44,
		blockSize: 44,
		borderRadius: corner.control,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	markPicked: { backgroundColor: color.selected },
	avatar: { flexShrink: 0 },
})

/** A bot not yet begun: what the dialog starts from, and what Cancel goes back to. */
const BLANK = {
	name: "",
	mark: MARKS[0] ?? "",
	instructions: "",
	model: "",
	asked: IDLE,
}

/**
 * The open dialog against its blank: any field changed (a face picked as much as words typed) is
 * not saved yet, until it is sent with Make bot, whose move to the bot's page is the dialog's own
 * and asks nothing.
 */
const unsavedHere = (model: {
	readonly open: boolean
	readonly name: string
	readonly mark: string
	readonly instructions: string
	readonly model: string
	readonly asked: Asked
}): Unsaved =>
	model.open &&
	!isBusy(model.asked) &&
	(model.name !== BLANK.name ||
		model.mark !== BLANK.mark ||
		model.instructions !== BLANK.instructions ||
		model.model !== BLANK.model)
		? { _tag: "Dirty", typed: model.instructions }
		: CLEAN

/** Where what a new bot should do is kept for its person until the bot is made. */
const NEW_BOT_KEPT = "new-bot-instructions"

/** Opens a bot just made: its page. */
const openBot = (id: string) =>
	Router.push(AppRoute, AppRoute.HostedBot({ params: { id } })).pipe(
		Command.as(YoursMessage.Navigated()),
	)

/** What a bot's row says after its name: how it stands, and the first line of what it was told. */
const noteOf = (bot: HostedBot) =>
	`${standingOf(bot)}${bot.instructions === "" ? "" : ` · ${bot.instructions.split("\n")[0] ?? ""}`}`

/** A person's bots, and a dialog to make another, as the issue list's New issue. */
/** Where a bot opens: its conversation with the caller, once they have begun it, else its page. */
const conversationLink = (conversation: string | undefined, bot: string) =>
	conversation === undefined ? hostedBotHref(bot) : botChatHref(conversation)

const YoursShown = Html.component({
	name: "BotsYours",
	reads: { locale: localeSource, now: nowSource },
	model: Schema.Struct({
		/** the Make a bot dialog is open */
		open: Schema.Boolean,
		name: Schema.String,
		mark: Schema.String,
		instructions: Schema.String,
		/** "" is the host's first */
		model: Schema.String,
		/** More is open: what it should do and its model, which a bot is made without */
		more: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** making a bot: on its way, or why it was not made */
		asked: Asked,
		/** a move away asked about while what it should do is not used */
		leaving: Leaving,
		/** what Discard let go of, for Undo */
		letGo: LetGo.pipe(Schema.withDecodingDefaultKey(Effect.succeed(KEPT))),
	}),
	message: YoursMessage,
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		// every chat of the caller's: a bot opens on its conversation once there is one
		chats: { query: BotChatsMine, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
		// who is typing: what a new bot should do is kept for them alone until it is made
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ open: false, ...BLANK, more: false, leaving: STAYING, letGo: KEPT }),
	subscriptions: ($) =>
		unsavedGuard("new-bot", unsavedHere($.model), $.model.leaving, (attempt) =>
			YoursMessage.Leaving({ attempt }),
		),
	head: () => [Head.title("Your bots")],
	update: ($, message) =>
		YoursMessage.match(message, {
			// closed, it keeps nothing: the next one starts blank. Not while a bot is being made. What
			// it should do, typed, is let go with Undo to bring the dialog back as it was
			ChangedOpen: ({ open }) =>
				open
					? $.evolve({ open: true, letGo: KEPT })
					: isBusy($.model.asked)
						? $.model
						: $.evolve({
								open: false,
								...BLANK,
								more: false,
								letGo:
									unsavedHere($.model)._tag === "Dirty"
										? {
												_tag: "Discarded",
												name: $.model.name,
												mark: $.model.mark,
												instructions: $.model.instructions,
												model: $.model.model,
											}
										: KEPT,
							}),
			UndidDiscard: () => {
				const letGo = $.model.letGo
				return letGo._tag === "Discarded"
					? $.evolve({
							open: true,
							name: letGo.name,
							mark: letGo.mark,
							instructions: letGo.instructions,
							model: letGo.model,
							letGo: KEPT,
						})
					: $.model
			},
			TypedName: ({ value }) => $.evolve({ name: value }),
			PickedMark: ({ value }) => $.evolve({ mark: value }),
			TypedInstructions: ({ value }) => $.evolve({ instructions: value }),
			RestoredInstructions: ({ text }) => $.evolve({ instructions: text }),
			PickedModel: ({ value }) => $.evolve({ model: value }),
			ToggledMore: () => $.evolve({ more: !$.model.more }),
			ClickedMake: () =>
				isBusy($.model.asked) || $.model.name.trim() === ""
					? $.model
					: $.evolve({ asked: BUSY }).run(
							MakeHostedBot.make({
								name: $.model.name.trim(),
								emoji: $.model.mark,
								instructions: $.model.instructions.trim(),
								model: $.model.model === "" ? null : $.model.model,
							}).pipe(
								Command.match({
									onSuccess: (bot: HostedBot) => YoursMessage.Made({ id: bot.id, error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										YoursMessage.Made({ id: null, error: failureText(failure) }),
								}),
							),
						),
			// not made: the dialog stays open with what was typed, and says why
			// made: what it should do is let go before its page opens (this one goes, and with it the box
			// that would let it go), so the next Make a bot opens blank. Not made, it stays, to try again
			Made: ({ id, error }) => {
				if (id === null) {
					return $.evolve({ asked: ended(error) })
				}
				const key = unsavedKey($.queries.me, NEW_BOT_KEPT)
				return $.evolve({ open: false, ...BLANK, more: false }).run(
					key === null
						? openBot(id)
						: KeepDraft.make({ key, text: "" }).pipe(
								Command.as(YoursMessage.LetGoOf({ made: id })),
							),
				)
			},
			LetGoOf: ({ made }) => $.run(openBot(made)),
			Navigated: () => $.model,
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked($.model.leaving)
				return left === null ? $.model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
		}),
	view: (h, model) => {
		const making = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const unsaved = unsavedHere(model)
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const chats = Option.getOrElse(AsyncResult.value(h.queries.chats), () => [])
		/** a bot's conversation with the caller, once they have begun it */
		const conversationOf = (bot: string) =>
			chats.find((chat) => chat.bot === bot && chat.main === true)
		const models = Option.getOrElse(AsyncResult.value(h.queries.models), () => [])
		// the host's models, read and none: this workspace has no host (one that cannot be reached
		// fails the read instead)
		const hostless = AsyncResult.isSuccess(h.queries.models) && models.length === 0
		// a host is set up and did not answer: not a workspace with none, and nothing can be made on it
		const unreachable = AsyncResult.isFailure(h.queries.models)
		const canMake = !hostless && !unreachable
		// what it should do kept from before a reload, or typed, is never hidden behind More
		const showMore = model.more || model.instructions !== ""
		const picker = ModelPicker(h, {
			id: "bot-model",
			picked: model.model,
			models,
			onPick: (value) => YoursMessage.PickedModel({ value }),
		})
		const usual = modelChoices(models)[0]
		// as the issue list's New issue: the header's quiet action opens it, and it holds the form
		const dialog = Dialog(h, {
			key: "make-bot",
			open: model.open,
			onOpenChange: (open) => YoursMessage.ChangedOpen({ open }),
			title: "Make a bot",
			onSubmit: YoursMessage.ClickedMake(),
			trigger: (parts) =>
				parts
					.trigger(Button(h, { size: "sm", emphasis: "ghost", style: styles.newBot }))
					.children(FrameIcon(h, "plus"), "New bot"),
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.fields)).children(
					FormField(h, { id: "bot-name", label: "Name", required: true }, (attrs) =>
						Input(h, { size: "sm" })
							.attrs({ ...attrs, maxLength: "60", placeholder: "Max", autofocus: "" })
							.value(model.name)
							.on("input", ({ value }) => YoursMessage.TypedName({ value })),
					),
					// what it looks like in lists and chat: one of a few marks, named as a group
					FormField(h, { id: "bot-mark", label: "Looks like", group: true }, (attrs) =>
						h.div.attrs({ ...attrs, role: "radiogroup", ...sx(styles.marks) }).children(
							FACES.map((face) => {
								const mark = faceMark(face)
								return h.button
									.key(mark)
									.attrs({
										type: "button",
										role: "radio",
										"aria-checked": mark === model.mark ? "true" : "false",
										"aria-label": faceWords(face),
										...sx(styles.mark, mark === model.mark && styles.markPicked),
									})
									.on("click", YoursMessage.PickedMark({ value: mark }))
									.children(PersonaAvatar(h, { persona: face, state: "done" }))
							}),
						),
					),
					// a bot is made with a name and a face; what it should do is said to it afterwards, or here
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({
							"aria-expanded": showMore ? "true" : "false",
							"aria-controls": "bot-more",
						})
						.on("click", YoursMessage.ToggledMore())
						.children(showMore ? "Less" : "More"),
					showMore &&
						h.div.attrs({ id: "bot-more", ...sx(styles.fields) }).children(
							FormField(
								h,
								{
									id: "bot-instructions",
									label: "What it should do",
									// a sentence, so under the field: a hint is a short note at the end of the label's line
									description:
										"How it should help you, what to watch, how to sound. It acts in Kira as you, and you can change this later.",
								},
								(attrs) =>
									Textarea(h, { size: "sm" })
										.attrs({
											...attrs,
											rows: "5",
											maxLength: String(BOT_INSTRUCTIONS_MOST),
											placeholder:
												"Every morning, tell me what's due this week and what's stuck. Keep my issues tidy: close duplicates, ask before anything big.",
										})
										.value(model.instructions)
										.on("input", ({ value }) => YoursMessage.TypedInstructions({ value })),
							),
							// drawn only when there is a choice: with one model, nothing to pick, and it is named
							picker,
							picker === null &&
								usual !== undefined &&
								h.p.attrs(sx(part.hint, styles.said)).children(`Runs on ${usual.name}.`),
							// what it costs, in the words an automation's run says it in: no price is known here
							models.length > 0 &&
								h.p
									.attrs(sx(part.hint, styles.said))
									.children("Each chat spends model time on this workspace's key."),
						),
					failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				),
			),
			footer: [
				// what it should do, typed and the bot not made: kept for a reload, asked about before leaving
				UnsavedText(h, {
					key: "unsaved:new-bot",
					props: {
						draftKey: unsavedKey(h.queries.me, NEW_BOT_KEPT),
						saved: "",
						typed: model.open ? model.instructions : null,
						leaving: model.leaving,
					},
					onEmit: {
						Restored: ({ text }) => YoursMessage.RestoredInstructions({ text }),
						KeptEditing: () => YoursMessage.KeptEditing(),
						Left: () => YoursMessage.Left(),
					},
				}),
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", YoursMessage.ChangedOpen({ open: false }))
					.children(unsaved._tag === "Dirty" ? "Discard" : "Cancel"),
				notSavedYet(h, unsaved),
				Button(h, { size: "sm", tone: "primary", type: "submit" })
					.disabled(making || model.name.trim() === "")
					.children(making ? "Making…" : "Make bot"),
			],
		})
		// the bots you have, a row each as an issue list has them
		const yours =
			bots.length === 0 && readFailed(h.queries.bots)
				? NotLoaded(h, { key: "not-loaded", props: { what: "your bots" } })
				: bots.length === 0
					? // nothing is said of having none until the read has answered
						!AsyncResult.isInitial(h.queries.bots) &&
						// none made here, but a connected app is a bot too: it runs automations, and is offered
						// where a bot is picked, so the page says where those are
						EmptyState(h, {
							title: "No bots that live in Kira yet",
							hint: "Connected apps can run automations too.",
							art: "statuses",
							density: "comfortable",
							// a whole page's empty sits where every page's does
							placement: "page",
							actions: [
								canMake &&
									Button(h, { size: "sm", tone: "primary" })
										.on("click", YoursMessage.ChangedOpen({ open: true }))
										.children("New bot"),
								ButtonLink(h, AppRoute.print(AppRoute.BotsConnected()), {
									size: "sm",
									emphasis: "ghost",
								}).children("Connected apps"),
							],
						})
					: h.ul.attrs({ "aria-label": "Your bots", ...sx(part.list) }).children(
							bots.map((bot) =>
								h.li.key(bot.id).children(
									h.a
										.attrs({
											href: conversationLink(conversationOf(bot.id)?.id, bot.id),
											...sx(part.row, part.listRow),
										})
										.children(
											BotFace(h, {
												bot,
												doing: botDoing(
													bot,
													chats.filter((chat) => chat.bot === bot.id),
												),
												now: nowOf(h),
												style: styles.avatar,
											}),
											h.span.attrs(sx(part.listName)).children(bot.name),
											h.span.attrs(sx(part.listNote)).children(noteOf(bot)),
										),
								),
							),
						)
		return Page(
			h,
			{
				trail: [{ label: "Your bots" }],
				// only where a bot can be made: with no host there is nothing to make one on
				...(canMake ? { actions: dialog } : {}),
			},
			PageColumn(
				h,
				{ style: part.body },
				h.p
					.attrs(sx(part.lede))
					.children(
						"Bots that live in Kira: each is yours, and works in Kira as you. Chat with one, give it standing instructions, and see everything it changed under Sessions.",
					),
				h.p.attrs(sx(part.lede)).children(AS_YOU_MEANS),
				// once the dialog's Discard let a new bot go: "Discarded." and Undo, which opens it again
				model.letGo._tag === "Discarded" &&
					h.div
						.attrs(sx(part.head))
						.children(discardedUndo(h, model.letGo, YoursMessage.UndidDiscard())),
				// said first, as on Automations: it decides whether anything below works
				!canMake &&
					h.p
						.attrs({ role: "status", ...sx(part.lede) })
						.children(unreachable ? HOST_UNREACHABLE_BOTS : NO_HOST),
				yours,
				// what teammates offer to copy: nothing where there is no host to make a copy on
				canMake && Templates(h, { key: "templates", props: {} }),
			),
		)
	},
})

/** Your bots, with where what a new bot should do is kept: let go here once one is made. */
export const Yours = YoursShown.pipe(Component.provide(keptDraftLayer))
