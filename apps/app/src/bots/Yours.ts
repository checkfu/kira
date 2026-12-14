import { NO_HOST } from "@kira/board/CodeSessions"
import type { HostedBot } from "@kira/board/HostedBots"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { BOT_INSTRUCTIONS_MOST } from "@kira/board/HostedBots"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { modelChoices } from "../Code.ts"
import { CodeModels } from "../CodeRun.ts"
import { failureText, HostedBots, MakeHostedBot, readFailed } from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { AppRoute, hostedBotHref } from "../routes.ts"
import { text } from "../text.stylex.ts"
import { FrameIcon, Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { part, HOST_UNREACHABLE_BOTS } from "./parts.ts"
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

/** Marks to start from; any emoji will do. */
const MARKS = ["🦊", "🐙", "🦉", "🐝", "🤖", "🌱", "⚡️", "🧭"]

const YoursMessage = UiSchema.TaggedEnum({
	TypedName: { value: Schema.String },
	PickedMark: { value: Schema.String },
	TypedInstructions: { value: Schema.String },
	PickedModel: { value: Schema.String },
	ClickedMake: {},
	ClickedNew: {},
	FocusedName: {},
	Made: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	Navigated: {},
})

/** The make-a-bot form's name field: the header's New bot puts the caret in it. */
const NameField = Html.ref("BotsYours.name", "input")

const styles = stylex.create({
	// the page header's create action, as the issue list's "New issue" (IssuesPage.ts)
	newBot: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: text.base,
		fontWeight: 500,
		gap: 6,
	},
	form: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		padding: 16,
		marginBlockEnd: 24,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: color.panel,
	},
	formTitle: { margin: 0, fontSize: text.base, fontWeight: 600, color: color.fg },
	marks: { display: "flex", flexWrap: "wrap", gap: 6 },
	mark: {
		// a finger's target on touch
		inlineSize: { default: 32, "@media (pointer: coarse)": 44 },
		blockSize: { default: 32, "@media (pointer: coarse)": 44 },
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":hover": color.muted },
		backgroundColor: "transparent",
		fontSize: 18,
		cursor: "pointer",
	},
	markPicked: { borderColor: color.fg, backgroundColor: color.raised },
	actions: { display: "flex", justifyContent: "flex-end", gap: 8 },
	avatar: { fontSize: 22, inlineSize: 32, textAlign: "center", flexShrink: 0 },
	// under the list of the bots there are
	formAfter: { marginBlockStart: 24, marginBlockEnd: 0 },
	sectionTitle: { margin: 0, marginBlockEnd: 8, fontSize: text.base, fontWeight: 600 },
})

/** A person's bots, and a form to make another. */
export const Yours = Html.component({
	name: "BotsYours",
	reads: { locale: localeSource },
	model: Schema.Struct({
		name: Schema.String,
		mark: Schema.String,
		instructions: Schema.String,
		/** "" is the host's first */
		model: Schema.String,
		/** making a bot: on its way, or why it was not made */
		asked: Asked,
	}),
	message: YoursMessage,
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
	},
}).make({
	init: () => ({
		name: "",
		mark: MARKS[0] ?? "🤖",
		instructions: "",
		model: "",
		asked: IDLE,
	}),
	head: () => [Head.title("Your bots")],
	update: ($, message) =>
		YoursMessage.match(message, {
			TypedName: ({ value }) => $.evolve({ name: value }),
			PickedMark: ({ value }) => $.evolve({ mark: value }),
			TypedInstructions: ({ value }) => $.evolve({ instructions: value }),
			PickedModel: ({ value }) => $.evolve({ model: value }),
			// making a bot is the form on this page: New bot takes the caret to its first field
			ClickedNew: () => $.run(HtmlCommand.focus(NameField, () => YoursMessage.FocusedName())),
			FocusedName: () => $.model,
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
			Made: ({ id, error }) =>
				id === null
					? $.evolve({ asked: ended(error) })
					: $.evolve({ asked: IDLE, name: "", instructions: "" }).run(
							Router.push(AppRoute, AppRoute.HostedBot({ params: { id } })).pipe(
								Command.as(YoursMessage.Navigated()),
							),
						),
			Navigated: () => $.model,
		}),
	view: (h, model) => {
		const making = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const models = Option.getOrElse(AsyncResult.value(h.queries.models), () => [])
		const choices = modelChoices(models)
		// the host's models, read and none: this workspace has no host (one that cannot be reached
		// fails the read instead)
		const hostless = AsyncResult.isSuccess(h.queries.models) && models.length === 0
		// a host is set up and did not answer: not a workspace with none, and nothing can be made on it
		const unreachable = AsyncResult.isFailure(h.queries.models)
		const form = h.form
			.attrs({
				"aria-label": "Make a bot",
				...sx(styles.form, bots.length > 0 && styles.formAfter),
			})
			.on("submit", YoursMessage.ClickedMake())
			.children(
				h.h2.attrs(sx(styles.formTitle)).children("Make a bot"),
				FormField(h, { id: "bot-name", label: "Name", required: true }, (attrs) =>
					Input(h, { size: "sm" })
						.attrs({ ...attrs, maxLength: "60", placeholder: "Max" })
						.ref(NameField)
						.value(model.name)
						.on("input", ({ value }) => YoursMessage.TypedName({ value })),
				),
				// what it looks like in lists and chat: one of a few marks, named as a group
				FormField(h, { id: "bot-mark", label: "Looks like", group: true }, (attrs) =>
					h.div.attrs({ ...attrs, role: "radiogroup", ...sx(styles.marks) }).children(
						MARKS.map((mark) =>
							h.button
								.key(mark)
								.attrs({
									type: "button",
									role: "radio",
									"aria-checked": mark === model.mark ? "true" : "false",
									"aria-label": mark,
									...sx(styles.mark, mark === model.mark && styles.markPicked),
								})
								.on("click", YoursMessage.PickedMark({ value: mark }))
								.children(mark),
						),
					),
				),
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
				models.length > 0 &&
					FormField(h, { id: "bot-model", label: "Model" }, (attrs) =>
						Select(h, { size: "sm" })
							.attrs(attrs)
							.on("change", ({ value }) => YoursMessage.PickedModel({ value }))
							.children(
								// the first is the usual one, and is not listed a second time under its own name
								h.option
									.key("first")
									.attrs({ value: "", selected: model.model === "" ? "" : undefined })
									.children(`${choices[0]?.name ?? ""} (the usual)`),
								choices.slice(1).map((choice) =>
									h.option
										.key(choice.id)
										.attrs({
											value: choice.id,
											selected: model.model === choice.id ? "" : undefined,
										})
										.children(choice.name),
								),
							),
					),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm" })
						.attrs({
							type: "submit",
							disabled: making || model.name.trim() === "" ? "" : undefined,
						})
						.children(making ? "Making…" : "Make bot"),
				),
			)
		// the bots you have, by name: with any, they come before the form that makes another
		const yours = [
			bots.length === 0 && readFailed(h.queries.bots)
				? NotLoaded(h, { key: "not-loaded", props: { what: "your bots" } })
				: bots.length === 0
					? // nothing is said of having none until the read has answered
						!AsyncResult.isInitial(h.queries.bots) &&
						h.p.attrs(sx(part.empty)).children("You haven't made a bot yet.")
					: h.ul
							.attrs(sx(part.list))
							.children(
								bots.map((bot) =>
									h.li
										.key(bot.id)
										.children(
											h.a
												.attrs({ href: hostedBotHref(bot.id), ...sx(part.row) })
												.children(
													h.span
														.attrs({ "aria-hidden": "true", ...sx(styles.avatar) })
														.children(bot.emoji),
													h.span
														.attrs(sx(part.rowText))
														.children(
															h.span.attrs(sx(part.label)).children(bot.name),
															h.span
																.attrs(sx(part.hint))
																.children(
																	`${standingOf(bot)}${bot.instructions === "" ? "" : ` · ${bot.instructions.split("\n")[0]?.slice(0, 90) ?? ""}`}`,
																),
														),
												),
										),
								),
							),
		]
		return Page(
			h,
			{
				trail: [{ label: "Your bots" }],
				// only where the form is drawn: with no host there is nothing to make a bot on
				...(hostless || unreachable
					? {}
					: {
							actions: Button(h, { size: "sm", emphasis: "ghost", style: styles.newBot })
								.on("click", YoursMessage.ClickedNew())
								.children(FrameIcon(h, "plus"), "New bot"),
						}),
			},
			PageColumn(
				h,
				{ style: part.body },
				h.p
					.attrs(sx(part.lede))
					.children(
						"Bots that live in Kira: each is yours, and works in Kira as you. Chat with one, give it standing instructions, and see everything it changed under Sessions.",
					),
				// with no host there is nothing to make a bot on: said, where the form would only be refused
				// said first, as on Automations: it decides whether anything below works
				...(hostless || unreachable
					? [
							h.p
								.attrs({ role: "status", ...sx(part.lede) })
								.children(unreachable ? HOST_UNREACHABLE_BOTS : NO_HOST),
							...yours,
						]
					: // with none yet, making the first one is what the page is for
						bots.length > 0
						? [...yours, form]
						: [form, ...yours]),
				// what teammates offer to copy: nothing where there is no host to make a copy on
				!hostless && !unreachable && Templates(h, { key: "templates", props: {} }),
			),
		)
	},
})
