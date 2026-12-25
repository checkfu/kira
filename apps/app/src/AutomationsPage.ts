import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { keptDrawn } from "./Drawn.ts"
import { filledColumns } from "./FilledColumns.ts"
import { ENDED } from "@kira/board/ChartWords"
import { onVersion, ringOf, runsAsWords, standing, standingIn } from "./AutomationWords.ts"
import * as stylex from "@stylexjs/stylex"
import { CodeModels } from "./CodeRun.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { needsHostAt, needsHostWords } from "@kira/board/AutomationLocal"
import type { Automation, AutomationGlance, Definition, Pause, Step } from "@kira/board/Automations"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { LIST_ROW } from "./Density.ts"
import { builtInItems } from "./BuiltInRulesPage.ts"
import { staleItems } from "./StaleRuleRows.ts"
import { faceOf } from "./bots/Face.ts"
import type { Faced } from "./bots/Face.ts"
import { ago, ahead } from "./Dates.ts"
import {
	actorsOf,
	AutomationGlancesOf,
	AutomationsOf,
	AutomationsPausedOf,
	BotNames,
	Bots,
	BuiltInRulesOf,
	StaleRulesOf,
	HostedBots,
	NOT_LOADED,
	People,
	peopleOf,
	readFailed,
} from "./Kira.ts"
import { actorName } from "./kira/Selectors.ts"
import { personGlyph } from "./fields.ts"
import type { Person } from "./Issue.ts"
import { nowOf, nowSource } from "./Now.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { RecipeGallery } from "./AutomationRecipesPart.ts"
import {
	AppRoute,
	automationFromHref,
	automationHref,
	automationsArchivedHref,
	ListView,
} from "./routes.ts"
import { FrameIcon, Page } from "./ui/uicontext/components/AppFrame.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { stillOpen } from "./StillOpen.ts"

// The workspace's automations, newest first: each a trigger and steps that run on Checkfu while
// it is on. A person or a bot starts one; only a person turns a version of it on.

const styles = stylex.create({
	// the page header's create action, as the issue list's "New issue" (IssuesPage.ts)
	newAutomation: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: font.base,
		fontWeight: 500,
		gap: 6,
	},
	/** over the list, whose rows start in from the edge too */
	// its mark under the page's title, as far in as the header sets that
	notice: {
		paddingInline: { default: space.xl, "@media (max-width: 639px)": space.lg },
		paddingBlock: space.sm,
	},
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
	/** the find field, in from the edge as the rows are */
	find: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingInline: { default: space.xl, "@media (max-width: 639px)": space.lg },
		paddingBlock: space.sm,
	},
	/** none yet: what one is, then the rules to start from, in one column */
	recipes: {
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
		// in the list's column an item with auto margins is as wide as its words, so it is given the
		// width outright: 640 at most, the screen's on a phone (it ran 640 wide off a 390 one)
		inlineSize: "100%",
		boxSizing: "border-box",
		maxInlineSize: 640,
		marginInline: "auto",
		padding: space.md,
	},
})

const WHAT_ONE_IS =
	"An automation is a trigger and steps: a schedule, a webhook or something in kira starts a run, and its steps do the rest."

/** What the list says where none is made. */
const NONE_YET = {
	title: "No automations yet",
	hint: `${WHAT_ONE_IS} Start from one of these, or from New automation.`,
	art: "statuses",
} as const

/**
 * What an automations screen says about the agents' host, if anything: none set up (the read
 * answers no models), or one set up that did not answer (the read failed). A host that answers
 * says nothing.
 */
export const hostNotice = (
	models: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>,
	/**
	 * The first step that needs the agent service, by its place and kind (`needsHostAt`, the check
	 * that sends a run to kira's own runner); none when every step runs in kira itself: then a host
	 * that is missing or down is no news.
	 */
	needs: { readonly number: number; readonly kind: Step["kind"] } | null,
): string | null => {
	if (needs === null) {
		return null
	}
	const step = needsHostWords(needs)
	return AsyncResult.isFailure(models)
		? `${step}, which didn't answer, so it will not start until it can. Reload to try again.`
		: AsyncResult.isSuccess(models) && models.value.length === 0
			? `${step}, and this workspace has none.`
			: null
}

/**
 * Whether the board would refuse to turn on, run or try this here: a step needs the agent service,
 * and this workspace has none. Its page says so (`hostNotice`), and offers no such press. A service
 * that only didn't answer is there: what is turned on then starts when it can.
 */
export const hostMissing = (
	models: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>,
	definition: Definition | undefined,
): boolean =>
	definition !== undefined &&
	AsyncResult.isSuccess(models) &&
	models.value.length === 0 &&
	needsHostAt(definition) !== undefined

/**
 * What the list says of the agent service: only of automations that are on and need it, since their
 * runs would wait with no word. Each says which step on its own page.
 */
export const listHostNotice = (
	models: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>,
	/** how many automations that are on need the agent service */
	count: number,
): string | null => {
	if (count === 0) {
		return null
	}
	const who =
		count === 1 ? "An automation that is on needs" : `${count} automations that are on need`
	return AsyncResult.isFailure(models)
		? `${who} the agent service, which didn't answer, so ${count === 1 ? "its" : "their"} runs will not start until it can. Reload to try again.`
		: AsyncResult.isSuccess(models) && models.value.length === 0
			? `${who} the agent service, and this workspace has none, so ${count === 1 ? "its" : "their"} runs will not start. Open ${count === 1 ? "it" : "each"} to see which step.`
			: null
}

/** What starts each kind of automation, as its row says it: a mark and a word. */
const STARTS: ReadonlyArray<{
	value: string
	label: string
	icon: "person" | "calendar" | "clock" | "pulse" | "inbox" | "link" | "mail"
	tint: string
}> = [
	{ value: "manual", label: "By hand", icon: "person", tint: color.neutral },
	{ value: "schedule", label: "Schedule", icon: "calendar", tint: color.info },
	{ value: "event", label: "Change in kira", icon: "pulse", tint: color.agent },
	{ value: "date", label: "Date", icon: "clock", tint: color.info },
	{ value: "queue", label: "Queue", icon: "inbox", tint: color.warning },
	{ value: "webhook", label: "Webhook", icon: "link", tint: color.done },
	{ value: "email", label: "Email", icon: "mail", tint: color.caution },
]

/**
 * The list's fields. SEEN by the owner: rows of words, nothing saying at a glance how each
 * starts or whether it is on. Each row now leads with what starts it, by its mark, and says
 * where it stands by its page's own mark
 */
const fieldsFor = (
	automations: ReadonlyArray<Automation>,
	// each bot shown, by the words its column says, with whose face it has
	bots: ReadonlyArray<readonly [string, Faced]>,
	// each person one with no bot acts for, by the words its column says
	people: ReadonlyArray<readonly [string, Person]> = [],
	pause: Pause | undefined = undefined,
): ReadonlyArray<Property> => [
	{
		key: "starts",
		label: "Starts",
		kind: "select",
		readOnly: "What starts its runs",
		options: STARTS.map(({ value, label, icon, tint }) => ({
			value,
			label,
			glyph: { _tag: "Text" as const, text: label, icon, tint },
		})),
	},
	{
		key: "state",
		label: "State",
		kind: "select",
		readOnly: "Whether it is on, and which version",
		options: [
			...new Map([
				// the two a built-in rule has
				["On", "On"] as const,
				["Off", "Off"] as const,
				...automations.map((each) => [standingIn(each, pause), standing(each)._tag] as const),
			]).entries(),
		].map(([words, tag]) => ({
			value: words,
			label: words,
			// SEEN by the captain: a switch looked pressable, and was not. Its page's own mark
			glyph: ringOf(tag, words),
		})),
	},
	{
		key: "bot",
		label: "Owner",
		kind: "select",
		readOnly: "Whose it is: its runs act and spend as them",
		options: [
			...[...new Map(bots).entries()].map(([words, bot]) => ({
				value: words,
				label: words,
				glyph: { _tag: "Face" as const, persona: faceOf(bot) },
			})),
			...[...new Map(people).entries()].map(([words, person]) => ({
				value: words,
				label: words,
				glyph: personGlyph(person),
			})),
		],
	},
	{ key: "last", label: "Last run", kind: "text", readOnly: "How its newest run ended" },
	{
		key: "next",
		label: "Next run",
		kind: "text",
		readOnly: "When its schedule or queue runs next",
	},
	{
		key: "spent",
		label: "Spent today",
		kind: "text",
		readOnly: "What today's runs spent, since midnight UTC",
	},
	{
		key: "month",
		label: "This month",
		kind: "text",
		readOnly: "What this month's runs spent, since the 1st, UTC",
	},
	{ key: "draft", label: "Draft", kind: "text", readOnly: "Its newest version" },
]

const failing = (automation: Automation) => standing(automation)._tag === "Failing"

/** Turned on, failing or not: what the sidebar's On lists. */
const isOn = (automation: Automation) => {
	const now = standing(automation)._tag
	return now === "On" || now === "Failing"
}

/** Failing ones first, then the rest as the board lists them: newest first. */
const failingFirst = (automations: ReadonlyArray<Automation>) => [
	...automations.filter(failing),
	...automations.filter((automation) => !failing(automation)),
]

/**
 * How it last ran, for the list: its last real run, or, with none, that it has not run, and when it
 * was last tested if it was. A test is not a run, so a run, once there is one, is all it says.
 */
export const lastWords = (glance: AutomationGlance | undefined, now: number | null) => {
	const ran = glance?.lastRun ?? null
	const tested = glance?.lastTestAt ?? null
	return ran !== null
		? `${ENDED[ran.endedHow]} · ${ago(ran.at, now)}`
		: tested === null
			? "Not run yet"
			: `Not run yet · tested ${ago(tested, now)}`
}

/** Cents as the list says them: nothing for none. */
const spentWords = (cents: number | undefined): string =>
	cents === undefined || cents === 0 ? "" : `$${(cents / 100).toFixed(2)}`

/** Whose the list says an automation is: the bot that made it from its chat, when one did — said
 * alone, as the person it runs as is already in the bot's words ("Bea via Helper") — else who it
 * runs as, or nothing while no bot is picked yet. */
export const ownerWords = (
	glance: AutomationGlance | undefined,
	bot: (id: string) => string,
	/** whom its runs act for with no bot: the one who turned it on, else who made it, as its runs say */
	whom = "",
): string => {
	const madeBy = glance?.madeByBot ?? null
	if (madeBy !== null) {
		return bot(madeBy)
	}
	const by = glance?.bot ?? null
	return by === null ? "" : by === "" ? whom : bot(by)
}

/** Whom one with no bot acts for: who turned it on, else who made it, as its runs say. */
const forWhom = (automation: Automation) => automation.turnedOnBy ?? automation.createdBy

/** What the list's columns say of one automation beyond its own fields. */
const glanceValues = (
	glance: AutomationGlance | undefined,
	bot: (id: string) => string,
	now: number | null,
	whom: string,
) => {
	const next = glance?.nextRunAt ?? null
	return {
		starts: glance?.trigger ?? null,
		bot: ownerWords(glance, bot, whom),
		last: lastWords(glance, now),
		next: next === null ? "" : ahead(next, now),
		spent: spentWords(glance?.spentToday),
		month: spentWords(glance?.spentMonth),
	}
}

const itemOf = (
	automation: Automation,
	values: Readonly<Record<string, string | null>>,
	pause: Pause | undefined,
): Item => ({
	id: automation.id,
	title: automation.title,
	note: automation.description,
	href: automationHref(automation.id),
	values: {
		state: standingIn(automation, pause),
		...values,
		draft:
			automation.latest === 0
				? "No draft yet"
				: automation.latestProblems > 0
					? `${automation.latestProblems} to fix`
					: // the one that is on is said by its state
						onVersion(automation) === automation.latest
						? ""
						: `Version ${automation.latest}`,
	},
})

const AutomationsMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	/** the find field's words, typed */
	TypedFind: { words: Schema.String },
	ClearedFind: {},
})

/**
 * What the words find: every word is in the name, in what it says it does, or in its bot's name.
 * No words find everything.
 */
const foundBy = (records: ReadonlyArray<Item>, words: string): ReadonlyArray<Item> => {
	const wanted = words
		.toLowerCase()
		.split(/\s+/u)
		.filter((each) => each !== "")
	return wanted.length === 0
		? records
		: records.filter((record) => {
				const text =
					`${record.title} ${record.note ?? ""} ${record.values["bot"] ?? ""}`.toLowerCase()
				return wanted.every((word) => text.includes(word))
			})
}

/**
 * The automations, newest first; the address's `?state=` narrows it to the on ones, the ones a
 * bot made, or the archived ones. The rules kira comes with are said after the ones people made,
 * on the lists of the workspace's own.
 */
export const AutomationsPage = Html.component({
	name: "AutomationsPage",
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({
		/** which of the lists this is, from the address (`?state=`); every automation when left out */
		view: ListView,
	}),
	model: Schema.Struct({
		error: Schema.NullOr(Schema.String),
		/** the words the list is narrowed by; none from a model kept before this had them */
		find: Schema.optional(Schema.String),
	}),
	message: AutomationsMessage,
	queries: {
		preferences: ownKeysQuery,
		automations: {
			query: AutomationsOf,
			args: ({ props }) => ({ archived: props.view._tag === "Archived" }),
		},
		// the archived ones, counted when the others are none: the list says where they went
		archivedOnes: { query: AutomationsOf, args: () => ({ archived: true }) },
		glances: {
			query: AutomationGlancesOf,
			args: ({ props }) => ({ archived: props.view._tag === "Archived" }),
		},
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// a hosted bot's face is its own mark
		hosted: { query: HostedBots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
		rules: { query: BuiltInRulesOf, args: () => ({}) },
		stale: { query: StaleRulesOf, args: () => ({}) },
		paused: { query: AutomationsPausedOf, args: () => ({}) },
	},
}).make({
	init: () => ({ error: null, find: "" }),
	update: ($, message) =>
		AutomationsMessage.match(message, {
			// nothing is made until its first save: the new one's page makes it
			ClickedNew: () =>
				$.evolve({ error: null }).run(
					Router.push(AppRoute, AppRoute.AutomationNew()).pipe(Command.asNoop),
				),
			TypedFind: ({ words }) => $.evolve({ find: words }),
			ClearedFind: () => $.evolve({ find: "" }),
		}),
	head: () => [Head.title("Automations")],
	view: keptDrawn((h, model) => {
		const failed = readFailed(h.queries.automations)
		const glances = new Map(
			Option.getOrElse(stillOpen(h.queries.glances), () => []).map((glance) => [glance.id, glance]),
		)
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const now = nowOf(h)
		const botName = (id: string) => runsAsWords(actors, id)
		const view = h.props.view
		const archived = view._tag === "Archived"
		const all = Option.getOrElse(stillOpen(h.queries.automations), () => [])
		const whomOf = (automation: Automation) => actorName(actors, { by: forWhom(automation) })
		const people = peopleOf(h.queries.people)
		// each such person shown, by the words its column says, with their face
		const shownPeople = all.flatMap((automation) => {
			const glance = glances.get(automation.id)
			const person = people.find((each) => each.email === forWhom(automation))
			return glance?.bot === "" && glance.madeByBot === null && person !== undefined
				? [[whomOf(automation), person] as const]
				: []
		})
		// the ones a bot made from its chat, when the address asks for those alone
		const fromBots =
			view._tag === "FromBots"
				? all.filter((one) => (glances.get(one.id)?.madeByBot ?? null) !== null)
				: all
		// each owner cell shown, by the words its column says, with whose face it has: the face is
		// the bot that made it, when one did, else the bot it runs as
		const shownBots = [...glances.values()].flatMap((glance) => {
			const words = ownerWords(glance, botName)
			if (words === "") {
				return []
			}
			const face = glance.madeByBot ?? glance.bot
			if (face === null) {
				return []
			}
			return [
				[
					words,
					{
						id: face,
						emoji:
							(h.queries.hosted === undefined
								? []
								: Option.getOrElse(stillOpen(h.queries.hosted), () => [])
							).find((bot) => bot.id === face)?.emoji ?? "",
					},
				] as const,
			]
		})
		// only what is on and needs the agent service would wait with no word: said on the list
		const needing = all.filter(
			(one) => onVersion(one) !== null && glances.get(one.id)?.local === false,
		).length
		const away = archived ? 0 : Option.getOrElse(stillOpen(h.queries.archivedOnes), () => []).length
		// the rules kira comes with, after the ones people made; with none made, the list says how to
		// make one, and the sidebar still names these
		const rules = Option.getOrUndefined(stillOpen(h.queries.rules))
		const pause = Option.getOrUndefined(stillOpen(h.queries.paused))
		const builtIn =
			// the ones a bot made lists those alone: a rule of the workspace's is not one of them
			view._tag === "Archived" ||
			view._tag === "FromBots" ||
			all.length === 0 ||
			rules === undefined
				? []
				: [
						...builtInItems(rules),
						...staleItems(Option.getOrElse(stillOpen(h.queries.stale), () => [])),
					].filter((item) => view._tag !== "On" || item.values["state"] === "On")
		// SEEN: "No automations yet" while Archived held one
		const onlyArchived = !failed && view._tag === "Every" && all.length === 0 && away > 0
		const everything = [
			...failingFirst(view._tag === "On" ? fromBots.filter(isOn) : fromBots).map((automation) =>
				itemOf(
					automation,
					glanceValues(glances.get(automation.id), botName, now, whomOf(automation)),
					pause,
				),
			),
			...builtIn,
		]
		const find = model.find ?? ""
		const records = foundBy(everything, find)
		const noneYet =
			!failed &&
			view._tag === "Every" &&
			!onlyArchived &&
			all.length === 0 &&
			!AsyncResult.isInitial(h.queries.automations)
		return Page(
			h,
			{
				trail: [{ label: "Automations" }],
				actions:
					!lookingOf(h) &&
					Button(h, { size: "sm", emphasis: "ghost", style: styles.newAutomation })
						.on("click", AutomationsMessage.ClickedNew())
						.children(FrameIcon(h, "plus"), "New automation"),
			},
			model.error !== null &&
				InlineNotice(h, { tone: "danger", text: model.error, comesIntoView: true }),
			listHostNotice(h.queries.models, needing) !== null &&
				InlineNotice(h, {
					tone: "info",
					text: listHostNotice(h.queries.models, needing) ?? "",
					style: styles.notice,
				}),
			everything.length > 0 &&
				h.div.attrs(sx(styles.find)).children(
					Input(h)
						.attrs({
							type: "search",
							"aria-label": "Find an automation",
							placeholder: "Find an automation…",
						})
						.value(find)
						.on("input", ({ value }) => AutomationsMessage.TypedFind({ words: value }))
						.on("keydown", ({ key }) =>
							key === "Escape" ? AutomationsMessage.ClearedFind() : undefined,
						),
					find !== "" &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", AutomationsMessage.ClearedFind())
							.children("Clear find"),
				),
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						ownKeys: ownKeysOf(h),
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Automations",
						heads: "Automation",
						records,
						loading: AsyncResult.isInitial(h.queries.automations),
						fields: fieldsFor(all, shownBots, shownPeople, pause),
						columns: filledColumns(
							[
								// what starts it, by its mark, before its name
								{ key: "starts", at: "start", iconOnly: true },
								// as wide as its longest words and the mark before them: it was cut to "O.."
								{
									key: "state",
									width:
										Math.min(
											220,
											Math.max(3, ...all.map((each) => standingIn(each, pause).length)) * 7,
										) + 32,
								},
								// as wide as its longest words and the face before them: a crowded row gave way here
								// first, and cut "Ben via Rex" to "Ben via"
								{
									key: "bot",
									width: Math.min(
										280,
										Math.max(3, ...shownBots.map(([words]) => words.length)) * 7 + 56,
									),
								},
								// "Failed · 7h ago" whole: as any words it would give way first
								{
									key: "last",
									width:
										Math.min(
											260,
											Math.max(
												8,
												...all.map((each) => lastWords(glances.get(each.id), now).length),
											) * 7,
										) + 16,
								},
								{ key: "next" },
								{ key: "spent" },
								{ key: "month" },
								{ key: "draft" },
							],
							["next", "spent", "month", "draft"],
							records,
						),
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "automation", other: "automations" },
						empty: failed
							? { title: "Couldn't load the automations", hint: NOT_LOADED, art: "statuses" }
							: onlyArchived
								? {
										title: "No automations here",
										hint: away === 1 ? "1 is archived." : `${away} are archived.`,
										art: "statuses",
									}
								: archived
									? {
											title: "Nothing is archived",
											hint: `An archived automation is off, and its versions and runs are kept.${lookingOf(h) ? "" : " Archive one from its page's More menu, and restore it from its page here."}`,
											art: "statuses",
										}
									: find !== "" && everything.length > 0
										? {
												title: `No automation matches “${find}”`,
												hint: "Try other words, or clear the find.",
												art: "statuses",
											}
										: view._tag === "On" && all.length > 0
											? {
													title: "No automation is on",
													hint: "One runs once it is turned on, from its own page.",
													art: "statuses",
												}
											: view._tag === "FromBots" && all.length > 0
												? {
														title: "No automation from a bot yet",
														hint: "When a bot makes one from its chat, it is listed here.",
														art: "statuses",
													}
												: {
														title: NONE_YET.title,
														hint: lookingOf(h) ? WHAT_ONE_IS : NONE_YET.hint,
														art: "statuses",
													},
					},
					slots: {
						empty: failed
							? NotLoaded(h, { key: "not-loaded", props: { what: "the automations" } })
							: onlyArchived
								? EmptyState(h, {
										title: "No automations here",
										hint: away === 1 ? "1 is archived." : `${away} are archived.`,
										density: "compact",
										art: "statuses",
										actions: ButtonLink(h, automationsArchivedHref(), { size: "sm" }).children(
											"Show archived",
										),
									})
								: noneYet
									? h.div.attrs(sx(styles.recipes)).children(
											EmptyState(h, {
												...NONE_YET,
												...(lookingOf(h) && { hint: WHAT_ONE_IS }),
												density: "compact",
											}),
											!lookingOf(h) &&
												RecipeGallery(h, (recipe) =>
													ButtonLink(h, automationFromHref(recipe.id), { size: "sm" })
														.key(recipe.id)
														.attrs({ title: recipe.says })
														.children(recipe.name),
												),
										)
									: null,
					},
				}),
			),
		)
	}),
})
