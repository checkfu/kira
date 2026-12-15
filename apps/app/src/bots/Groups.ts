import {
	BotGroup,
	GROUP_MEMBERS_LEAST,
	GROUP_MEMBERS_MOST,
	GroupListed,
	GroupView,
} from "@kira/board/BotGroups"
import type { GroupMemberView } from "@kira/board/BotGroups"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { call } from "../CodeRun.ts"
import { Bots, GetMe } from "../Kira.ts"
import { botGroupHref, botsGroupsHref } from "../routes.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Checkbox } from "../ui/uicontext/components/Checkbox.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { FormField, Input, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotChatPage } from "./ChatPage.ts"

// A group conversation: two to six of a person's own bots, talked to from one page. What the person
// writes goes to one bot, the one chosen or named, or the lead; each bot answers in a conversation of
// its own, shown here under what was said (its feed and its cards, as in its own page), so what it
// remembers and its limits are its own. One bot answers at a time: the box says who, and waits. A
// bot may suggest another answers next: it is a card here, and only a press on it sends anything.

const Listed = Schema.Struct({ groups: Schema.Array(GroupListed) })

const ONE = (id: string) => `/api/bots/groups/${encodeURIComponent(id)}`

/** The groups of this person's, newest used first. */
export class GroupsOf extends Query.Service<GroupsOf>()("kira/GroupsOf", {
	args: {},
	success: Listed,
	error: Schema.String,
	staleTime: "5 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () => call(http, HttpClientRequest.get("/api/bots/groups"), Listed),
		),
	)
}

/** One group, read again as its bots work: faster while one answers. */
export class GroupOf extends Query.Service<GroupOf>()("kira/GroupOf", {
	args: { id: Schema.String },
	success: GroupView,
	error: Schema.String,
	staleTime: 0,
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) && result.value.speaking !== null ? "2 seconds" : "8 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.get(ONE(id)), GroupView),
		),
	)
}

/** Makes a group of the person's own bots. */
export class MakeGroup extends Command.Service<MakeGroup>()("kira/MakeGroup", {
	args: { title: Schema.String, bots: Schema.Array(Schema.String), lead: Schema.String },
	success: Schema.String,
	error: Schema.String,
	invalidates: () => [GroupsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({
				title,
				bots,
				lead,
			}: {
				title: string
				bots: ReadonlyArray<string>
				lead: string
			}) =>
				Effect.gen(function* () {
					const id = `group_${(yield* random.ulid).toLowerCase()}`
					const key = yield* random.uuidV4()
					yield* call(
						http,
						HttpClientRequest.post("/api/bots/groups").pipe(
							HttpClientRequest.bodyJsonUnsafe({ id, title, bots, lead, key }),
						),
						Schema.Unknown,
					)
					return id
				})
		}),
	).pipe(Layer.provide(SecureRandom.layerWebCrypto))
}

/** Writes to the group: to the bot chosen, or the one the words name, or the lead. */
export class SayToGroup extends Command.Service<SayToGroup>()("kira/SayToGroup", {
	args: { id: Schema.String, text: Schema.String, to: Schema.NullOr(Schema.String) },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [GroupOf.entry({ id }), GroupsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, text, to }) =>
					call(
						http,
						HttpClientRequest.post(`${ONE(id)}/messages`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ text, ...(to === null ? {} : { to }) }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Says yes or no to a bot's suggestion that another answers next. */
export class AnswerPass extends Command.Service<AnswerPass>()("kira/AnswerPass", {
	args: { id: Schema.String, seq: Schema.Int, yes: Schema.Boolean },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [GroupOf.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, seq, yes }) =>
					call(
						http,
						HttpClientRequest.post(`${ONE(id)}/passes/${seq}/${yes ? "take" : "decline"}`),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Puts a group away. */
export class PutAwayGroup extends Command.Service<PutAwayGroup>()("kira/PutAwayGroup", {
	args: { id: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [GroupOf.entry({ id }), GroupsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id }: { id: string }) =>
				Effect.flatMap(random.uuidV4(), (key) =>
					call(
						http,
						HttpClientRequest.put(ONE(id)).pipe(
							HttpClientRequest.bodyJsonUnsafe({ field: "archived", was: false, to: true, key }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
				)
		}),
	).pipe(Layer.provide(SecureRandom.layerWebCrypto))
}

/** How a bot of a group stands, in a few words. */
export const standingWords = (member: GroupMemberView): string =>
	member.failure !== null
		? "couldn't start"
		: member.chat === null
			? "not spoken to yet"
			: member.standing === "working"
				? "answering"
				: member.standing === "waiting"
					? "needs you"
					: member.standing === "idle"
						? "ready"
						: "starting"

/** Why the box to write in is shut, or null: one bot answers at a time. */
export const shutWords = (group: GroupView): string | null => {
	const speaking = group.members.find((member) => member.bot === group.speaking)
	return speaking === undefined
		? null
		: `${speaking.name} is answering. Write again when it has finished.`
}

const styles = stylex.create({
	column: { display: "flex", flexDirection: "column", gap: space.lg, minWidth: 0 },
	head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: space.md },
	title: { margin: 0, fontSize: font.lg, fontWeight: 600, color: color.fg },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	members: {
		display: "flex",
		flexWrap: "wrap",
		gap: space.sm,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	member: {
		display: "inline-flex",
		gap: space.xs,
		alignItems: "baseline",
		paddingInline: space.sm,
		paddingBlock: space.xs,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 999,
		fontSize: font.sm,
	},
	turns: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	said: {
		margin: 0,
		fontSize: font.base,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: color.panel,
	},
	actions: { display: "flex", justifyContent: "flex-end", gap: space.sm },
	section: { display: "flex", flexDirection: "column", gap: space.sm },
	sectionHead: { display: "flex", alignItems: "center", gap: space.sm },
	form: { display: "flex", flexDirection: "column", gap: space.sm },
	grow: { flex: "1 1 auto", minWidth: 0 },
})

const PageMessage = UiSchema.TaggedEnum({
	TypedText: { value: Schema.String },
	PickedTo: { value: Schema.String },
	ClickedSend: {},
	ToggledShown: { bot: Schema.String },
	ClickedPass: { seq: Schema.Int, yes: Schema.Boolean },
	ClickedPutAway: {},
	Settled: { error: Schema.NullOr(Schema.String), sent: Schema.Boolean },
})

/** One group's page. */
export const BotGroupPage = Html.component({
	name: "BotGroupPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		text: Schema.String,
		/** the bot chosen to answer; "" for the lead (or the one the words name) */
		to: Schema.String,
		/** the bots whose own conversations are opened under what was said */
		shown: Schema.Array(Schema.String),
		asked: Asked,
	}),
	message: PageMessage,
	queries: { group: { query: GroupOf, args: ({ props }) => ({ id: props.id }) } },
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ text: "", to: "", shown: [], asked: IDLE }),
	update: ($, message) =>
		PageMessage.match(message, {
			TypedText: ({ value }) => $.evolve({ text: value, asked: IDLE }),
			PickedTo: ({ value }) => $.evolve({ to: value }),
			ToggledShown: ({ bot }) =>
				$.evolve({
					shown: $.model.shown.includes(bot)
						? $.model.shown.filter((each) => each !== bot)
						: [...$.model.shown, bot],
				}),
			ClickedSend: () => {
				const text = $.model.text.trim()
				if (isBusy($.model.asked) || text === "") {
					return $.model
				}
				return $.evolve({ asked: BUSY }).run(
					SayToGroup.make({
						id: $.props.id,
						text,
						to: $.model.to === "" ? null : $.model.to,
					}).pipe(
						Command.match({
							onSuccess: () => PageMessage.Settled({ error: null, sent: true }),
							onFailure: (error: string) => PageMessage.Settled({ error, sent: false }),
						}),
					),
				)
			},
			ClickedPass: ({ seq, yes }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							AnswerPass.make({ id: $.props.id, seq, yes }).pipe(
								Command.match({
									onSuccess: () => PageMessage.Settled({ error: null, sent: false }),
									onFailure: (error: string) => PageMessage.Settled({ error, sent: false }),
								}),
							),
						),
			ClickedPutAway: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							PutAwayGroup.make({ id: $.props.id }).pipe(
								Command.match({
									onSuccess: () => PageMessage.Settled({ error: null, sent: false }),
									onFailure: (error: string) => PageMessage.Settled({ error, sent: false }),
								}),
							),
						),
			Settled: ({ error, sent }) =>
				error !== null
					? $.evolve({ asked: ended(error) })
					: sent
						? $.evolve({ asked: IDLE, text: "" })
						: $.evolve({ asked: IDLE }),
		}),
	view: (h, model) => {
		const group = Option.getOrUndefined(AsyncResult.value(h.queries.group))
		const failed = failureOf(model.asked)
		if (group === undefined) {
			return Page(
				h,
				{ trail: [{ label: "Groups", href: botsGroupsHref() }] },
				PageColumn(
					h,
					{},
					AsyncResult.isFailure(h.queries.group)
						? EmptyState(h, {
								title: "There's no such group",
								hint: "Its address may be wrong, or it's someone else's.",
								actions: ButtonLink(h, botsGroupsHref(), { size: "sm" }).children("Your groups"),
							})
						: SkeletonList(h, { label: "Reading the group", shape: "rows" }),
				),
			)
		}
		const shut = shutWords(group)
		const nameOf = (bot: string) =>
			group.members.find((member) => member.bot === bot)?.name ?? "A bot"
		return Page(
			h,
			{ trail: [{ label: "Groups", href: botsGroupsHref() }, { label: group.title }] },
			PageColumn(
				h,
				{},
				h.div.attrs(sx(styles.column)).children(
					h.div
						.attrs(sx(styles.head))
						.children(
							h.h1.attrs(sx(styles.title)).children(group.title),
							group.archived
								? h.span.attrs(sx(styles.note)).children("Put away")
								: Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", PageMessage.ClickedPutAway())
										.children("Put away"),
						),
					h.ul
						.attrs({ "aria-label": "Its bots", ...sx(styles.members) })
						.children(
							group.members.map((member) =>
								h.li
									.key(member.bot)
									.attrs(sx(styles.member))
									.children(`${member.emoji} ${member.name}`, " · ", standingWords(member)),
							),
						),
					h.ul.attrs({ "aria-label": "What was said", ...sx(styles.turns) }).children(
						group.turns.map((turn) =>
							h.li.key(String(turn.seq)).children(
								turn._tag === "Said"
									? h.p.attrs(sx(styles.said)).children(`To ${nameOf(turn.bot)}: `, turn.text)
									: turn._tag === "PassOffered"
										? h.div
												.attrs({
													role: "group",
													"aria-label": `${nameOf(turn.from)} suggests ${nameOf(turn.to)}`,
													...sx(styles.card),
												})
												.children(
													h.p
														.attrs(sx(styles.said))
														.children(
															`${nameOf(turn.from)} suggests that ${nameOf(turn.to)} answers next: `,
															turn.note,
														),
													h.p
														.attrs(sx(styles.note))
														.children(
															"Nothing is sent until you say yes: what is sent is marked as another bot's words.",
														),
													h.div.attrs(sx(styles.actions)).children(
														Button(h, { size: "sm", emphasis: "ghost" })
															.on("click", PageMessage.ClickedPass({ seq: turn.seq, yes: false }))
															.children("No"),
														Button(h, { size: "sm" })
															.attrs({ "aria-disabled": shut === null ? "false" : "true" })
															.on("click", PageMessage.ClickedPass({ seq: turn.seq, yes: true }))
															.children(`Let ${nameOf(turn.to)} answer`),
													),
												)
										: h.p
												.attrs(sx(styles.note))
												.children(
													turn._tag === "PassTaken"
														? `${nameOf(turn.to)} was asked to answer, on ${nameOf(turn.from)}'s suggestion.`
														: `You passed on ${nameOf(turn.from)}'s suggestion that ${nameOf(turn.to)} answers.`,
												),
							),
						),
					),
					group.archived
						? h.div.attrs({ hidden: "" })
						: h.div.attrs(sx(styles.form)).children(
								FormField(h, { id: "group-to", label: "To" }, (attrs) =>
									Select(h, { size: "sm" })
										.attrs(attrs)
										.value(model.to)
										.on("change", ({ value }) => PageMessage.PickedTo({ value }))
										.children(
											group.members.map((member) =>
												h.option
													.key(member.bot)
													.attrs({ value: member.bot === group.lead ? "" : member.bot })
													.children(
														member.bot === group.lead ? `${member.name} (lead)` : member.name,
													),
											),
										),
								),
								Textarea(h, { size: "sm" })
									.attrs({
										"aria-label": "Write to the group",
										rows: "3",
										placeholder: shut ?? "Write to the group…",
										...(shut === null ? {} : { disabled: "" }),
									})
									.value(model.text)
									.on("input", ({ value }) => PageMessage.TypedText({ value })),
								shut === null
									? h.div.attrs({ hidden: "" })
									: h.p.attrs({ role: "status", ...sx(styles.note) }).children(shut),
								failed === null
									? h.div.attrs({ hidden: "" })
									: InlineNotice(h, { tone: "danger", text: failed }),
								h.div.attrs(sx(styles.actions)).children(
									Button(h, { size: "sm" })
										.attrs({
											"aria-disabled":
												shut !== null || isBusy(model.asked) || model.text.trim() === ""
													? "true"
													: "false",
										})
										.on("click", PageMessage.ClickedSend())
										.children(isBusy(model.asked) ? "Sending…" : "Send"),
								),
							),
					group.members.flatMap((member) =>
						member.chat === null
							? []
							: [
									h.section
										.key(`bot:${member.bot}`)
										.attrs({ "aria-label": `${member.name}'s conversation`, ...sx(styles.section) })
										.children(
											h.div.attrs(sx(styles.sectionHead)).children(
												Button(h, { size: "sm", emphasis: "ghost" })
													.attrs({
														"aria-expanded":
															model.shown.includes(member.bot) || group.speaking === member.bot
																? "true"
																: "false",
													})
													.on("click", PageMessage.ToggledShown({ bot: member.bot }))
													.children(`${member.name}'s conversation · ${standingWords(member)}`),
												ButtonLink(h, `/bots/chats/${member.chat}`, {
													size: "sm",
													emphasis: "ghost",
												}).children("Open on its own"),
											),
											model.shown.includes(member.bot) || group.speaking === member.bot
												? BotChatPage(h, {
														key: `member:${member.chat}`,
														props: { id: member.chat, embedded: true },
													})
												: h.div.attrs({ hidden: "" }),
										),
								],
					),
				),
			),
		)
	},
})

const ListMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	TypedTitle: { value: Schema.String },
	ToggledBot: { bot: Schema.String, on: Schema.Boolean },
	PickedLead: { value: Schema.String },
	ClickedMake: {},
	Settled: { error: Schema.NullOr(Schema.String), id: Schema.NullOr(Schema.String) },
})

/** The person's groups, and the form that makes one. */
export const BotGroups = Html.component({
	name: "BotGroups",
	model: Schema.Struct({
		open: Schema.Boolean,
		title: Schema.String,
		chosen: Schema.Array(Schema.String),
		lead: Schema.String,
		asked: Asked,
	}),
	message: ListMessage,
	queries: {
		groups: { query: GroupsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
	},
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ open: false, title: "", chosen: [], lead: "", asked: IDLE }),
	update: ($, message) =>
		ListMessage.match(message, {
			ChangedOpen: ({ open }) => $.evolve({ open, asked: IDLE }),
			TypedTitle: ({ value }) => $.evolve({ title: value, asked: IDLE }),
			ToggledBot: ({ bot, on }) =>
				$.evolve({
					chosen: on
						? $.model.chosen.includes(bot)
							? $.model.chosen
							: [...$.model.chosen, bot]
						: $.model.chosen.filter((each) => each !== bot),
					asked: IDLE,
				}),
			PickedLead: ({ value }) => $.evolve({ lead: value }),
			ClickedMake: () => {
				const title = $.model.title.trim()
				const { chosen } = $.model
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
							onSuccess: (id: string) => ListMessage.Settled({ error: null, id }),
							onFailure: (error: string) => ListMessage.Settled({ error, id: null }),
						}),
					),
				)
			},
			Settled: ({ error }) =>
				error === null
					? $.evolve({ open: false, title: "", chosen: [], lead: "", asked: IDLE })
					: $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const listed = Option.getOrUndefined(AsyncResult.value(h.queries.groups))
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const mine = bots.filter((bot) => bot.owner === me?.email && bot.connected)
		const failed = failureOf(model.asked)
		const lead = model.chosen.includes(model.lead) ? model.lead : (model.chosen[0] ?? "")
		return Page(
			h,
			{ trail: [{ label: "Groups" }] },
			PageColumn(
				h,
				{},
				h.div.attrs(sx(styles.column)).children(
					h.p
						.attrs(sx(styles.note))
						.children(
							"Talk to several of your bots from one page. Each answers in a conversation of its own, with its own memory; one answers at a time, and none starts another unless you say so.",
						),
					listed === undefined
						? AsyncResult.isFailure(h.queries.groups)
							? InlineNotice(h, { tone: "warning", text: "The groups couldn't be read just now." })
							: SkeletonList(h, { label: "Reading your groups", shape: "rows" })
						: listed.groups.length === 0
							? EmptyState(h, {
									title: "No groups yet",
									hint: "Make one from two or more of your bots.",
								})
							: h.ul
									.attrs({ "aria-label": "Groups", ...sx(styles.turns) })
									.children(
										listed.groups.map((group) =>
											h.li
												.key(group.id)
												.children(
													h.a
														.attrs({ href: botGroupHref(group.id), ...sx(styles.card) })
														.children(
															h.span.attrs(sx(styles.title)).children(group.title),
															h.span
																.attrs(sx(styles.note))
																.children(
																	group.members.map((member) => member.name).join(", "),
																	group.speaking === null
																		? ""
																		: ` · ${group.members.find((member) => member.bot === group.speaking)?.name ?? "A bot"} is answering`,
																),
														),
												),
										),
									),
					model.open
						? h.form
								.attrs({ "aria-label": "Make a group", ...sx(styles.form) })
								.on("submit", ListMessage.ClickedMake())
								.children(
									FormField(h, { id: "group-title", label: "Name" }, (attrs) =>
										Input(h, { size: "sm" })
											.attrs(attrs)
											.value(model.title)
											.on("input", ({ value }) => ListMessage.TypedTitle({ value })),
									),
									mine.length < GROUP_MEMBERS_LEAST
										? h.p
												.attrs(sx(styles.note))
												.children("A group needs at least two bots of yours.")
										: h.div.attrs(sx(styles.form)).children(
												mine.map((bot) =>
													Checkbox(h, {
														key: `pick:${bot.id}`,
														checked: model.chosen.includes(bot.id),
														label: bot.client,
														onToggle: (on) => ListMessage.ToggledBot({ bot: bot.id, on }),
													}),
												),
											),
									model.chosen.length < 2
										? h.div.attrs({ hidden: "" })
										: FormField(
												h,
												{ id: "group-lead", label: "Lead (answers when no one is named)" },
												(attrs) =>
													Select(h, { size: "sm" })
														.attrs(attrs)
														.value(lead)
														.on("change", ({ value }) => ListMessage.PickedLead({ value }))
														.children(
															model.chosen.map((id) =>
																h.option
																	.key(id)
																	.attrs({ value: id })
																	.children(mine.find((bot) => bot.id === id)?.client ?? "A bot"),
															),
														),
											),
									failed === null
										? h.div.attrs({ hidden: "" })
										: InlineNotice(h, { tone: "danger", text: failed }),
									h.div.attrs(sx(styles.actions)).children(
										Button(h, { size: "sm", emphasis: "ghost" })
											.on("click", ListMessage.ChangedOpen({ open: false }))
											.children("Cancel"),
										Button(h, { size: "sm" })
											.attrs({
												type: "submit",
												"aria-disabled": isBusy(model.asked) ? "true" : "false",
											})
											.children(isBusy(model.asked) ? "Making…" : "Make the group"),
									),
								)
						: Button(h, { size: "sm" })
								.on("click", ListMessage.ChangedOpen({ open: true }))
								.children("New group"),
				),
			),
		)
	},
})

export { BotGroup }
