import type { BotTemplateWhole } from "@kira/board/Api"
import type { HostedBot } from "@kira/board/HostedBots"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { BotTemplates, CopyBotTemplate, failureText } from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { AppRoute } from "../routes.ts"
import { text } from "../text.stylex.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"

// Bots teammates offer as templates: a copy is a bot of your own with the same name, instructions,
// tasks and watches. Nothing of the teammate's bot comes with it: not its memory, its chats, or
// what it is connected to.

const TemplatesMessage = UiSchema.TaggedEnum({
	ClickedCopy: { id: Schema.String },
	Copied: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	Navigated: {},
})

const styles = stylex.create({
	section: { marginBlockStart: 24 },
	title: { margin: 0, marginBlockEnd: 8, fontSize: text.base, fontWeight: 600 },
	list: { display: "flex", flexDirection: "column", gap: 8, margin: 0, padding: 0 },
	template: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 12,
		paddingBlock: 10,
		paddingInline: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		listStyle: "none",
	},
	words: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		minWidth: 0,
		flexGrow: 1,
		flexBasis: 180,
	},
	name: { fontSize: text.base, color: color.fg, fontWeight: 500 },
	told: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

/** What a copy comes with, in a few words. */
const comesWith = (template: BotTemplateWhole): string => {
	const parts = [
		template.tasks.length > 0
			? `${template.tasks.length} ${template.tasks.length === 1 ? "task" : "tasks"}`
			: "",
		template.watches.length > 0
			? `${template.watches.length} ${template.watches.length === 1 ? "watch" : "watches"}`
			: "",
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
							CopyBotTemplate.make({ template }).pipe(
								Command.match({
									onSuccess: (bot: HostedBot) =>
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
							Router.push(AppRoute, AppRoute.HostedBot({ params: { id } })).pipe(
								Command.as(TemplatesMessage.Navigated()),
							),
						),
			Navigated: () => $.model,
		}),
	view: (h, model) => {
		const templates = Option.getOrElse(AsyncResult.value(h.queries.templates), () => [])
		return h.div.children(
			templates.length > 0 &&
				h.section.attrs({ "aria-label": "From teammates", ...sx(styles.section) }).children(
					h.h2.attrs(sx(styles.title)).children("From teammates"),
					h.p
						.attrs(sx(part.hint))
						.children(
							"Bots your teammates offer as templates. A copy is yours: it starts with the same instructions, tasks and watches, and nothing of theirs.",
						),
					model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
					h.ul.attrs(sx(styles.list)).children(
						templates.map((template) =>
							h.li
								.key(template.id)
								.attrs(sx(styles.template))
								.children(
									h.span.attrs({ "aria-hidden": "true" }).children(template.emoji),
									h.div
										.attrs(sx(styles.words))
										.children(
											h.span.attrs(sx(styles.name)).children(template.name),
											h.span
												.attrs(sx(part.hint))
												.children(`By ${template.byName}${comesWith(template)}`),
											template.instructions.trim() !== "" &&
												h.span
													.attrs(sx(part.hint, styles.told))
													.children(template.instructions.trim().split("\n")[0] ?? ""),
										),
									Button(h, { size: "sm" })
										.attrs({
											"aria-label": `Make a copy of ${template.name}`,
											disabled: model.copying === null ? undefined : "",
										})
										.on("click", TemplatesMessage.ClickedCopy({ id: template.id }))
										.children(model.copying === template.id ? "Copying…" : "Make a copy"),
								),
						),
					),
				),
		)
	},
})
