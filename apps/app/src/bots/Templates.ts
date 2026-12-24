import type { BotTemplateWhole, HostedBotCopied } from "@kira/board/Api"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { BotTemplates, CopyBot, failureText } from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { AppRoute } from "../routes.ts"
import { font } from "../ui/uicontext/components/tokens.stylex.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { BotFace } from "./Face.ts"
import { part } from "./parts.ts"
import { quiet } from "../QuietRow.ts"
import { plural } from "../Plural.ts"

// Bots to begin from: those kira has ready, and those teammates offer as templates. A copy is a bot of your own with the same name, instructions,
// tasks and watches. Nothing of the teammate's bot comes with it: not its memory, its chats, or
// what it is connected to.

const TemplatesMessage = UiSchema.TaggedEnum({
	ClickedCopy: { id: Schema.String },
	Copied: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	section: { marginBlockStart: 24 },
	title: { margin: 0, marginBlockEnd: 8, fontSize: font.base, fontWeight: 600 },
	// the same mark as a bot's row on Your bots
	avatar: { flexShrink: 0 },
	copy: { flexShrink: 0 },
	// what one is for is how it is chosen: on a phone it goes under the name, whole
	words: {
		display: "flex",
		flexGrow: 1,
		flexBasis: 0,
		minWidth: 0,
		gap: { default: 12, "@media (max-width: 640px)": 0 },
		flexDirection: { default: "row", "@media (max-width: 640px)": "column" },
		paddingBlock: { default: 0, "@media (max-width: 640px)": 6 },
	},
	note: {
		flexBasis: { default: 0, "@media (max-width: 640px)": "auto" },
		whiteSpace: { default: "nowrap", "@media (max-width: 640px)": "normal" },
	},
})

/** What a template's row says after its name: whose it is (kira's own say so above), what a copy comes with, what it does. */
const noteOf = (template: BotTemplateWhole): string => {
	const told = template.instructions.trim().split("\n")[0] ?? ""
	if (template.ready) {
		return `${template.purpose}${comesWith(template)}`
	}
	return `By ${template.byName}${comesWith(template)}${told === "" ? "" : ` · ${told}`}`
}

/** What a copy comes with, in a few words. */
const comesWith = (template: BotTemplateWhole): string => {
	const parts = [
		template.tasks.length > 0 ? plural(template.tasks.length, "task") : "",
		template.watches.length > 0 ? plural(template.watches.length, "watch", "watches") : "",
	].filter((each) => each !== "")
	return parts.length === 0 ? "" : ` · with ${parts.join(" and ")}`
}

/** The templates teammates offer, each with a button to copy it. Nothing while there are none. */
export const Templates = Html.component({
	name: "BotTemplates",
	model: Schema.Struct({
		/** the template being copied, if one is */
		copying: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: TemplatesMessage,
	queries: { templates: { query: BotTemplates, args: () => ({}) } },
}).make({
	init: () => ({ copying: null, error: null }),
	update: ($, message) =>
		TemplatesMessage.match(message, {
			ClickedCopy: ({ id }) => {
				const template = Option.getOrElse(AsyncResult.value($.queries.templates), () => []).find(
					(each) => each.id === id,
				)
				return $.model.copying !== null || template === undefined
					? $.model
					: $.evolve({ copying: id, error: null }).run(
							CopyBot.make({ from: template.id }).pipe(
								Command.match({
									onSuccess: ({ bot }: HostedBotCopied) =>
										TemplatesMessage.Copied({ id: bot.id, error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										TemplatesMessage.Copied({ id: null, error: failureText(failure) }),
								}),
							),
						)
			},
			Copied: ({ id, error }) =>
				id === null
					? $.evolve({ copying: null, error })
					: $.evolve({ copying: null }).run(
							Router.push(AppRoute, AppRoute.HostedBot({ params: { id } })).pipe(Command.asNoop),
						),
		}),
	view: (h, model) => {
		const templates = Option.getOrElse(AsyncResult.value(h.queries.templates), () => [])
		/** One list of them, a row each as Your bots lists them, with the copy as the row's quiet action. */
		const listOf = (title: string, hint: string, listed: ReadonlyArray<BotTemplateWhole>) =>
			listed.length > 0 &&
			h.section.attrs({ "aria-label": title, ...sx(styles.section) }).children(
				h.h2.attrs(sx(styles.title)).children(title),
				h.p.attrs(sx(part.hint)).children(hint),
				h.ul.attrs({ "aria-label": title, ...sx(part.list) }).children(
					listed.map((template) =>
						h.li
							.key(template.id)
							.attrs(sx(part.row, part.listRow))
							.children(
								BotFace(h, { bot: template, style: styles.avatar }),
								h.div
									.attrs(sx(styles.words))
									.children(
										h.span.attrs(sx(part.listName)).children(template.name),
										h.span.attrs(sx(part.listNote, styles.note)).children(noteOf(template)),
									),
								Button(h, { size: "sm", emphasis: "ghost", style: [quiet.control, styles.copy] })
									.attrs({
										"aria-label": `Make a copy of ${template.name}`,
										disabled: model.copying === null ? undefined : "",
									})
									.on("click", TemplatesMessage.ClickedCopy({ id: template.id }))
									.children(model.copying === template.id ? "Copying…" : "Make a copy"),
							),
					),
				),
			)
		return h.div.children(
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			listOf(
				"From teammates",
				"Bots your teammates offer as templates. A copy is yours: it starts with the same instructions, tasks and watches, and nothing of theirs.",
				templates.filter((each) => !each.ready),
			),
			listOf(
				"Ready-made",
				"Bots to begin from. A copy is yours to change. What one does on its own starts off: turn it on from its page.",
				templates.filter((each) => each.ready),
			),
		)
	},
})
