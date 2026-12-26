import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { modelChoices, modelLabel, modelProvider } from "../Code.ts"
import { CodeModels } from "../CodeRun.ts"
import { keptDrawn } from "../Drawn.ts"
import {
	askAnAdmin,
	BotSpend,
	EditHostedBot,
	GetMe,
	HostedBots,
	HostedBotsShared,
	People,
	readFailed,
	settledAs,
} from "../Kira.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { noModels } from "../NoModels.ts"
import { Secrets } from "../ProjectSecrets.ts"
import { botsYoursHref, hostedBotHref } from "../routes.ts"
import type { BotSetting } from "../routes.ts"
import { part as settings, row } from "../settings/parts.ts"
import { stillOpen } from "../StillOpen.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { font } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotBackups } from "./Backups.ts"
import { BotConnections } from "./BotConnections.ts"
import { ChatApp } from "./ChatApp.ts"
import { BotChoices } from "./Choices.ts"
import { BotEffort } from "./Effort.ts"
import { BotRunsOn } from "./Engine.ts"
import { BotFolders } from "./Folders.ts"
import { Learning } from "./Learning.ts"
import { Memory } from "./Memory.ts"
import { HOST_UNREACHABLE_BOTS, ModelPicker, part, personOf, TEAMMATE_TRUST } from "./parts.ts"
import { BotPrograms } from "./Programs.ts"
import { RetiredHome } from "./Retired.ts"
import { SaveFile } from "./SaveFile.ts"
import { BotSharing, memberOf } from "./Sharing.ts"
import { BotSites } from "./Sites.ts"
import { BotSkills } from "./Skills.ts"
import { Spend } from "./Spend.ts"
import { BotTabs } from "./Tabs.ts"
import { VoiceSettings } from "./Voice.ts"

// How a bot is set up, the second of its pages: who can chat with it, where it runs, what it may do
// and use, what it costs, and what is looked at now and then. What it is told, its conversations and
// what it does by itself are on its page (Bot.ts), which also says what here waits for its person.

/** What a bot goes without in a conversation with its person on their own computer, said where each is set. */
const NOT_THERE = {
	apps: "In a conversation with you on your computer it has none of these apps or secrets. They are for what runs on the agent service, such as a watch or a mention.",
	skills:
		"In a conversation with you on your computer it has none of these. They are for what runs on the agent service, such as a watch or a mention.",
	costs:
		"What it does on your computer is on your own plan there. It isn't counted here, and the limit doesn't stop it.",
} as const

const styles = stylex.create({
	section: { marginBlockStart: 24 },
	// the pick, then in words whose it is
	modelRow: { marginBlockEnd: 16, display: "flex", flexDirection: "column", gap: 4 },
	modelIs: { margin: 0, display: "flex", gap: 8, alignItems: "baseline" },
	// what a control comes to, set off from it
	under: { marginBlockStart: 8 },
	// a link to one comes to rest with room above it
	title: {
		margin: 0,
		marginBlockEnd: 8,
		fontSize: font.base,
		fontWeight: 600,
		scrollMarginBlockStart: 16,
	},
	// a part of a section, under what comes before it
	partTitle: { margin: 0, marginBlock: "16px 8px", fontSize: font.base, fontWeight: 500 },
})

const SettingsMessage = UiSchema.TaggedEnum({
	PickedModel: { value: Schema.String },
	ModelSaved: { reason: Schema.NullOr(Schema.String) },
	ClickedOffer: { offered: Schema.Boolean },
	OfferSaved: { reason: Schema.NullOr(Schema.String) },
})

export const BotSettings = Html.component({
	name: "BotSettings",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** the model it is being changed to ("" the host's first), while that is on its way */
		picking: Schema.NullOr(Schema.String),
		/** why the last model picked was refused, said under the pick */
		pickFailed: Schema.NullOr(Schema.String),
		/** why it is not offered as a template, or still is */
		offerFailed: Schema.NullOr(Schema.String),
	}),
	message: SettingsMessage,
	restore: (model) => ({ ...model, picking: null }),
	reads: { looking: lookingSource },
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		// one a teammate shares: its costs, and what is the reader's own with it
		shared: { query: HostedBotsShared, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		spend: {
			query: BotSpend,
			args: ({ props, queries }) =>
				[
					...Option.getOrElse(stillOpen(queries.bots), () => []),
					...Option.getOrElse(stillOpen(queries.shared), () => []),
				].some((each) => each.id === props.id)
					? { bot: props.id }
					: undefined,
		},
		models: { query: CodeModels, args: () => ({}) },
	},
}).make({
	init: () => ({ picking: null, pickFailed: null, offerFailed: null }),
	head: ({ props, queries }) => {
		const bot = [
			...Option.getOrElse(stillOpen(queries.bots), () => []),
			...Option.getOrElse(stillOpen(queries.shared), () => []),
		].find((each) => each.id === props.id)
		return [Head.title(bot === undefined ? "Bot" : `Settings of ${bot.name}`)]
	},
	update: ($, message) =>
		SettingsMessage.match(message, {
			// one change of model at a time: the picker holds until the last is answered
			PickedModel: ({ value }) =>
				$.model.picking !== null
					? $.model
					: $.evolve({ picking: value, pickFailed: null }).run(
							EditHostedBot.make({
								id: $.props.id,
								edit: { model: value === "" ? null : value },
							}).pipe(settledAs((reason) => SettingsMessage.ModelSaved({ reason }))),
						),
			ModelSaved: ({ reason }) => $.evolve({ picking: null, pickFailed: reason }),
			ClickedOffer: ({ offered }) =>
				$.evolve({ offerFailed: null }).run(
					EditHostedBot.make({ id: $.props.id, edit: { offered } }).pipe(
						settledAs((reason) => SettingsMessage.OfferSaved({ reason })),
					),
				),
			OfferSaved: ({ reason }) => $.evolve({ offerFailed: reason }),
		}),
	view: keptDrawn((h, model) => {
		const { id } = h.props
		const own = Option.getOrElse(stillOpen(h.queries.bots), () => []).find((each) => each.id === id)
		const bot =
			own ?? Option.getOrElse(stillOpen(h.queries.shared), () => []).find((each) => each.id === id)
		if (bot === undefined) {
			// no bot of theirs that is here: retired, deleted, or none they know of
			return (AsyncResult.isSuccess(h.queries.bots) && !AsyncResult.isInitial(h.queries.shared)) ||
				readFailed(h.queries.bots)
				? RetiredHome(h, { key: `retired:${id}`, props: { id, unstopped: 0 } })
				: Page(
						h,
						{ trail: [{ label: "Your bots", href: botsYoursHref() }, { label: "Bot" }] },
						PageColumn(h, { style: part.body }, h.p.attrs(sx(part.hint)).children("Loading…")),
					)
		}
		const { name } = bot
		// a viewer reads the page: what would change the bot is left out, their own bot's too
		const looking = lookingOf(h)
		const mine = own !== undefined && !looking
		const people = stillOpen(h.queries.people)
		const members = Option.getOrElse(people, () => [])
		const person = personOf(members, bot.owner)
		// on its person's own computer, their conversation needs no model, limit or answer of the service's
		const onComputer = bot.engine !== null
		const title = (words: string, at?: BotSetting) =>
			h.h2.attrs({ id: at, ...sx(styles.title) }).children(words)

		const models = Option.getOrElse(stillOpen(h.queries.models), () => [])
		const picked = model.picking ?? bot.model ?? ""
		const picker = ModelPicker(h, {
			id: "bot-model",
			picked,
			models,
			disabled: model.picking !== null,
			onPick: (value) => SettingsMessage.PickedModel({ value }),
		})
		const running = picked === "" ? modelChoices(models)[0]?.id : picked
		const provider = running === undefined ? null : modelProvider(running)
		const modelRow = AsyncResult.isFailure(h.queries.models)
			? !onComputer && InlineNotice(h, { tone: "warning", text: HOST_UNREACHABLE_BOTS })
			: running === undefined
				? !onComputer &&
					AsyncResult.isSuccess(h.queries.models) &&
					h.p.attrs(sx(part.hint)).children(noModels(h, askAnAdmin(h.queries.me, h.queries.people)))
				: h.div.attrs(sx(styles.modelRow)).children(
						// a choice to make: the picker, which names the model it shows; else the model, said
						picker ??
							h.p
								.attrs(sx(styles.modelIs))
								.children(
									h.span.attrs(sx(part.hint)).children("Model"),
									h.span.children(modelLabel(running)),
								),
						h.p
							.attrs(sx(part.hint))
							.children(
								[
									provider === null ? "" : `${provider}. `,
									model.picking !== null
										? "Changing its model…"
										: picked === ""
											? "The usual one."
											: "Picked for this bot.",
								].join(""),
							),
					)

		const spend = Option.getOrUndefined(stillOpen(h.queries.spend))
		const stopped = !onComputer && spend?.standing._tag === "Reached"
		const costs =
			spend !== undefined &&
			h.section
				.key("costs")
				.attrs({ "aria-label": "What it costs", ...sx(styles.section) })
				.children(
					title("What it costs", "costs"),
					Spend(h, {
						key: `spend:${bot.id}`,
						props: {
							bot: bot.id,
							month: spend.month,
							standing: spend.standing,
							mine,
							person,
						},
					}),
					onComputer && h.p.attrs(sx(part.hint)).children(NOT_THERE.costs),
				)

		const setByPerson = own !== undefined &&
			mine && [
				h.section
					.key("sharing")
					.attrs({ "aria-label": "Sharing", ...sx(styles.section) })
					.children(
						title("Who can chat with it"),
						BotSharing(h, {
							key: `sharing:${own.id}`,
							props: {
								bot: own.id,
								name,
								shared: own.shared,
								onComputer,
								writesFiles: own.machineFolders.some(({ writes }) => writes !== "no"),
								programsWait: own.programsWait === true,
								people: own.people,
								members: members.flatMap((each) =>
									each.email !== own.owner &&
									((each.state === "active" && each.role !== "viewer") ||
										own.people.includes(each.email))
										? [memberOf(each)]
										: [],
								),
								...(Option.isSome(people)
									? {}
									: {
											unread: AsyncResult.isFailure(h.queries.people)
												? ("Failed" as const)
												: ("Loading" as const),
										}),
							},
						}),
						h.p
							.attrs(sx(part.hint, styles.under))
							.children(
								`${own.shared ? "Each" : "Once shared, each teammate"} chats with ${name} in chats of their own. ${TEAMMATE_TRUST} They can read its instructions, and change them, its name and its look, so keep anything private out of those. Its watches, automations, memory and connected apps stay yours. You see what their chats cost, not what they say. Any member can still name ${name} in a message or give it an issue: it then works for you.`,
							),
					),
				h.section
					.key("runs-on")
					.attrs({ "aria-label": "What it runs on", ...sx(styles.section) })
					.children(
						title("What it runs on", "runs-on"),
						BotRunsOn(h, {
							key: `runs-on:${own.id}`,
							props: {
								bot: own.id,
								name,
								shared: own.shared,
								engine: own.engine,
								toolsOff: own.toolsOff,
								sites: own.sites,
							},
						}),
						modelRow,
						model.pickFailed !== null &&
							InlineNotice(h, { tone: "danger", text: model.pickFailed }),
						BotEffort(h, { key: `effort:${own.id}`, props: { bot: own.id, effort: own.effort } }),
						BotBackups(h, {
							key: `backups:${own.id}`,
							props: { bot: own.id, model: own.model, backups: own.backups },
						}),
					),
				h.section
					.key("may-do")
					.attrs({ "aria-label": "What it may do", ...sx(styles.section) })
					.children(
						title("What it may do", "may-do"),
						BotChoices(h, { key: `choices:${own.id}`, props: { bot: own.id, name } }),
						BotSites(h, { key: `sites:${own.id}`, props: { bot: own.id, sites: own.sites } }),
					),
				h.section
					.key("may-use")
					.attrs({ "aria-label": "What it may use", ...sx(styles.section) })
					.children(
						title("What it may use", "may-use"),
						onComputer && h.p.attrs(sx(part.hint)).children(NOT_THERE.apps),
						BotConnections(h, { key: `connections:${own.id}`, props: { bot: own.id, name } }),
						Secrets(h, {
							key: `secrets:${own.id}`,
							props: { of: "bots", id: own.id, archived: false },
						}),
						// beside its apps, so there is one place to look: these are of its person's own computer
						BotFolders(h, {
							key: `folders:${own.id}`,
							props: { bot: own.id, shared: own.shared, folders: own.machineFolders },
						}),
						own.engine !== null
							? BotPrograms(h, {
									key: `programs:${own.id}`,
									props: { bot: own.id, machine: own.engine.machine },
								})
							: h.section
									.attrs({ "aria-label": "Programs on your computer" })
									.children(
										h.h3.attrs(sx(styles.partTitle)).children("Programs on your computer"),
										h.p
											.attrs(sx(part.hint))
											.children(
												own.shared
													? "Only a bot that runs on your computer can use a program there, and a shared one runs on the agent service."
													: "Only a bot that runs on your computer can use a program there. Where it runs is under What it runs on.",
											),
									),
					),
				h.section
					.key("knows")
					.attrs({ "aria-label": "What it knows how to do", ...sx(styles.section) })
					.children(
						title("What it knows how to do"),
						onComputer && h.p.attrs(sx(part.hint)).children(NOT_THERE.skills),
						BotSkills(h, {
							key: `skills:${own.id}`,
							props: { bot: own.id, name, has: own.skills },
						}),
					),
			]

		return Page(
			h,
			{
				trail: [
					{ label: "Your bots", href: botsYoursHref() },
					{ label: name, href: hostedBotHref(bot.id) },
					{ label: "Settings" },
				],
			},
			BotTabs(h, bot.id, "settings", own !== undefined),
			PageColumn(
				h,
				{ style: part.body },
				own === undefined &&
					h.p
						.attrs(sx(part.hint))
						.children(`How ${name} works is set by ${person}, who shares it with you.`),
				// stopped at its monthly limit, that is first: nothing else here goes until it is raised
				stopped && costs,
				setByPerson,
				!stopped && costs,
				own !== undefined &&
					h.section.attrs({ "aria-label": "Memory", ...sx(styles.section) }).children(
						title("What it remembers"),
						mine && Learning(h, { key: `learning:${bot.id}`, props: { bot: bot.id, name } }),
						Memory(h, {
							key: `memory:${bot.id}`,
							props: { bot: bot.id, name, shared: bot.shared },
						}),
					),
				!looking && VoiceSettings(h, { key: `voice:${bot.id}`, props: { bot: bot.id, name } }),
				// a member's own private conversation in the team's chat app: theirs, owner or teammate
				!looking &&
					h.section.attrs({ "aria-label": "Chat app", ...sx(styles.section) }).children(
						title("In your team's chat app", "chat-app"),
						ChatApp(h, {
							key: `chat-app:${bot.id}`,
							props: { where: `/api/bots/${encodeURIComponent(bot.id)}`, name, kind: "bot" },
						}),
					),
				mine &&
					h.section.attrs({ "aria-label": "Template", ...sx(styles.section) }).children(
						title("As a template"),
						h.div.attrs(sx(settings.card, settings.afterHeading)).children(
							row(
								h,
								"Offer as a template",
								h.span
									.attrs(sx(settings.hint, settings.hintWrap))
									.children(
										bot.offered
											? `Teammates can make a copy of ${name}: its name, instructions, tasks and watches. Not its memory, its chats, or what it is connected to.`
											: `Offer ${name} to teammates as a template: a copy gets its name, instructions, tasks and watches. Not its memory, its chats, or what it is connected to.`,
									),
								Switch(h, {
									key: "offered",
									checked: bot.offered,
									ariaLabel: "Offer as a template",
									onToggle: (offered) => SettingsMessage.ClickedOffer({ offered }),
								}),
							),
						),
						model.offerFailed !== null &&
							InlineNotice(h, { tone: "danger", text: model.offerFailed }),
					),
				mine &&
					h.section.attrs({ "aria-label": "File", ...sx(styles.section) }).children(
						title("As a file"),
						SaveFile(h, {
							key: `file:${bot.id}`,
							props: { of: { _tag: "Bot", id: bot.id }, name },
						}),
					),
			),
		)
	}),
})
