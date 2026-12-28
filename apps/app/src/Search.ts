import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { Command, Component, Mount, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import type { Found } from "@kira/board/Api"
import { branchOf, PromptWords } from "@kira/board/CodeSessions"
import { markedParts, matchOffset, previewSlice } from "@kira/board/DocLine"
import type { CodeSessionListed, PromptMatches } from "@kira/board/CodeSessions"
import type { SessionPull } from "@kira/board/PullRequests"
import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import { namesAnIssue, numberIn } from "@kira/board/Issues"
import {
	ARCHIVED_SAID,
	holdsEachWord,
	inSearchOrder,
	SAID,
	searchRank,
} from "@kira/board/SearchOrder"
import { AsyncResult } from "effect/reactivity"
import { keyFor, ownPresses, SEARCH_KEY } from "./ui/uicontext/components/OwnKeys.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { focusOpened } from "./ui/uicontext/components/PageKeys.ts"
import { GlyphView, NoOne } from "./ui/uicontext/components/Glyph.ts"
import type { Glyph } from "./ui/uicontext/components/Glyph.ts"
import { RecordKey } from "./ui/uicontext/components/RecordMarks.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { issueFields } from "./fields.ts"
import type { DetailedIssue, Issue, Person } from "./Issue.ts"
import { issueKey } from "./Issue.ts"
import {
	BotChatsMine,
	Channels,
	SessionPulls,
	CreateDoc,
	Everything,
	failureText,
	GetMe,
	HostedBots,
	HostedBotsShared,
	IssueGet,
	liveProjectsOf,
	People,
	peopleOf,
	prefixShown,
	Projects,
	readFailed,
	DashboardsOf,
	TablesOf,
	ViewsOf,
	CodeGet,
	CodePromptSearch,
	TeamCodeSessions,
	UNTITLED,
	ALL_LABELS,
	LabelsOf,
	WorkspacePrefixOf,
} from "./Kira.ts"
import type { Label } from "./Kira.ts"
import type { PaletteEntry } from "./ActionsPalette.ts"
import {
	labelsOf,
	ownEntries,
	paletteEntries,
	paletteHint,
	paletteRuns,
	PaletteStep,
	shownEntries,
} from "./ActionsPalette.ts"
import { CopyText } from "./Clipboard.ts"
import { Kbd } from "./ui/uicontext/components/Kbd.ts"
import type { KeymapEntry } from "./ui/uicontext/components/RecordKeys.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { channelName, CreateChannel, directName } from "./Chat.ts"
import type { ChannelListed } from "@kira/board/Channels"
import { saidIn } from "./Mentions.ts"
import { projectStatusLabel } from "./Project.ts"
import {
	AppRoute,
	atMessage,
	botChatHref,
	botGroupHref,
	groupTurn,
	codeSessionHref,
	hostedBotHref,
	placeRoute,
} from "./routes.ts"
import { FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"
import type { PlaceRoute } from "./routes.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { commandsMatching } from "./PaletteCommands.ts"
import { AskAutomationsOn, OnRecord } from "./AutomationsOnAsked.ts"
import { AskNewIssue } from "./NewIssueAsked.ts"
import { AskRelation } from "./RelationAsked.ts"
import type { ActsHere, ShellCommand } from "./PaletteCommands.ts"
import { AskPageAct } from "./PageActs.ts"
import { SHOWN, standingOf } from "./CodeRows.ts"
import { failedToast } from "./Toasts.ts"
import { stillOpen } from "./StillOpen.ts"

const SearchMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	Typed: { query: Schema.String },
	Paused: {},
	Submitted: { afterRead: Schema.Boolean },
	/** the row Enter opens, moved by the arrows, Home and End, or the pointer */
	Moved: { to: Schema.Int },
	/** one of the open issue's commands: a step to pick in, or a change to make */
	Chose: { id: Schema.String },
	/** one of the commands offered on every page (PaletteCommands) */
	Ran: { id: Schema.String },
	SteppedBack: {},
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** a change or an archive from the commands: said on the page it is done on, so here only a refusal */
	ManySettled: {
		settled: Schema.Array(
			Schema.Struct({ request: Schema.String, reason: Schema.NullOr(Schema.String) }),
		),
		archived: Schema.Boolean,
	},
	/** a doc, design, whiteboard or channel a command started: made, to open, or why not */
	Made: {
		kind: Schema.Literals(["doc", "design", "whiteboard", "channel"]),
		id: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
	},
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})

/**
 * Where the palette is: its commands and what the search finds; one of the open issue's steps,
 * picking among its choices; or New channel's, the field taking the channel's name.
 */
const SearchStep = Schema.Union([PaletteStep, Schema.Literal("channel")])
type SearchStep = typeof SearchStep.Type

/** What the field asks for in a step. */
const stepHint = (step: Exclude<SearchStep, "commands">) =>
	step === "channel" ? "New channel's name" : paletteHint[step]

/** what a command changed is named by, for its outcome */
const ON_THE_MENU = "search:command"

/** How many of each kind the palette shows. */
const EACH = 6
const promptWords = Schema.is(PromptWords)

/** What the field asks for before anything is typed: it finds every kind, so it says so. */
const ASKS = "Search everything…"

/** One line of the palette: where it opens, and what it shows. */
interface Hit {
	readonly id: string
	/** the record's own page; a message's, where it was said, at the message */
	readonly href: string
	/** An issue's key, which Enter opens when the words name it; empty for the rest. */
	readonly key: string
	/** What kind of thing it is, first on every row: an issue's status, or an icon; `note` is said on hover. */
	readonly lead:
		| { readonly glyph: Glyph }
		| { readonly icon: FrameIconName; readonly note?: string | undefined }
	/** Its title; a message's words around the first one asked for. */
	readonly title: string
	/** Where it is, dim after the title: an issue's key, a file's kind, where a message was said. */
	readonly context: string | undefined
	readonly archived: boolean
	/** A doc's line that holds the words, under its title, cut into the parts that are the words and those that are not. */
	readonly line?: ReadonlyArray<{ readonly text: string; readonly marked: boolean }> | undefined
	/** Where the search's one order puts it (see SearchOrder): the lower, the higher up. */
	readonly rank: number
}

/** Whether a hit shows the bare number typed, in its title or its line. */
const showsNumber = (hit: Hit, typed: string): boolean => {
	const digits = typed.trim()
	return (
		/^\d+$/u.test(digits) &&
		[hit.title, (hit.line ?? []).map(({ text }) => text).join("")].some((said) =>
			said.includes(digits),
		)
	)
}

/** A group of the palette, as high up as its best hit. */
interface Group {
	readonly name: string
	readonly hits: ReadonlyArray<Hit>
}

/**
 * A message's words around the first word asked for, so the result shows why
 * it was found: "…on Safari only, not…". A member it mentions reads by name, as
 * the thread shows them, not by the address the message stores.
 */
export const excerpt = (
	stored: string,
	query: string,
	people: ReadonlyArray<Person> = [],
	around = 40,
): string => {
	const body = saidIn(stored, people)
	const at = matchOffset(body, query)
	// cut at the edges of words: a cut inside one moves out to the space beside it
	const start = Math.max(0, at - around)
	const from = start === 0 ? 0 : body.indexOf(" ", start) + 1 || start
	const end = Math.min(body.length, at + around * 2)
	const space = end === body.length ? -1 : body.lastIndexOf(" ", end)
	const to = end === body.length || space <= at ? end : space
	return previewSlice(body, Math.min(from, at), to)
}

const statusGlyph = (issue: Issue) =>
	issueFields.find((f) => f.key === "status")?.options?.find((o) => o.value === issue.status)?.glyph

/** Each kind of doc's icon, as the rail shows its section. */
const docIcon = { doc: "doc", design: "palette", whiteboard: "shapes" } as const satisfies Record<
	Found["docs"][number]["kind"],
	FrameIconName
>

/** An issue's status mark, or the issues icon for a status that has none. */
const issueLead = (issue: Issue): Hit["lead"] => {
	const glyph = statusGlyph(issue)
	return glyph === undefined ? { icon: "issues" } : { glyph }
}

const namesAnIssueAmong = (text: string, had: ReadonlyArray<string>) =>
	namesAnIssue(text, (letters) => had.includes(letters.toUpperCase()))

/** The prefixes issues here have been named by: the one shown, then those it had. */
const hadOf = (
	prefix: string,
	prefixes: AsyncResult.AsyncResult<{ readonly former: ReadonlyArray<string> }, unknown>,
): ReadonlyArray<string> => [prefix, ...(Option.getOrUndefined(stillOpen(prefixes))?.former ?? [])]

/** What every conversation found by its words shows: the line that holds them. */
const saidHit = (said: Found["said"][number], query: string) => ({
	id: said.session,
	key: "",
	line: markedParts(said.line, query),
	archived: said.archived,
	rank: said.archived ? ARCHIVED_SAID : SAID,
})

const groupsOf = (
	found: Found | undefined,
	prefix: string,
	/** every prefix a key may name an issue by: a search for ACME-12 still finds it under KIRA */
	had: ReadonlyArray<string>,
	query: string,
	people: ReadonlyArray<Person>,
	/** where a message in a channel was said: "in # general", or "with Sam" in a direct one */
	saidWhere: (home: { readonly id: string; readonly title: string }) => string,
	/** what the board's search does not read, found here by name: the tables and the channels */
	byNames: Named = NOTHING_NAMED,
): ReadonlyArray<Group> => {
	if (found === undefined) {
		return []
	}
	// the issue a key names comes first, as the board puts it
	const number = numberIn(query)
	const named = number === undefined || !namesAnIssueAmong(query, had) ? undefined : number
	const namedSessions = sessionsAsked(
		byNames.sessions,
		query,
		found.issues.find((issue) => issue.number === named)?.id,
	)
	const fromPrompts =
		byNames.prompts?.text === query.trim()
			? byNames.prompts.hits.filter((prompt) => !namedSessions.some((hit) => hit.id === prompt.id))
			: []
	const groups: ReadonlyArray<Group> = [
		{
			name: "Issues",
			hits: found.issues.flatMap((issue) =>
				placed(
					placeRoute(prefix, {
						type: "issue",
						id: issue.id,
						number: issue.number,
						title: issue.title,
					}),
					{
						id: issue.id,
						key: issueKey(prefix, issue),
						lead: issueLead(issue),
						title: issue.title,
						context: issueKey(prefix, issue),
						archived: issue.archived,
						rank: issue.number === named ? -1 : searchRank(issue, query),
					},
				),
			),
		},
		{
			name: "Projects",
			hits: found.projects.flatMap((project) =>
				placed(
					placeRoute(prefix, {
						type: "project",
						id: project.id,
						number: null,
						title: project.title,
					}),
					{
						id: project.id,
						key: "",
						lead: { icon: "cube", note: projectStatusLabel[project.status] },
						title: project.title,
						context: undefined,
						archived: project.archived,
						rank: searchRank(project, query),
					},
				),
			),
		},
		{
			name: "Docs",
			hits: found.docs.flatMap((doc) =>
				placed(
					placeRoute(prefix, {
						type: "doc",
						id: doc.id,
						number: null,
						title: doc.title,
						kind: doc.kind,
					}),
					{
						id: doc.id,
						key: "",
						lead:
							doc.icon === null
								? { icon: docIcon[doc.kind] }
								: { glyph: { _tag: "Text", text: doc.icon } },
						title: doc.title,
						// a design file and a doc may share a title: the kind tells them apart
						context:
							doc.kind === "design"
								? "Design"
								: doc.kind === "whiteboard"
									? "Whiteboard"
									: undefined,
						archived: doc.archived,
						// the line in plain words, as a message's is: a doc's text is stored as markdown
						...(doc.line === undefined
							? {}
							: { line: markedParts(saidIn(doc.line, people), query) }),
						rank: searchRank(doc, query),
					},
				),
			),
		},
		{
			name: "Rows",
			hits: found.rows.flatMap((row) =>
				placed(placeRoute(prefix, { type: "row", id: row.id, number: null, title: row.title }), {
					id: row.id,
					key: "",
					lead: { icon: "grid" },
					title: row.title === "" ? `A row of ${row.tableTitle}` : row.title,
					// rows of two tables may share a name: the table tells them apart
					context: `in ${row.tableTitle}`,
					archived: row.archived,
					// the cell that holds the words, when the name does not
					...(row.cell === null
						? {}
						: { line: markedParts(`${row.cell.column}: ${row.cell.line}`, query) }),
					rank: searchRank(row, query),
				}),
			),
		},
		{
			name: "Tables",
			hits: byName(byNames.tables, query).flatMap((table) =>
				placed(
					placeRoute(prefix, { type: "table", id: table.id, number: null, title: table.title }),
					{
						id: table.id,
						key: "",
						lead: { icon: "grid" },
						title: table.title,
						context: undefined,
						archived: table.archived,
						rank: searchRank(table, query),
					},
				),
			),
		},
		{
			name: "Channels",
			// a direct conversation has no name of its own to find it by
			hits: byName(
				byNames.channels.filter((channel) => !channel.direct),
				query,
			).flatMap((channel) =>
				placed(
					placeRoute(prefix, {
						type: "channel",
						id: channel.id,
						number: null,
						title: channel.title,
					}),
					{
						id: channel.id,
						key: "",
						lead: { icon: "chat" },
						title: channelName(channel.title),
						context: undefined,
						archived: channel.archived,
						rank: searchRank(channel, query),
					},
				),
			),
		},
		{
			name: "Coding sessions",
			hits: [
				...namedSessions.map((session): Hit => ({
					id: session.id,
					href: codeSessionHref(session.id),
					key: "",
					lead: { icon: "branch" },
					title: session.title === "" ? "Session" : session.title,
					// the same titles come again: how it stands tells them apart, and its pull request
					context:
						session.pull === null
							? SHOWN[standingOf(session)].word
							: `#${session.pull}, ${SHOWN[standingOf(session)].word.toLowerCase()}`,
					archived: session.archived,
					rank: searchRank(session, query),
				})),
				...fromPrompts.map((hit): Hit => ({
					id: hit.id,
					href: codeSessionHref(hit.id),
					title: hit.title || "Session",
					lead: { icon: "branch" },
					archived: false,
					key: "",
					line: [{ text: `Original prompt · ${hit.excerpt}`, marked: false }],
					context: undefined,
					rank: SAID,
				})),
				...found.said
					.filter(
						({ bot, session }) =>
							bot === null &&
							!namedSessions.some((hit) => hit.id === session) &&
							!fromPrompts.some((hit) => hit.id === session),
					)
					.map((said) => ({
						...saidHit(said, query),
						href: codeSessionHref(said.session, said.turn),
						title: said.title || "Session",
						lead: { icon: "branch" as const },
						context: undefined,
					})),
			].slice(0, EACH),
		},
		{
			name: "Chats with bots",
			hits: found.said.flatMap((said) =>
				said.bot === null
					? []
					: [
							{
								...saidHit(said, query),
								// one bot's part of a group is read in the group
								href:
									said.group === null
										? AppRoute.BotChat.href({
												params: { id: said.session },
												search: said.turn === null ? {} : { turn: said.turn },
											})
										: botGroupHref(
												said.group,
												said.turn === null ? undefined : groupTurn(said.session, said.turn),
											),
								title: said.title || "Chat",
								lead: { icon: "bot" as const },
								context: `with ${said.bot.name}`,
							},
						],
			),
		},
		{
			name: "Views",
			hits: byName(
				byNames.views.map((view) => ({ ...view, title: view.name, archived: false })),
				query,
			).map((view) => ({
				id: view.id,
				href: AppRoute.View.href({ params: { id: view.id }, search: {} }),
				key: "",
				lead: { icon: "filter" },
				title: view.title,
				context: undefined,
				archived: false,
				rank: searchRank(view, query),
			})),
		},
		{
			name: "Dashboards",
			hits: byName(byNames.dashboards, query).map((dashboard) => ({
				id: dashboard.id,
				href: AppRoute.Dashboard.href({ params: { id: dashboard.id } }),
				key: "",
				lead: { icon: "chart" },
				title: dashboard.title,
				context: undefined,
				archived: dashboard.archived,
				rank: searchRank(dashboard, query),
			})),
		},
		{
			name: "Bots",
			hits: byName(
				byNames.bots.map((bot) => ({ ...bot, title: bot.name, archived: false })),
				query,
			).map((bot) => ({
				id: bot.id,
				href: bot.chat === null ? hostedBotHref(bot.id) : botChatHref(bot.chat),
				key: "",
				lead: { icon: "bot" },
				title: bot.title,
				context: botContext(bot, byNames.bots),
				archived: false,
				rank: searchRank(bot, query),
			})),
		},
		{
			name: "Automations",
			hits: found.automations.flatMap((automation) =>
				placed(
					placeRoute(prefix, {
						type: "automation",
						id: automation.id,
						number: null,
						title: automation.title,
					}),
					{
						id: automation.id,
						key: "",
						lead: { icon: "flow" },
						title: automation.title,
						context: undefined,
						archived: automation.archived,
						rank: searchRank(automation, query),
					},
				),
			),
		},
		{
			name: "Messages",
			hits: found.messages.flatMap((message) =>
				// where it was said: on an issue, a project, a doc or a row, or in a channel with the
				// message's thread beside it
				placed(
					message.homeNumber === null && message.homeType === "channel"
						? AppRoute.Channel({ params: { id: message.home }, search: { thread: message.id } })
						: placeRoute(prefix, {
								type: message.homeNumber === null ? message.homeType : "issue",
								id: message.home,
								number: message.homeNumber,
								title: message.homeTitle,
							}),
					{
						id: message.id,
						key: "",
						lead: { icon: "chat" },
						title: excerpt(message.body, query, people),
						context:
							message.homeNumber !== null
								? `on ${prefix}-${message.homeNumber}`
								: message.homeType === "channel"
									? saidWhere({ id: message.home, title: message.homeTitle })
									: message.homeType === "project"
										? `on ${message.homeTitle}`
										: `in ${message.homeTitle}`,
						// on an archived record: found, said to be archived, and below what stands
						archived: message.homeArchived,
						// found by its words, never by a title
						rank: message.homeArchived ? ARCHIVED_SAID : SAID,
					},
					message.id,
				),
			),
		},
	]
	// each group as high as its best hit; the board gives each kind in its order already
	return groups.filter((group) => group.hits.length > 0).toSorted((a, b) => bestOf(a) - bestOf(b))
}

/** A coding session the palette finds, with the number of the pull request open from its branch. */
type SessionNamed = CodeSessionListed & { readonly pull: number | null }

/** What a session is found by beside its title: its branch, and its pull request's number. */
const alsoCalled = (session: SessionNamed): string =>
	[
		branchOf(session.id),
		session.place !== null && "branch" in session.place ? session.place.branch : "",
		session.pull === null ? "" : `#${session.pull}`,
	].join(" ")

/**
 * The sessions asked for, as many as the palette shows of a kind: by the words of the title, the
 * branch and the pull request's number together, or the ones that work on the issue a key names.
 */
const sessionsAsked = (
	sessions: ReadonlyArray<SessionNamed>,
	query: string,
	issue: string | undefined,
): ReadonlyArray<SessionNamed> =>
	inSearchOrder(
		sessions.filter(
			(session) =>
				(issue !== undefined && session.issue === issue) ||
				holdsEachWord(`${session.title} ${alsoCalled(session)}`, query),
		),
		query,
	).slice(0, EACH)

/** What the palette finds by name itself, from the lists it reads. */
interface Named {
	readonly tables: ReadonlyArray<{
		readonly id: string
		readonly title: string
		readonly archived: boolean
	}>
	readonly channels: ReadonlyArray<ChannelListed>
	readonly sessions: ReadonlyArray<SessionNamed>
	readonly prompts?: typeof PromptMatches.Type | undefined
	/** the reader's saved issue views, and the shared ones */
	readonly views: ReadonlyArray<{ readonly id: string; readonly name: string }>
	readonly dashboards: ReadonlyArray<{
		readonly id: string
		readonly title: string
		readonly archived: boolean
	}>
	/** each with the reader's conversation with it, once there is one */
	readonly bots: ReadonlyArray<{
		readonly id: string
		readonly name: string
		readonly chat: string | null
	}>
}

type NamedBot = Named["bots"][number]

const botContext = (bot: NamedBot, bots: Named["bots"]) => {
	const others = bots.filter((other) => other.id !== bot.id && other.name === bot.name)
	if (others.length === 0) {
		return undefined
	}
	const destination = bot.chat === null ? "Bot overview" : "Your chat"
	if (others.every((other) => (other.chat === null) !== (bot.chat === null))) {
		return destination
	}
	const suffix = bot.id.slice(-6)
	const label = others.some((other) => other.id.endsWith(suffix)) ? bot.id : suffix
	return `${destination} · ${label}`
}

const NOTHING_NAMED: Named = {
	tables: [],
	channels: [],
	sessions: [],
	views: [],
	dashboards: [],
	bots: [],
}

/**
 * The records whose title holds every word asked, in search order and as many as the palette
 * shows of a kind, as the board's search finds the rest. None for no words.
 */
const byName = <A extends { readonly title: string; readonly archived: boolean }>(
	records: ReadonlyArray<A>,
	query: string,
): ReadonlyArray<A> =>
	inSearchOrder(
		records.filter((record) => holdsEachWord(record.title, query)),
		query,
	).slice(0, EACH)

/** A hit where its record opens; none for a record with no page of its own. */
const placed = (
	route: PlaceRoute | undefined,
	hit: Omit<Hit, "href">,
	/** a message: its page opens at it, as an inbox notice of it does */
	at: string | null = null,
): ReadonlyArray<Hit> =>
	route === undefined ? [] : [{ ...hit, href: `${AppRoute.print(route)}${atMessage(at)}` }]

const bestOf = (group: Group) => Math.min(...group.hits.map((hit) => hit.rank))

const styles = stylex.create({
	railButton: {
		display: "grid",
		placeItems: "center",
		width: 32,
		height: 32,
		padding: 0,
		borderRadius: 8,
		borderWidth: 0,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		cursor: "pointer",
		// drawn 32px like the bar's other buttons; a finger gets 44px around its middle
		position: "relative",
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	dialog: { alignSelf: "start", marginBlockStart: "14vh" },
	input: {
		width: "100%",
		boxSizing: "border-box",
		height: 48,
		paddingInline: 16,
		borderWidth: 0,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		outline: "none",
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.prose,
	},
	results: { listStyle: "none", margin: 0, padding: 6, display: "flex", flexDirection: "column" },
	result: {
		display: "flex",
		alignItems: "center",
		gap: 10,
		height: density.row,
		paddingInline: 10,
		borderRadius: 6,
		color: color.fg,
		textDecoration: "none",
		fontSize: font.base,
		fontWeight: 500,
		// the active row is lit, by the keys or the pointer: one row at a time
		backgroundColor: "transparent",
		outline: "none",
		cursor: "pointer",
	},
	active: { backgroundColor: color.hover },
	// holds the dialog's keys without a box of its own
	keys: { display: "contents" },
	command: {
		width: "100%",
		borderWidth: 0,
		fontFamily: "inherit",
		textAlign: "start",
		cursor: "pointer",
	},
	mark: { display: "grid", placeItems: "center", width: 16, flexShrink: 0, color: color.muted },
	// an issue's key, at the row's end: never broken over two lines
	key: { minWidth: 64, textAlign: "end" },
	title: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	context: {
		marginInlineStart: "auto",
		flexShrink: 0,
		maxWidth: "40%",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.muted,
		fontWeight: 400,
	},
	archived: { flexShrink: 0, whiteSpace: "nowrap", color: color.muted, fontWeight: 400 },
	// a hit with a line under its title is as tall as the two
	withLine: { height: "auto", minHeight: density.row, paddingBlock: 6 },
	stack: { display: "flex", flexDirection: "column", flexGrow: 1, minWidth: 0, gap: 2 },
	line: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.muted,
		fontSize: font.sm,
		fontWeight: 400,
	},
	// the words asked, in the line: bolder, not a fill, so the row's own light is not lost
	found: { backgroundColor: "transparent", color: color.fg, fontWeight: 600 },
	groups: { display: "flex", flexDirection: "column", maxHeight: "60vh", overflowY: "auto" },
	group: {
		margin: 0,
		paddingBlockStart: 10,
		paddingInline: 16,
		color: color.muted,
		fontSize: font.base,
		fontWeight: 500,
	},
	note: { margin: 0, paddingBlock: 14, paddingInline: 16, color: color.muted, fontSize: font.base },
})

const listed = <A>(read: Read<ReadonlyArray<A>>) =>
	Option.getOrElse(stillOpen(read), (): ReadonlyArray<A> => [])

const ActsAt = Schema.Union([
	Schema.Struct({ section: Schema.Literal("Code"), session: Schema.NullOr(Schema.String) }),
	Schema.Struct({
		section: Schema.Literal("Bots"),
		bot: Schema.NullOr(Schema.String),
		chat: Schema.NullOr(Schema.String),
	}),
])

const availableActs = (
	at: typeof ActsAt.Type | null | undefined,
	queries: {
		readonly me: Read<{ readonly email: string }>
		readonly session: Read<{ readonly session: { readonly id: string; readonly owner: string } }>
		readonly bots: Read<ReadonlyArray<HostedBot>>
		readonly shared: Read<ReadonlyArray<HostedBot>>
		readonly chats: Read<ReadonlyArray<BotChat>>
	},
): ActsHere | null => {
	if (at === undefined || at === null) {
		return null
	}
	if (at.section === "Code") {
		const session = Option.getOrUndefined(stillOpen(queries.session))?.session
		const mine = session?.owner === Option.getOrUndefined(stillOpen(queries.me))?.email
		return { section: "Code", open: session?.id === at.session ? (mine ? "mine" : "team") : null }
	}
	const chat = listed(queries.chats).some(({ id }) => id === at.chat)
	const bot =
		listed(queries.bots).some(({ id }) => id === at.bot) ||
		listed(queries.shared).some(({ id }) => id === at.bot)
	return { section: "Bots", open: chat ? "chat" : bot ? "bot" : null }
}

/** What is found by name, as far as it is read; none while a list is on its way or could not be read. */
const namedOf = (queries: {
	readonly tables: Read<Named["tables"]>
	readonly channels: Read<Named["channels"]>
	readonly sessions: Read<ReadonlyArray<CodeSessionListed>>
	readonly prompts: Read<typeof PromptMatches.Type>
	readonly views: Read<Named["views"]>
	readonly dashboards: Read<Named["dashboards"]>
	readonly archivedDashboards: Read<Named["dashboards"]>
	readonly pulls: Read<{ readonly pulls: ReadonlyArray<SessionPull>; readonly seen: number }>
	readonly bots: Read<ReadonlyArray<HostedBot>>
	readonly shared: Read<ReadonlyArray<HostedBot>>
	readonly chats: Read<ReadonlyArray<BotChat>>
}): Named => {
	const open =
		Option.getOrUndefined(stillOpen(queries.pulls))?.pulls ?? ([] as ReadonlyArray<SessionPull>)
	const chats = listed(queries.chats)
	return {
		tables: listed(queries.tables),
		channels: listed(queries.channels),
		prompts: Option.getOrUndefined(stillOpen(queries.prompts)),
		sessions: listed(queries.sessions).map((session) => ({
			...session,
			pull: open.find((each) => each.session === session.id)?.number ?? null,
		})),
		views: listed(queries.views),
		dashboards: [...listed(queries.dashboards), ...listed(queries.archivedDashboards)],
		bots: [...listed(queries.bots), ...listed(queries.shared)].map(({ id, name }) => ({
			id,
			name,
			chat: chats.find((chat) => chat.bot === id && chat.main === true)?.id ?? null,
		})),
	}
}

/**
 * Where a message in a channel was said, from what the search has read: "in # general", or "with
 * Sam" for a direct conversation, named by the reader's others in it.
 */
const saidWhereBy =
	(queries: {
		readonly channels: AsyncResult.AsyncResult<ReadonlyArray<ChannelListed>, unknown>
		readonly me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>
		readonly people: Parameters<typeof peopleOf>[0]
	}) =>
	(home: { readonly id: string; readonly title: string }) => {
		const channel = Option.getOrElse(stillOpen(queries.channels), () => []).find(
			(each) => each.id === home.id,
		)
		return channel?.direct === true
			? `with ${directName(
					channel.members,
					Option.getOrUndefined(stillOpen(queries.me))?.email ?? null,
					peopleOf(queries.people),
				)}`
			: `in ${channelName(home.title)}`
	}

type Read<A> = AsyncResult.AsyncResult<A, unknown>

/** The issue whose page is open, once read. */
const openIssue = <I>(issue: Read<{ readonly issue: I }>) =>
	Option.map(stillOpen(issue), (detail) => detail.issue)

/**
 * The open issue's commands, the actions palette's own: assign, status, priority, project; in a
 * step, its choices. None where no issue is open.
 */
const commandsOf = (
	queries: {
		readonly issue: Parameters<typeof openIssue<DetailedIssue>>[0]
		readonly me: Read<{ readonly email: string }>
		readonly people: Parameters<typeof peopleOf>[0]
		readonly projects: Parameters<typeof liveProjectsOf>[0]
		readonly labels: Read<ReadonlyArray<Label>>
	},
	step: SearchStep,
	looking: boolean,
): ReadonlyArray<PaletteEntry> =>
	// New channel's step has no issue's commands: it takes a name
	Option.match(step === "channel" ? Option.none() : openIssue(queries.issue), {
		onNone: () => [],
		onSome: (issue) => {
			const people = peopleOf(queries.people)
			const me = Option.getOrUndefined(stillOpen(queries.me))?.email
			const entries = paletteEntries(
				{
					items: [issue.id],
					step: step === "channel" ? "commands" : step,
					query: "",
					highlight: 0,
				},
				[issue],
				people,
				people.find((person) => person.email === me),
				liveProjectsOf(queries.projects),
				labelsOf(queries.labels),
			)
			// for one who may only look, what copies its link, key or branch name
			return looking ? entries.filter(({ does }) => "copy" in does) : entries
		},
	})

/**
 * A row of the palette: one of the open issue's commands, one offered on every page, or what the
 * search found.
 */
type Row =
	| { readonly entry: PaletteEntry }
	| { readonly command: ShellCommand }
	| { readonly hit: Hit }

/**
 * The palette's rows in the order shown: the open issue's commands, those of every page whose
 * words match, then each group's hits.
 */
const rowsOf = (
	commands: ReadonlyArray<PaletteEntry>,
	shell: ReadonlyArray<ShellCommand>,
	groups: ReadonlyArray<Group>,
): ReadonlyArray<Row> => [
	...commands.map((entry) => ({ entry })),
	...shell.map((command) => ({ command })),
	...groups.flatMap((group) => group.hits.map((hit) => ({ hit }))),
]

/** The commands of every page shown: in a step, none, its choices alone are picked there. */
const shellShown = (
	step: SearchStep,
	query: string,
	record: OnRecord | null,
	here: ActsHere | null,
	looking: boolean,
): ReadonlyArray<ShellCommand> =>
	// for a viewer, only the ones that go somewhere
	step === "commands"
		? commandsMatching(query, looking ? null : record, looking ? null : here).filter(
				(each) => !looking || each.id.startsWith("go:"),
			)
		: []

/** The record the page is of: the one its address holds, or the open issue once it is read. */
const recordHere = (
	props: { readonly record?: OnRecord | null },
	issue: Read<{ readonly issue: { readonly id: string } }>,
): OnRecord | null =>
	props.record ??
	Option.match(openIssue(issue), {
		onNone: () => null,
		onSome: ({ id }) => ({ on: "issue", record: id }),
	})

/** The active row's place among `count` rows: the last when the rows grew fewer. */
const activeOf = (active: number, count: number) => Math.max(0, Math.min(active, count - 1))

/**
 * The keys that move the active row among `count`, round at the ends: what Search moves by, and
 * what the keys sheet lists (`IN_SEARCH`).
 */
const ROW_KEYS: ReadonlyArray<{
	readonly key: string
	readonly does: string
	readonly to: (active: number, count: number) => number
}> = [
	{ key: "ArrowDown", does: "The next in the list", to: (active, count) => (active + 1) % count },
	{
		key: "ArrowUp",
		does: "The one before in the list",
		to: (active, count) => (active - 1 + count) % count,
	},
	{ key: "Home", does: "The first in the list", to: () => 0 },
	{ key: "End", does: "The last in the list", to: (_active, count) => count - 1 },
]

/** Where a key moves the active row among `count`; undefined for any other key. */
const movedBy = (key: string, active: number, count: number): number | undefined =>
	count === 0 ? undefined : ROW_KEYS.find((row) => row.key === key)?.to(active, count)

/** Search's own keys while it is open, for the keys sheet: its moves, and what Enter, Backspace and Escape do. */
export const IN_SEARCH: ReadonlyArray<KeymapEntry> = [
	...ROW_KEYS.map(({ key, does }) => ({ keys: [key.toLowerCase()], does })),
	{ keys: ["enter"], does: "Open the one highlighted" },
	{ keys: ["backspace"], does: "In a command's step, with nothing typed: back to the commands" },
	{ keys: ["escape"], does: "Close Search" },
]

/** The active row is in sight: the list scrolls to it as the keys move past its edge. */
const ActiveInView = Mount.make(
	"Search.ActiveInView",
	{ args: { active: Schema.Int } },
	(node: HTMLElement, _args, changes) => {
		const show = () => {
			// a page drawn where nothing scrolls (a test's) has no such method
			node.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "nearest" })
		}
		return Stream.runForEach(changes, () => Effect.sync(() => queueMicrotask(show))).pipe(
			Effect.as(Component.noop),
		)
	},
)

/** Search's field: focused as Search opens (`focusOpened`). */
const SearchField = Html.ref("Search.field", "input")

/** How the palette closes: back where it was opened from, or away to a page a hit opened. */
const Leaving = Schema.Literals(["back", "away"]).pipe(
	Schema.withDecodingDefaultKey(Effect.succeed("back" as const)),
)

const SearchShown = Html.component({
	name: "Search",
	// the pieces' words: kira's, from the shell
	reads: { looking: lookingSource, locale: localeSource },
	// `active`: the row Enter opens, by its place among the rows shown (see rowsOf)
	model: Schema.Struct({
		open: Schema.Boolean,
		query: Schema.String,
		lookup: Schema.Literals(["typing", "list", "open"]).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed("list" as const)),
		),
		step: SearchStep,
		active: Schema.Int,
		/**
		 * Where focus goes as it closes: back to the rail's button, or left on the page a hit opened,
		 * so the button does not take it from there. A page kept by an earlier build: back.
		 */
		leaving: Leaving,
	}),
	// the issue whose page is open, by its number: its commands come first
	props: Schema.Struct({
		issue: Schema.optionalKey(Schema.NullOr(Schema.Int)),
		/** the record the page is of, where it is no issue */
		record: Schema.optionalKey(Schema.NullOr(OnRecord)),
		/** the section with acts of its own that is open, and whether one of its sessions or bots is */
		acts: Schema.optionalKey(Schema.NullOr(ActsAt)),
	}),
	message: SearchMessage,
	queries: {
		preferences: ownKeysQuery,
		me: { query: GetMe, args: () => ({}) },
		// the prefixes issues had: a key of an old one still names its issue
		prefixes: { query: WorkspacePrefixOf, args: () => ({}) },
		// who a message found mentions, by name
		people: { query: People, args: ({ model }) => (model.open ? {} : undefined) },
		// a message's channel by name; a direct conversation's, by who else is in it
		channels: { query: Channels, args: ({ model }) => (model.open ? {} : undefined) },
		// the tables, found by name here: the board's search reads their rows, not them; those inside
		// a doc too, each opening as its own page
		tables: {
			query: TablesOf,
			args: ({ model }) => (model.open ? { archived: true, inDocs: true } : undefined),
		},
		// coding sessions and bots, found by name here: the board's search reads neither
		prompts: {
			query: CodePromptSearch,
			args: ({ model }) => {
				const text = model.query.trim()
				return model.open &&
					model.step === "commands" &&
					model.lookup !== "typing" &&
					promptWords(text)
					? { text }
					: undefined
			},
			dropPrevious: true,
			onChange: () => SearchMessage.Submitted({ afterRead: true }),
		},
		session: {
			query: CodeGet,
			args: ({ model, props }) =>
				model.open && props.acts?.section === "Code" && props.acts.session !== null
					? { id: props.acts.session }
					: undefined,
		},
		sessions: { query: TeamCodeSessions, args: ({ model }) => (model.open ? {} : undefined) },
		// saved views and dashboards, found by name here: the board's search reads neither
		views: { query: ViewsOf, args: ({ model }) => (model.open ? {} : undefined) },
		dashboards: { query: DashboardsOf, args: ({ model }) => (model.open ? {} : undefined) },
		archivedDashboards: {
			query: DashboardsOf,
			args: ({ model }) => (model.open ? { archived: true } : undefined),
		},
		pulls: { query: SessionPulls, args: ({ model }) => (model.open ? {} : undefined) },
		bots: { query: HostedBots, args: ({ model }) => (model.open ? {} : undefined) },
		shared: { query: HostedBotsShared, args: ({ model }) => (model.open ? {} : undefined) },
		chats: { query: BotChatsMine, args: ({ model }) => (model.open ? {} : undefined) },
		// the open issue, for its commands; and where it can be moved
		issue: {
			query: IssueGet,
			args: ({ model, props }) =>
				model.open && typeof props.issue === "number" ? { number: props.issue } : undefined,
		},
		projects: {
			query: Projects,
			args: ({ model, props }) => (model.open && typeof props.issue === "number" ? {} : undefined),
		},
		// every label, so one archived since it was put on still shows, to take off
		labels: {
			query: LabelsOf,
			args: ({ model, props }) =>
				model.open && typeof props.issue === "number" ? ALL_LABELS : undefined,
		},
		// Asked of the server as the person types, and only while the dialog is open.
		found: {
			query: Everything,
			args: ({ model }) =>
				model.open && model.step === "commands" && model.lookup !== "typing"
					? { text: model.query.trim(), take: EACH }
					: undefined,
			dropPrevious: true,
			onChange: () => SearchMessage.Submitted({ afterRead: true }),
		},
	},
}).make({
	init: () => ({
		open: false,
		query: "",
		lookup: "list" as const,
		step: "commands" as const,
		active: 0,
		leaving: "back" as const,
	}),
	// Ctrl K (⌘K on a Mac) opens it from anywhere, a text field too.
	subscriptions: ($) => [
		// Both searches wait for typing to pause. Enter starts them at once.
		$.model.open &&
			$.model.lookup === "typing" &&
			Subscription.make("search-pause", $.model.query, () =>
				Stream.fromEffect(Effect.as(Effect.sleep("150 millis"), SearchMessage.Paused())),
			),
		HtmlSubscription.keySequences(
			ownPresses(ownKeysOf($), [
				{ ...SEARCH_KEY, message: SearchMessage.ChangedOpen({ open: true }) },
			]),
		),
	],
	update: ($, message) => {
		const commands = () => commandsOf($.queries, $.model.step, lookingOf($))
		/** a command's answer: said only when the board refused it */
		const refusal = (reason: string | null) =>
			reason === null
				? $.model
				: $.evolve({}).send(ToastProvider, failedToast("search:command", reason))
		const choose = (entry: PaletteEntry) => {
			if ("step" in entry.does) {
				return $.evolve({ step: entry.does.step, query: "", active: 0 })
			}
			const shown = Option.getOrUndefined(openIssue($.queries.issue))
			if (shown === undefined) {
				return $.model
			}
			const runs = paletteRuns(
				entry.does,
				[{ request: ON_THE_MENU, shown }],
				prefixShown($.queries.me),
			)
			// labels stay open for the next, as a picker of several does; the rest are done
			return (
				"label" in entry.does
					? $.evolve({ query: "" })
					: // done on the page, which keeps the focus: not the rail's Search button it was opened from
						$.evolve({ open: false, query: "", step: "commands", active: 0, leaving: "away" })
			).run(...runs.map(({ run }) => run))
		}
		/** a new doc, design or whiteboard, made and opened as the Docs sidebar's New does */
		const making = (kind: "doc" | "design" | "whiteboard") =>
			CreateDoc.make({ doc: { kind, title: UNTITLED } }).pipe(
				Command.match({
					onSuccess: (doc) => SearchMessage.Made({ kind, id: doc.id, reason: null }),
					onFailure: (failure) =>
						SearchMessage.Made({ kind, id: null, reason: failureText(failure) }),
				}),
			)
		/** a command of every page: the palette closes and it is done */
		const runShell = (command: ShellCommand) => {
			// the page it opens keeps the focus
			const away = $.evolve({
				open: false,
				query: "",
				step: "commands",
				active: 0,
				leaving: "away",
			})
			switch (command.does._tag) {
				case "Go":
					return away.run(FollowLink.make({ href: command.does.href }).pipe(Command.asNoop))
				case "NewDoc":
					return away.run(making("doc"))
				case "NewDesign":
					return away.run(making("design"))
				case "NewWhiteboard":
					return away.run(making("whiteboard"))
				case "NewChannel":
					return $.evolve({ step: "channel", query: "", active: 0 })
				// the shell's dialog of this record's automations opens and takes the focus
				case "RunAutomation": {
					const of = recordHere($.props, $.queries.issue)
					return of === null ? away : away.run(Command.asNoop(AskAutomationsOn.make({ of })))
				}
				// the section's keys hear it, and do it as the key does
				case "Act":
					return away.run(Command.asNoop(AskPageAct.make({ act: command.does.act })))
				// the issue's menu of ways to link opens
				case "Relation":
					return away.run(Command.asNoop(AskRelation.make({})))
				case "StartSession":
					return Option.match(openIssue($.queries.issue), {
						onNone: () => away,
						onSome: (issue) =>
							away.run(
								Router.push(
									AppRoute,
									AppRoute.CodeFromIssue({
										params: { key: issueKey(prefixShown($.queries.me), issue) },
									}),
								).pipe(Command.asNoop),
							),
					})
				// the page's New issue opens and takes the focus
				case "NewIssue":
					return away.run(Command.asNoop(AskNewIssue.make({})))
			}
		}
		/** the name typed in New channel's step: made, and opened once it is */
		const makeChannel = () => {
			const title = $.model.query.trim()
			return title === ""
				? $.model
				: $.evolve({ open: false, query: "", step: "commands", active: 0, leaving: "away" }).run(
						CreateChannel.make({ title }).pipe(
							Command.match({
								onSuccess: (channel) =>
									SearchMessage.Made({ kind: "channel", id: channel.id, reason: null }),
								onFailure: (failure) =>
									SearchMessage.Made({ kind: "channel", id: null, reason: failureText(failure) }),
							}),
						),
					)
		}
		return SearchMessage.match(message, {
			ChangedOpen: ({ open }) => {
				const next = $.evolve({
					open,
					query: "",
					lookup: "list",
					step: "commands",
					active: 0,
					leaving: "back",
				})
				// opened, the field has focus in this same turn, so the letters typed after ⌘K land there
				return open && !$.model.open ? next.run(focusOpened(SearchField)) : next
			},
			// new words, new rows: the first is the one Enter opens
			Typed: ({ query }) =>
				$.evolve({
					query,
					active: 0,
					lookup: $.model.step === "commands" && query.trim() !== "" ? "typing" : "list",
				}),
			Paused: () => ($.model.lookup === "typing" ? $.evolve({ lookup: "list" }) : $.model),
			SteppedBack: () => $.evolve({ step: "commands", query: "", lookup: "list", active: 0 }),
			Moved: ({ to }) =>
				$.evolve({ active: to, lookup: $.model.lookup === "open" ? "list" : $.model.lookup }),
			Chose: ({ id }) => {
				const entry = commands().find((e) => e.id === id)
				return entry === undefined ? $.model : choose(entry)
			},
			Made: ({ kind, id, reason }) =>
				id === null
					? $.send(
							ToastProvider,
							failedToast(`search:new-${kind}`, `The new ${kind} was not made`, reason),
						)
					: $.run(
							Router.push(
								AppRoute,
								kind === "doc"
									? AppRoute.Doc({ params: { id } })
									: kind === "design"
										? AppRoute.Design({ params: { id } })
										: kind === "whiteboard"
											? AppRoute.Whiteboard({ params: { id } })
											: AppRoute.Channel({ params: { id } }),
							).pipe(Command.asNoop),
						),
			Ran: ({ id }) => {
				const command = shellShown(
					$.model.step,
					$.model.query,
					recordHere($.props, $.queries.issue),
					availableActs($.props.acts, $.queries),
					lookingOf($),
				).find((each) => each.id === id)
				return command === undefined ? $.model : runShell(command)
			},
			EditSettled: ({ reason }) => refusal(reason),
			ManySettled: ({ settled }) =>
				refusal(settled.find((each) => each.reason !== null)?.reason ?? null),
			CopySettled: ({ title, copied }) =>
				$.send(
					ToastProvider,
					showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
				),
			Submitted: ({ afterRead }) => {
				if (
					afterRead &&
					(!$.model.open || $.model.lookup !== "open" || $.model.step !== "commands")
				) {
					return $.model
				}
				if ($.model.step === "channel") {
					return makeChannel()
				}
				const prefix = prefixShown($.queries.me)
				const rows = rowsOf(
					shownEntries(commands(), $.model.query),
					shellShown(
						$.model.step,
						$.model.query,
						recordHere($.props, $.queries.issue),
						availableActs($.props.acts, $.queries),
						lookingOf($),
					),
					$.model.step === "commands"
						? groupsOf(
								Option.getOrUndefined(stillOpen($.queries.found)),
								prefix,
								hadOf(prefix, $.queries.prefixes),
								$.model.query,
								peopleOf($.queries.people),
								saidWhereBy($.queries),
								namedOf($.queries),
							)
						: [],
				)
				const row = rows[activeOf($.model.active, rows.length)]
				// A command that appeared while the results were loading was never selected.
				if (afterRead && row !== undefined && !("hit" in row)) {
					return $.evolve({ lookup: "list" })
				}
				// the active row: a command is done, a hit is opened
				if (row !== undefined && "entry" in row) {
					return choose(row.entry)
				}
				if (row !== undefined && "command" in row) {
					return runShell(row.command)
				}
				if ($.model.step !== "commands") {
					return $.model
				}
				// a key names one issue, read by its number: never another whose words hold the number,
				// nor a hit left from what was typed before the search caught up. Moved off the first
				// row, the row picked is opened instead.
				const number = numberIn($.model.query)
				const key =
					$.model.active !== 0 ||
					number === undefined ||
					!namesAnIssueAmong($.model.query, hadOf(prefix, $.queries.prefixes))
						? undefined
						: issueKey(prefix, { number })
				const lit = row !== undefined && "hit" in row ? row.hit : undefined
				const named = rows.flatMap((each) =>
					"hit" in each && each.hit.key === key ? [each.hit.href] : [],
				)[0]
				// a bare number is a word too: with no issue of that number found, the row that shows it
				const href =
					key === undefined ||
					(named === undefined && lit !== undefined && showsNumber(lit, $.model.query))
						? lit?.href
						: (named ?? AppRoute.IssueByKey.href({ params: { key } }))
				if (href === undefined) {
					const words = $.model.query.trim()
					const pending =
						AsyncResult.isInitial($.queries.found) ||
						(promptWords(words) && AsyncResult.isInitial($.queries.prompts))
					return $.evolve({ lookup: words !== "" && pending ? "open" : "list" })
				}
				// followed as its link is, #message and all; the page it opens keeps the focus
				return $.evolve({ open: false, query: "", active: 0, leaving: "away" }).run(
					FollowLink.make({ href }).pipe(Command.asNoop),
				)
			},
		})
	},
	view: (h, model) => {
		const shown = Option.getOrUndefined(openIssue(h.queries.issue))
		const commands = ownEntries(
			ownKeysOf(h),
			shownEntries(commandsOf(h.queries, model.step, lookingOf(h)), model.query),
		)
		const stepping = model.step !== "commands"
		// in a step, what the field asks for
		const asked = model.step === "commands" ? ASKS : stepHint(model.step)
		const groups = stepping
			? []
			: groupsOf(
					Option.getOrUndefined(stillOpen(h.queries.found)),
					prefixShown(h.queries.me),
					hadOf(prefixShown(h.queries.me), h.queries.prefixes),
					model.query,
					peopleOf(h.queries.people),
					saidWhereBy(h.queries),
					namedOf(h.queries),
				)
		const shell = shellShown(
			model.step,
			model.query,
			recordHere(h.props, h.queries.issue),
			availableActs(h.props.acts, h.queries),
			lookingOf(h),
		)
		// every row by its place: the field names the active one, which Enter opens
		const rows = rowsOf(commands, shell, groups)
		const active = activeOf(model.active, rows.length)
		const placeOf = new Map<PaletteEntry | ShellCommand | Hit, number>(
			rows.map((row, index) => [
				"entry" in row ? row.entry : "command" in row ? row.command : row.hit,
				index,
			]),
		)
		const listId = h.id("search-results")
		const optionId = (index: number) => `${listId}-${index}`
		/** A row's own attributes: its place, whether it is the active one, and the pointer moving it there. */
		const option = (index: number) => ({
			id: optionId(index),
			role: "option" as const,
			"aria-selected": index === active ? ("true" as const) : ("false" as const),
			tabindex: "-1",
		})
		const commandView = (entry: PaletteEntry) => {
			const index = placeOf.get(entry) ?? 0
			return h.li
				.key(entry.id)
				.attrs({ role: "presentation" })
				.children(
					h.button
						.attrs({
							type: "button",
							...option(index),
							// a label the issue has: checked, and picking it takes it off
							"aria-checked":
								entry.checked === undefined ? undefined : entry.checked ? "true" : "false",
							...sx(styles.result, styles.command, index === active && styles.active),
						})
						.on("pointermove", SearchMessage.Moved({ to: index }))
						.on("click", SearchMessage.Chose({ id: entry.id }))
						.children(
							// the words name it; the mark only shows it
							h.span
								.attrs({ "aria-hidden": "true", ...sx(styles.mark) })
								.children(
									entry.glyph === "none"
										? NoOne(h, entry.label, 14)
										: entry.glyph !== undefined
											? GlyphView(h, entry.glyph, 14)
											: entry.icon !== undefined
												? FrameIcon(h, entry.icon, 14)
												: "–",
								),
							h.span.attrs(sx(styles.title)).children(entry.label),
							// the key that does it on the issue's page; a step's choices are picked here
							!stepping && entry.key !== undefined
								? h.span.attrs(sx(styles.context)).children(Kbd(h, entry.key.toUpperCase()))
								: null,
							entry.checked === true
								? h.span.attrs(sx(styles.context)).children(FrameIcon(h, "check", 14))
								: null,
						),
				)
		}
		const commandsPart =
			shown === undefined || commands.length === 0
				? null
				: h.section
						.key("commands")
						.attrs({
							role: "group",
							"aria-label": `Commands for ${issueKey(prefixShown(h.queries.me), shown)}`,
						})
						.children(
							h.h3
								.attrs({ "aria-hidden": "true", ...sx(styles.group) })
								.children(issueKey(prefixShown(h.queries.me), shown)),
							h.ul
								.attrs({ role: "presentation", ...sx(styles.results) })
								.children(commands.map(commandView)),
						)
		// the commands of every page: an icon and its words, as the issue's commands are drawn
		const shellView = (command: ShellCommand) => {
			const index = placeOf.get(command) ?? 0
			return h.li
				.key(command.id)
				.attrs({ role: "presentation" })
				.children(
					h.button
						.attrs({
							type: "button",
							...option(index),
							...sx(styles.result, styles.command, index === active && styles.active),
						})
						.on("pointermove", SearchMessage.Moved({ to: index }))
						.on("click", SearchMessage.Ran({ id: command.id }))
						.children(
							h.span
								.attrs({ "aria-hidden": "true", ...sx(styles.mark) })
								.children(FrameIcon(h, command.icon, 14)),
							h.span.attrs(sx(styles.title)).children(command.label),
							// the key that does it outside Search
							command.key === undefined
								? null
								: h.span
										.attrs(sx(styles.context))
										.children(
											Kbd(h, keyFor(ownKeysOf(h), command.keyId, command.key).toUpperCase()),
										),
						),
				)
		}
		const shellPart =
			shell.length === 0
				? null
				: h.section
						.key("shell")
						.attrs({ role: "group", "aria-label": "Commands" })
						.children(
							h.h3.attrs({ "aria-hidden": "true", ...sx(styles.group) }).children("Commands"),
							h.ul
								.attrs({ role: "presentation", ...sx(styles.results) })
								.children(shell.map(shellView)),
						)
		// one shape for every kind: what it is, its title, then where it is, dim
		const hitView = (hit: Hit) => {
			const index = placeOf.get(hit) ?? 0
			return h.li
				.key(hit.id)
				.attrs({ role: "presentation" })
				.children(
					h.a
						.attrs({
							href: hit.href,
							...option(index),
							...sx(
								styles.result,
								hit.line !== undefined && styles.withLine,
								index === active && styles.active,
							),
						})
						.on("pointermove", SearchMessage.Moved({ to: index }))
						.on("click", SearchMessage.ChangedOpen({ open: false }))
						.children(
							h.span
								.attrs({
									"aria-hidden": "true",
									title: "note" in hit.lead ? hit.lead.note : undefined,
									...sx(styles.mark),
								})
								.children(
									"glyph" in hit.lead
										? GlyphView(h, hit.lead.glyph, 14)
										: FrameIcon(h, hit.lead.icon, 14),
								),
							hit.line === undefined
								? h.span.attrs(sx(styles.title)).children(hit.title)
								: h.span
										.attrs(sx(styles.stack))
										.children(
											h.span.attrs(sx(styles.title)).children(hit.title),
											h.span
												.attrs(sx(styles.line))
												.children(
													hit.line.map((part, at) =>
														part.marked
															? h.mark.key(`${at}`).attrs(sx(styles.found)).children(part.text)
															: part.text,
													),
												),
										),
							hit.context === undefined
								? null
								: hit.key === ""
									? h.span.attrs(sx(styles.context)).children(hit.context)
									: RecordKey(h, hit.context, styles.key),
							hit.archived ? h.span.attrs(sx(styles.archived)).children("Archived") : null,
						),
				)
		}
		// nothing typed yet: what the board's search reads, under the commands, so it is never bare
		const asks = h.p
			.key("asks")
			.attrs(sx(styles.note))
			.children(
				`Type words from a title, a doc or a message, or an issue's key like ${issueKey(prefixShown(h.queries.me), { number: 12 })}.`,
			)
		// the field keeps the focus while the keys move through its list: said as such, so a screen
		// reader reads each row as it is reached. A channel's name is only typed: it has no list
		const listed =
			stepping && model.step === "channel"
				? {}
				: ({
						role: "combobox",
						"aria-haspopup": "listbox",
						"aria-autocomplete": "list",
						"aria-expanded": rows.length === 0 ? "false" : "true",
						"aria-controls": rows.length === 0 ? undefined : listId,
					} as const)
		return Dialog(h, {
			key: "search",
			open: model.open,
			onOpenChange: (open) => SearchMessage.ChangedOpen({ open }),
			title: "Search",
			hideTitle: true,
			size: "md",
			style: styles.dialog,
			trigger: (dialog) =>
				dialog
					.trigger(
						h.button.attrs({
							type: "button",
							"aria-label": "Search",
							title: "Search",
							...sx(styles.railButton),
						}),
					)
					.children(FrameIcon(h, "search", 16)),
			onSubmit: SearchMessage.Submitted({ afterRead: false }),
			focusOnClose: model.leaving === "away" ? "stay" : "trigger",
			children: h.div
				.attrs(sx(styles.keys))
				// Backspace with nothing typed goes back from a step to the commands, from the field or
				// from a choice just picked. A key goes to the nearest handler, so this one also answers
				// the dialog's own Cmd/Ctrl+Enter, which would otherwise not be heard from in here.
				// The arrows, Home and End move the active row; the focus stays in the field.
				.on(
					"keydown",
					({ key, meta, ctrl, composing }) => {
						// a key the input method is using is the input method's
						if (composing) {
							return undefined
						}
						if (key === "Enter" && (meta || ctrl)) {
							return SearchMessage.Submitted({ afterRead: false })
						}
						if (key === "Backspace" && stepping && model.query === "") {
							return SearchMessage.SteppedBack()
						}
						const to = movedBy(key, active, rows.length)
						return to === undefined ? undefined : SearchMessage.Moved({ to })
					},
					{ preventDefault: true },
				)
				.children(
					h.input
						.attrs({
							type: "search",
							name: "query",
							placeholder: stepping
								? asked
								: shown === undefined
									? ASKS
									: "Type a command or search…",
							"aria-label": stepping ? asked : "Search",
							autocomplete: "off",
							autofocus: "",
							...listed,
							"aria-activedescendant": rows.length === 0 ? undefined : optionId(active),
							...sx(styles.input),
						})
						.ref(SearchField)
						.value(model.query)
						.on("input", ({ value }) => SearchMessage.Typed({ query: value })),
					stepping
						? model.step === "channel"
							? // what Enter makes, as the channels list will name it
								h.p
									.attrs({ role: "status", ...sx(styles.note) })
									.children(
										model.query.trim() === ""
											? "Type the channel's name, then Enter."
											: `Enter makes ${channelName(model.query.trim().replace(/^#\s*/u, ""))}.`,
									)
							: commands.length === 0
								? h.p.attrs(sx(styles.note)).children("Nothing matches.")
								: h.div
										.attrs({
											id: listId,
											role: "listbox",
											"aria-label": asked,
											...sx(styles.groups),
										})
										.onMount(ActiveInView({ active }))
										.children(commandsPart)
						: groups.length === 0 && commandsPart === null && shellPart === null
							? model.query.trim() === ""
								? asks
								: h.p
										.attrs(sx(styles.note))
										.children(
											readFailed(h.queries.found) ||
												(promptWords(model.query.trim()) && readFailed(h.queries.prompts))
												? NotLoaded(h, { key: "not-loaded", props: { what: "the results" } })
												: AsyncResult.isInitial(h.queries.found) ||
													  (promptWords(model.query.trim()) &&
															AsyncResult.isInitial(h.queries.prompts))
													? "Searching…"
													: "Nothing matches.",
										)
							: h.div
									.attrs({
										id: listId,
										role: "listbox",
										"aria-label": "Results",
										...sx(styles.groups),
									})
									.onMount(ActiveInView({ active }))
									.children(
										commandsPart,
										shellPart,
										...groups.map((group) =>
											h.section
												.key(group.name)
												.attrs({ role: "group", "aria-label": group.name })
												.children(
													h.h3
														.attrs({ "aria-hidden": "true", ...sx(styles.group) })
														.children(group.name),
													h.ul
														.attrs({ role: "presentation", ...sx(styles.results) })
														.children(group.hits.map(hitView)),
												),
										),
									),
					// the commands listed with nothing typed: what else it finds, under them
					!stepping && model.query.trim() === "" && rows.length > 0 ? asks : null,
				),
		})
	},
})

/** The palette, with the clipboard its copy commands use, and what makes a channel. */
export const Search = SearchShown.pipe(
	Component.provide(
		Layer.mergeAll(
			CopyText.layer,
			// New channel's, as Chat's sidebar makes one
			CreateChannel.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
		),
	),
)
