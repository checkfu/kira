import { lookingOf, lookingSource } from "../Looking.ts"
import { NO_HOST } from "@kira/board/CodeSessions"
import type { HostedBot } from "@kira/board/HostedBots"
import { keptDrawn } from "../Drawn.ts"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { BOT_INSTRUCTIONS_MOST } from "@kira/board/HostedBots"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { modelChoices } from "../Code.ts"
import { CodeModels } from "../CodeRun.ts"
import { hasAgentService, ModelKeysOf } from "../ModelKeys.ts"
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
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { FormField, Input, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { KeepDraft, keptDraftLayer } from "../ui/uicontext/components/KeptDraft.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { nowOf, nowSource } from "../Now.ts"
import { botDoing } from "./Doing.ts"
import { BotFace, FACES, FacePicker, faceMark } from "./Face.ts"
import { AS_YOU_MEANS, CHOICE_HINTS, part, HOST_UNREACHABLE_BOTS, ModelPicker } from "./parts.ts"
import { part as settingsPart } from "../settings/parts.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { Bring } from "./Bring.ts"
import { Browse } from "./Browse.ts"
import { RetiredBots } from "./Retired.ts"
import { Templates } from "./Templates.ts"
import { stillOpen } from "../StillOpen.ts"

// The bots that live in kira that a person made: each one theirs alone, run on the agents' host,
// with kira's tools to act for them. Making one is a name, a mark and what it should do.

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
	/** the switch for what it may do in kira */
	ToggledWrites: { to: Schema.Boolean },
	ClickedMake: {},
	Made: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	/** made: what it should do, kept for a new one, is let go before its page opens */
	LetGoOf: { made: Schema.String },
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
		writes: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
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
	avatar: { flexShrink: 0 },
})

/** A bot not yet begun: what the dialog starts from, and what Cancel goes back to. */
const BLANK = {
	name: "",
	mark: MARKS[0] ?? "",
	instructions: "",
	model: "",
	writes: true,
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
	readonly writes: boolean
	readonly asked: Asked
}): Unsaved =>
	model.open &&
	!isBusy(model.asked) &&
	(model.name !== BLANK.name ||
		model.mark !== BLANK.mark ||
		model.instructions !== BLANK.instructions ||
		model.model !== BLANK.model ||
		model.writes !== BLANK.writes)
		? { _tag: "Dirty", typed: model.instructions }
		: CLEAN

/** Where what a new bot should do is kept for its person until the bot is made. */
const NEW_BOT_KEPT = "new-bot-instructions"

/** Opens a bot just made: its page. */
const openBot = (id: string) =>
	Router.push(AppRoute, AppRoute.HostedBot({ params: { id } })).pipe(Command.asNoop)

/** What a bot's row says after its name: how it stands, and the first line of what it was told. */
const noteOf = (bot: HostedBot) =>
	`${standingOf(bot)}${bot.instructions === "" ? "" : ` · ${bot.instructions.split("\n")[0] ?? ""}`}`

/** A person's bots, and a dialog to make another, as the issue list's New issue. */
/** Where a bot opens: its conversation with the caller, once they have begun it, else its page. */
const conversationLink = (conversation: string | undefined, bot: string) =>
	conversation === undefined ? hostedBotHref(bot) : botChatHref(conversation)

const YoursShown = Html.component({
	name: "BotsYours",
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	model: Schema.Struct({
		/** the Make a bot dialog is open */
		open: Schema.Boolean,
		name: Schema.String,
		mark: Schema.String,
		instructions: Schema.String,
		/** "" is the host's first */
		model: Schema.String,
		/** whether it may change things in kira, as it is made: on, as every bot has been */
		writes: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
		/** making a bot: on its way, or why it was not made */
		asked: Asked,
		/** a move away asked about while what it should do is not used */
		leaving: Leaving,
		/** what Discard let go of, for Undo */
		letGo: LetGo.pipe(Schema.withDecodingDefaultKey(Effect.succeed(KEPT))),
	}),
	message: YoursMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		// every chat of the caller's: a bot opens on its conversation once there is one
		chats: { query: BotChatsMine, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
		keys: { query: ModelKeysOf, args: () => ({}) },
		// who is typing: what a new bot should do is kept for them alone until it is made
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ open: false, ...BLANK, leaving: STAYING, letGo: KEPT }),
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
								letGo:
									unsavedHere($.model)._tag === "Dirty"
										? {
												_tag: "Discarded",
												name: $.model.name,
												mark: $.model.mark,
												instructions: $.model.instructions,
												model: $.model.model,
												writes: $.model.writes,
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
							writes: letGo.writes,
							letGo: KEPT,
						})
					: $.model
			},
			TypedName: ({ value }) => $.evolve({ name: value }),
			PickedMark: ({ value }) => $.evolve({ mark: value }),
			TypedInstructions: ({ value }) => $.evolve({ instructions: value }),
			RestoredInstructions: ({ text }) => $.evolve({ instructions: text }),
			PickedModel: ({ value }) => $.evolve({ model: value }),
			ToggledWrites: ({ to }) => $.evolve({ writes: to }),
			ClickedMake: () =>
				isBusy($.model.asked) || $.model.name.trim() === ""
					? $.model
					: $.evolve({ asked: BUSY }).run(
							MakeHostedBot.make({
								name: $.model.name.trim(),
								emoji: $.model.mark,
								instructions: $.model.instructions.trim(),
								model: $.model.model === "" ? null : $.model.model,
								...($.model.writes ? {} : { mayWrite: false }),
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
				return $.evolve({ open: false, ...BLANK }).run(
					key === null
						? openBot(id)
						: KeepDraft.make({ key, text: "" }).pipe(
								Command.as(YoursMessage.LetGoOf({ made: id })),
							),
				)
			},
			LetGoOf: ({ made }) => $.run(openBot(made)),
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked($.model.leaving)
				return left === null ? $.model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
		}),
	view: keptDrawn((h, model) => {
		const making = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const unsaved = unsavedHere(model)
		const bots = Option.getOrElse(stillOpen(h.queries.bots), () => [])
		const chats = Option.getOrElse(stillOpen(h.queries.chats), () => [])
		/** a bot's conversation with the caller, once they have begun it */
		const conversationOf = (bot: string) =>
			chats.find((chat) => chat.bot === bot && chat.main === true)
		const models = Option.getOrElse(stillOpen(h.queries.models), () => [])
		// the host's models, read and none: no host, or one that takes keys and has none to run on
		// (one that cannot be reached fails the read instead)
		const hostless = AsyncResult.isSuccess(h.queries.models) && models.length === 0
		const keysConnected = hasAgentService(h.queries.keys) === true
		// a host is set up and did not answer: not a workspace with none, and nothing can be made on it
		const unreachable = AsyncResult.isFailure(h.queries.models)
		const canMake = !lookingOf(h) && !hostless && !unreachable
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
						FacePicker(h, {
							attrs,
							picked: model.mark,
							onPick: (value) => YoursMessage.PickedMark({ value }),
						}),
					),
					// what it should do and what it runs on are said here, and changed later on its page
					FormField(
						h,
						{
							id: "bot-instructions",
							label: "What it should do",
							// a sentence, so under the field: a hint is a short note at the end of the label's line
							description:
								"How it should help you, what to watch, how to sound. It acts in kira as you, and you can change this later.",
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
							.children("Each chat is paid for by this workspace."),
					// what it may do in kira: on, it acts as you; off, it only reads and posts messages
					FormField(
						h,
						{ id: "bot-writes", label: "Let it change things", description: CHOICE_HINTS.mayWrite },
						(attrs) =>
							Switch(h, {
								key: "writes",
								checked: model.writes,
								ariaLabel: "Let it change things",
								onToggle: (to) => YoursMessage.ToggledWrites({ to }),
							}),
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
						EmptyState(h, {
							title: "You have no bots yet",
							// what stands in the way is said once, in the line at the top
							...(canMake ? { hint: "Make one, then say something to it." } : {}),
							art: "statuses",
							density: "comfortable",
							// a whole page's empty sits where every page's does
							placement: "page",
							actions: [
								canMake &&
									Button(h, { size: "sm", tone: "primary" })
										.on("click", YoursMessage.ChangedOpen({ open: true }))
										.children("New bot"),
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
						"A bot is a helper of yours that works in kira as you. Chat with it, give it standing instructions, and see everything it changed in its Activity.",
					),
				// what it may not do is for a person who has one: the first page is to make one
				bots.length > 0 && h.p.attrs(sx(part.lede)).children(AS_YOU_MEANS),
				bots.length > 0 &&
					h.p
						.attrs(sx(part.lede))
						.children(
							"A skill says how a job is done, for any bot: ",
							h.a.attrs({ href: AppRoute.BotsSkills.href() }).children("Skills"),
							". What every bot should know is written once too: ",
							h.a.attrs({ href: AppRoute.BotsSharedNotes.href() }).children("Shared notes"),
							".",
						),
				// once the dialog's Discard let a new bot go: "Discarded." and Undo, which opens it again
				model.letGo._tag === "Discarded" &&
					h.div
						.attrs(sx(part.head))
						.children(discardedUndo(h, model.letGo, YoursMessage.UndidDiscard())),
				// said first, as on Automations: it decides whether anything below works
				!canMake &&
					!lookingOf(h) &&
					h.p.attrs({ role: "status", ...sx(part.lede) }).children(
						unreachable
							? HOST_UNREACHABLE_BOTS
							: keysConnected
								? [
										"No models yet. Add a key in ",
										h.a
											.attrs({
												href: AppRoute.SettingsSection.href({
													params: { section: "models" },
												}),
												...sx(settingsPart.inlineLink),
											})
											.children("Settings → AI models"),
										".",
									]
								: NO_HOST,
					),
				yours,
				// what teammates offer to copy: nothing where there is no host to make a copy on
				canMake && Templates(h, { key: "templates", props: {} }),
				canMake && Bring(h, { key: "bring", props: {} }),
				// the bots teammates share, each with what it is for
				Browse(h, { key: "browse", props: {} }),
				RetiredBots(h, { key: "retired", props: {} }),
			),
		)
	}),
})

/** Your bots, with where what a new bot should do is kept: let go here once one is made. */
export const Yours = YoursShown.pipe(Component.provide(keptDraftLayer))
