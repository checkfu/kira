import { GROUP_MEMBERS_LEAST, GROUP_MEMBERS_MOST, GROUP_TITLE_MOST } from "@kira/board/BotGroups"
import type { GroupListed } from "@kira/board/BotGroups"
import type { HostedBot } from "@kira/board/HostedBots"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { HostedBots, readFailed } from "../Kira.ts"
import { keptDrawn } from "../Drawn.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { AppRoute, botGroupHref, botsYoursHref } from "../routes.ts"
import { FrameIcon, Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Checkbox } from "../ui/uicontext/components/Checkbox.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotFace } from "./Face.ts"
import { GroupsOf, MakeGroup } from "./GroupCalls.ts"
import { speakerOf, standingFace } from "./GroupRounds.ts"
import { part } from "./parts.ts"

// A person's groups of their own bots, and the dialog that makes one: the same bar, rows and dialog
// as Your bots. Only bots that live in Kira are offered: a connected app calls Kira, and nobody can
// write to it here.

const styles = stylex.create({
	// the page header's create action, as Your bots has it
	newGroup: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: font.base,
		fontWeight: 500,
		gap: 6,
	},
	faces: { display: "inline-flex", gap: space.xxs, flexShrink: 0, marginInlineStart: "auto" },
	fields: { display: "flex", flexDirection: "column", gap: 12 },
	picks: { display: "flex", flexDirection: "column" },
	pick: { display: "flex", alignItems: "center", minHeight: 32 },
})

const ListMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	TypedTitle: { value: Schema.String },
	ToggledBot: { bot: Schema.String, on: Schema.Boolean },
	PickedLead: { value: Schema.String },
	ClickedMake: {},
	Made: { id: Schema.String },
	NotMade: { error: Schema.String },
})

/** A group not yet begun: what the dialog starts from, and what Cancel goes back to. */
const BLANK = { title: "", chosen: [], lead: "", asked: IDLE }

/** Whether a bot can be put in a group: one that could not be made answers nobody. */
const canJoin = (bot: HostedBot) => bot.state !== "failed"

/** What a group's row says after its name: its bots, and who is answering. */
const noteOf = (group: GroupListed) => {
	const speaking = speakerOf(group)
	return `${group.members.map((member) => member.name).join(", ")}${
		speaking === undefined
			? ""
			: ` · ${speaking.name} ${speaking.standing === "waiting" ? "needs you" : "is answering"}`
	}`
}

/** The person's groups, and the dialog that makes one. */
export const BotGroups = Html.component({
	name: "BotGroups",
	model: Schema.Struct({
		open: Schema.Boolean,
		title: Schema.String,
		chosen: Schema.Array(Schema.String),
		/** "" is the first chosen */
		lead: Schema.String,
		asked: Asked,
	}),
	message: ListMessage,
	queries: {
		groups: { query: GroupsOf, args: () => ({}) },
		bots: { query: HostedBots, args: () => ({}) },
	},
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ open: false, ...BLANK }),
	head: () => [Head.title("Groups")],
	update: ($, message) =>
		ListMessage.match(message, {
			// closed, it keeps nothing: the next one starts blank. Not while a group is being made
			ChangedOpen: ({ open }) => (isBusy($.model.asked) ? $.model : $.evolve({ open, ...BLANK })),
			TypedTitle: ({ value }) => $.evolve({ title: value, asked: IDLE }),
			ToggledBot: ({ bot, on }) =>
				$.evolve({
					chosen: (chosen) => [...chosen.filter((each) => each !== bot), ...(on ? [bot] : [])],
					asked: IDLE,
				}),
			PickedLead: ({ value }) => $.evolve({ lead: value }),
			ClickedMake: () => {
				const { chosen } = $.model
				const title = $.model.title.trim()
				if (isBusy($.model.asked)) {
					return $.model
				}
				if (title === "") {
					return $.evolve({ asked: ended("Give the group a name.") })
				}
				if (chosen.length < GROUP_MEMBERS_LEAST || chosen.length > GROUP_MEMBERS_MOST) {
					return $.evolve({
						asked: ended(
							`A group is ${GROUP_MEMBERS_LEAST} to ${GROUP_MEMBERS_MOST} of your bots.`,
						),
					})
				}
				const lead = chosen.includes($.model.lead) ? $.model.lead : (chosen[0] ?? "")
				return $.evolve({ asked: BUSY }).run(
					MakeGroup.make({ title, bots: chosen, lead }).pipe(
						Command.match({
							onSuccess: (id: string) => ListMessage.Made({ id }),
							onFailure: (error: string) => ListMessage.NotMade({ error }),
						}),
					),
				)
			},
			// made, it opens, as a bot just made does
			Made: ({ id }) =>
				$.evolve({ open: false, ...BLANK }).run(
					Router.push(AppRoute, AppRoute.BotGroup({ params: { id } })).pipe(Command.asNoop),
				),
			NotMade: ({ error }) => $.evolve({ asked: ended(error) }),
		}),
	view: keptDrawn((h, model) => {
		const listed = Option.getOrUndefined(AsyncResult.value(h.queries.groups))
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => []).filter(canJoin)
		const making = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const canMake = bots.length >= GROUP_MEMBERS_LEAST
		// nothing is said of having too few until the read has answered
		const tooFew = Option.isSome(AsyncResult.value(h.queries.bots)) && !canMake
		const dialog = Dialog(h, {
			key: "make-group",
			open: model.open,
			onOpenChange: (open) => ListMessage.ChangedOpen({ open }),
			title: "Make a group",
			onSubmit: ListMessage.ClickedMake(),
			trigger: (parts) =>
				parts
					.trigger(Button(h, { size: "sm", emphasis: "ghost", style: styles.newGroup }))
					.children(FrameIcon(h, "plus"), "New group"),
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.fields)).children(
					FormField(h, { id: "group-title", label: "Name", required: true }, (attrs) =>
						Input(h, { size: "sm" })
							.attrs({
								...attrs,
								maxLength: String(GROUP_TITLE_MOST),
								placeholder: "Weekly planning",
								autofocus: "",
							})
							.value(model.title)
							.on("input", ({ value }) => ListMessage.TypedTitle({ value })),
					),
					FormField(h, { id: "group-bots", label: "Its bots", group: true }, (attrs) =>
						h.div.attrs({ ...attrs, role: "group", ...sx(styles.picks) }).children(
							bots.map((bot) =>
								h.div
									.key(bot.id)
									.attrs(sx(styles.pick))
									.children(
										Checkbox(h, {
											key: `pick:${bot.id}`,
											checked: model.chosen.includes(bot.id),
											label: bot.name,
											mark: BotFace(h, { bot, size: "sm" }),
											onToggle: (on) => ListMessage.ToggledBot({ bot: bot.id, on }),
										}),
									),
							),
						),
					),
					model.chosen.length >= GROUP_MEMBERS_LEAST &&
						FormField(
							h,
							{
								id: "group-lead",
								label: "Lead",
								description: "Answers when you name no one.",
							},
							(attrs) =>
								Select(h, { size: "sm" })
									.attrs(attrs)
									.value(model.chosen.includes(model.lead) ? model.lead : (model.chosen[0] ?? ""))
									.on("change", ({ value }) => ListMessage.PickedLead({ value }))
									.children(
										model.chosen.map((id) =>
											h.option
												.key(id)
												.attrs({ value: id })
												.children(bots.find((bot) => bot.id === id)?.name ?? "A bot"),
										),
									),
						),
					failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", ListMessage.ChangedOpen({ open: false }))
					.children("Cancel"),
				Button(h, { size: "sm", tone: "primary", type: "submit" })
					.disabled(making)
					.children(making ? "Making…" : "Make group"),
			],
		})
		const groups =
			listed === undefined
				? readFailed(h.queries.groups)
					? NotLoaded(h, { key: "not-loaded", props: { what: "your groups" } })
					: SkeletonList(h, { label: "Reading your groups", shape: "rows" })
				: listed.groups.length === 0
					? EmptyState(h, {
							title: "No groups yet",
							hint: tooFew
								? "A group is two or more bots that live in Kira. Make another bot first."
								: "Put two or more of your bots in one conversation.",
							art: "statuses",
							density: "comfortable",
							placement: "page",
							actions: canMake
								? Button(h, { size: "sm", tone: "primary" })
										.on("click", ListMessage.ChangedOpen({ open: true }))
										.children("New group")
								: ButtonLink(h, botsYoursHref(), { size: "sm" }).children("Your bots"),
						})
					: h.ul.attrs({ "aria-label": "Groups", ...sx(part.list) }).children(
							listed.groups.map((group) =>
								h.li.key(group.id).children(
									h.a
										.attrs({ href: botGroupHref(group.id), ...sx(part.row, part.listRow) })
										.children(
											h.span.attrs(sx(part.listName)).children(group.title),
											h.span.attrs(sx(part.listNote)).children(noteOf(group)),
											// at the row's end, so the names line up whatever the number of bots
											h.span.attrs(sx(styles.faces)).children(
												group.members.map((member) =>
													BotFace(h, {
														bot: { id: member.bot, emoji: member.emoji },
														size: "sm",
														state: standingFace(member),
													}),
												),
											),
										),
								),
							),
						)
		return Page(
			h,
			{ trail: [{ label: "Groups" }], ...(canMake ? { actions: dialog } : {}) },
			PageColumn(
				h,
				{ style: part.body },
				h.p
					.attrs(sx(part.lede))
					.children(
						"Talk to several of your bots in one conversation. Each keeps its own memory; one answers at a time, and none starts another unless you say so.",
					),
				groups,
			),
		)
	}),
})
