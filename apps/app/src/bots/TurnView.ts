import { groupTurn } from "../routes.ts"
import type { Hit } from "./Find.ts"
import type { Made } from "@kira/board/ChatMade"
import type { CodeEvent } from "@kira/board/CodeFeed"
import type { Cost } from "@kira/board/Costs"
import * as stylex from "@stylexjs/stylex"
import { Option } from "effect"
import { Html } from "effect/ui/html"
import { footerState, turnKeeper, workedFor } from "../CodeRun.ts"
import type { Turn } from "../CodeRun.ts"
import { costOfTurn, costWords } from "../CostWords.ts"
import { FailedReply } from "../FailedReply.ts"
import { withLinks } from "../KeyLinks.ts"
import { ABOUT_LINE, KiraLine, openedBy, openedLabel } from "../KiraSaid.ts"
import { QUOTABLE } from "../QuoteSelection.ts"
import { PicturesNotKept, SentFilesView, sentFileHref } from "../SentFiles.ts"
import { turnNote } from "../TurnNotes.ts"
import type { PersonaState } from "../ui/uicontext/components/Persona.ts"
import { codeBlockView, Prose } from "../ui/uicontext/components/Prose.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { ToolCallGroup } from "../ui/uicontext/components/ToolCallGroup.ts"
import type { ToolCall } from "../ui/uicontext/components/ToolCallGroup.ts"
import { TurnFooter } from "../ui/uicontext/components/TurnFooter.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { spoken } from "./CallWords.ts"
import { chartIn, chartView } from "./ChatChart.ts"
import { BotFace } from "./Face.ts"
import type { Faced } from "./Face.ts"
import { MadeCards } from "./Made.ts"
import { Listen } from "./Listen.ts"
import { BotReactions } from "./Reactions.ts"

// A turn of a bot's chat as it is read: what it was asked, the bot's face, what it did (each run of
// calls folded to a line) and what it said. A bot's own chat and a group's page draw the same one.

/** A turn, for what a command's row brings into view. */
export const TurnAt = Html.ref("BotChat.turn", "article")

export const turnLook = stylex.create({
	transcript: {
		display: "flex",
		flexDirection: "column",
		gap: space.xxl,
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlock: space.xxl,
		boxSizing: "border-box",
	},
	turn: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	// the bot's face over its answer, at the answer's own start
	answerer: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		marginBlockEnd: `calc(-1 * ${space.sm})`,
	},
	answererName: { fontSize: font.sm, fontWeight: 500, color: color.fg },
	// over what a person wrote in a group: who it went to
	to: {
		alignSelf: "flex-end",
		margin: 0,
		marginBlockEnd: `calc(-1 * ${space.sm})`,
		fontSize: font.sm,
		color: color.muted,
	},
	thinking: {
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
		minWidth: 0,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	suggested: { margin: 0, fontSize: font.sm, color: color.muted },
	prompt: {
		alignSelf: "flex-end",
		maxInlineSize: "min(85%, 560px)",
		paddingInline: space.lg,
		paddingBlock: space.md,
		borderRadius: corner.card,
		backgroundColor: color.raised,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontSize: font.base,
		lineHeight: 1.5,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	// a group of calls, and under it the cards of what they made
	calls: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	foot: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.md, minWidth: 0 },
	text: { fontSize: font.base, lineHeight: 1.6, color: color.fg, minWidth: 0 },
})

/**
 * What a bot wrote, as Markdown, with each issue key and web address in its words a link: the
 * same links a thread's messages have. A chart it wrote is drawn (ChatChart.ts).
 */
const written = <M>(
	h: Html.H<M>,
	key: string,
	body: string,
	prefixes: ReadonlyArray<string>,
	/** the answer is still coming in: a chart whose block is not all here yet says so */
	coming: boolean,
) => {
	const linked = (text: string) => h.span.children(...withLinks(h, text, prefixes))
	return Prose(h, body, {
		views: {
			Text: (_h, node) => linked(node.value),
			CodeBlock: (_h, block, index) => {
				const chart = chartIn(block.language, block.value)
				return chart !== undefined
					? chartView(h, `chart:${key}:${index}`, chart)
					: coming && Option.getOrNull(block.language) === "chart"
						? h.p.attrs(sx(turnLook.suggested)).children("Drawing a chart…")
						: codeBlockView(h, block)
			},
		},
	})
}

/** The cards of what a group of calls made, or nothing where they made nothing. */
const madeCards = <M>(h: Html.H<M>, key: string, made: ReadonlyArray<Made>) =>
	made.length === 0 ? null : MadeCards(h, { key, props: { made } })

/** Who answers: the bot, and its name where more than one may. */
interface Answerer {
	readonly bot: Faced
	readonly name?: string | undefined
}

/**
 * What a group says over an answer in place of the words the bot was sent, which carry kira's own:
 * what its person wrote and to whom, or whose suggestion it was that this bot answers.
 */
export type Opening =
	| {
			readonly _tag: "Wrote"
			readonly to: string
			readonly words: string
			/** kira chose who answers */
			readonly picked: boolean
			/** the same words are over the answer before this one: they are not drawn again */
			readonly again: boolean
	  }
	| { readonly _tag: "Suggested"; readonly to: string; readonly by: string }

type WordsItem = Extract<Turn["items"][number], { readonly _tag: "Text" | "Thinking" }>
type ToolsItem = Extract<Turn["items"][number], { readonly _tag: "Tools" }>

/** A turn with all it shows: who answers, what its groups of calls say, and what each made in kira. */
type ShownPart =
	| { readonly item: WordsItem }
	| {
			readonly item: ToolsItem
			readonly calls: ReadonlyArray<ToolCall>
			readonly made: ReadonlyArray<Made>
	  }

const THOUGHT_UNKEPT = "It thought first. The agent service doesn't keep the words."

interface ShownTurn {
	readonly anchor: string
	readonly id: string
	readonly turn: Turn
	readonly cost: Cost | null
	readonly answerer: Answerer | undefined
	readonly opening: Opening | undefined
	/** it thought, and its person, who reads that, is told the words are gone */
	readonly unkept: boolean
	readonly parts: ReadonlyArray<ShownPart>
}

/** A chat's turns, each the same object until something in it changes. */
const keptTurns = turnKeeper<ShownTurn>()

/** A chat's turns as they are drawn, each the same object as last time where nothing in it changed. */
export const shownTurns = (
	events: ReadonlyArray<CodeEvent>,
	turns: ReadonlyArray<Turn>,
	of: {
		/** the name of the tool each call called, by the call's id, as its event says it */
		readonly tools: ReadonlyMap<string, string | null>
		readonly costs: Parameters<typeof costOfTurn>[0]
		/** what a group of calls made or changed in kira */
		readonly madeOf: (calls: ReadonlyArray<{ readonly id: string }>) => ReadonlyArray<Made>
		readonly answerer: Answerer | undefined
		readonly groupChat?: string
		readonly openings?: ReadonlyMap<string, Opening> | undefined
		/** its person reads what it thinks too */
		readonly thinking?: boolean
	},
): ReadonlyArray<ShownTurn> =>
	keptTurns(
		events,
		turns.map((turn, index) => ({
			id: turn.id,
			anchor: of.groupChat === undefined ? turn.id : groupTurn(of.groupChat, turn.id),
			turn,
			cost: costOfTurn(of.costs, turn, turns[index + 1]),
			answerer: of.answerer,
			opening: of.openings?.get(turn.id),
			unkept: of.thinking === true && turn.thought === true,
			// a bot's chat has what it said and the calls it made, and what it thought where its person
			// asked for that: a coding session's approvals are drawn by its own page
			parts: turn.items.flatMap<ShownPart>((item) =>
				item._tag === "Text" || (item._tag === "Thinking" && of.thinking === true)
					? [{ item }]
					: item._tag === "Tools"
						? [
								{
									item,
									calls: item.calls.map((call) => spoken(call, of.tools.get(call.id) ?? null)),
									made: of.madeOf(item.calls),
								},
							]
						: [],
			),
		})),
	)

/** What a person said, on their side of a conversation. */
export const saidView = <M>(h: Html.H<M>, words: string) =>
	h.div.attrs(sx(turnLook.prompt)).children(words)

/** Who answers, above the answer: the face, and the name where more than one bot may. */
export const answererView = <M>(h: Html.H<M>, { bot, name }: Answerer, state: PersonaState) =>
	h.div
		.attrs(sx(turnLook.answerer))
		.children(
			BotFace(h, { bot, size: "sm", state }),
			name !== undefined && h.span.attrs(sx(turnLook.answererName)).children(name),
		)

/** A group's words over an answer. */
export const openingView = <M>(h: Html.H<M>, opening: Opening) =>
	opening._tag === "Wrote"
		? h.div
				.attrs(sx(turnLook.turn))
				.children(
					h.p
						.attrs(sx(turnLook.to))
						.children(opening.picked ? `kira picked ${opening.to}` : `To ${opening.to}`),
					!opening.again && saidView(h, opening.words),
				)
		: h.p
				.attrs(sx(turnLook.suggested))
				.children(`${opening.to} was asked to answer, on ${opening.by}'s suggestion.`)

/** What a turn under a group's words is called. */
export const openingLabel = (opening: Opening): string =>
	opening._tag === "Wrote"
		? `To ${opening.to}: ${opening.words.split("\n")[0] ?? ""}`
		: `${opening.to}, on ${opening.by}'s suggestion`

/**
 * What a person may do with the words that began their last turn: send them again, or change them
 * first. The same functions each time, so a turn is not drawn again for them.
 */
interface TurnMoves<M> {
	readonly pin?: (turn: string, pinned: boolean) => M
	readonly again: (words: string) => M
	readonly edit: (words: string) => M
	/** the turn's answer, to be quoted in a reply */
	readonly quote: (answer: string) => M
}

/**
 * What a turn that stopped at its spending limit adds to what it says: how the limit stands, and, for
 * the bot's own person, the link to where it is raised. `href` is null for one who is not its person.
 */
interface LimitFix {
	readonly words: string
	readonly href: string | null
}

const limitFixView = <M>(h: Html.H<M>, { words, href }: LimitFix) =>
	h.p
		.attrs(sx(turnLook.suggested))
		.children(words, href !== null && [" ", h.a.attrs({ href }).children("Raise the limit")])

/** In the footer's place, under a turn cut off on a computer that is not connected. */
const CUT_OFF_AWAY = "Its computer is away, so how this ended isn't known yet."

/** One turn: all it shows is in what it is given, so it is drawn again only when that changes. */
export const turnView = <M>(
	h: Html.H<M>,
	{ anchor, turn, cost, parts, answerer, opening, unkept }: ShownTurn,
	chat: string,
	last: boolean,
	/** the workspace's issue prefixes, now and before (`keyPrefixes`) */
	prefixes: ReadonlyArray<string>,
	/** the conversation goes on: false for one only read, whose bot is retired */
	live: boolean,
	moves?: TurnMoves<M>,
	/** the words of the last turn are on their way again: no second press until they are heard */
	sending = false,
	/**
	 * How a stop at a spending limit stands, and where it is put right (null for one who cannot): only that
	 * turn says it. Two plain values, not one object, so a turn is not drawn again for each reading.
	 */
	limitWords?: string,
	limitHref?: string | null,
	hit?: Hit,
	pinned?: boolean,
	/** the bot is on a call, which does the speaking: no answer is read aloud beside it */
	calling = false,
	/** the time now, for a turn at work */
	now: number | null = null,
	/** the computer it ran on is not connected: how a turn cut off there ended is not known yet */
	away = false,
) => {
	// under words never read stands only that they were not
	const answer =
		turn.neverBegun === true
			? undefined
			: [...turn.items].reverse().find((item) => item._tag === "Text")
	const lost = away && turn.cutOff === true
	const opened = openedBy(turn)
	// the last turn, begun by a person: its words go again as they were
	const again =
		live &&
		moves !== undefined &&
		last &&
		opening === undefined &&
		opened._tag === "Person" &&
		opened.words.trim() !== ""
			? moves.again(opened.words)
			: undefined
	// a failed reply has its own button for it, once; the footer's is for an answer that was given
	const retry = turn.failure !== undefined && !sending ? again : undefined
	return h.article
		.key(turn.id)
		.ref(TurnAt.at(turn.id))
		.attrs({
			id: "reply-" + anchor,
			"aria-label": opening === undefined ? openedLabel(opened) : `Turn: ${openingLabel(opening)}`,
			...sx(turnLook.turn),
		})
		.children(
			hit !== undefined &&
				h.p
					.attrs(sx(turnLook.suggested))
					.children(
						hit.text.slice(Math.max(0, hit.start - 40), hit.start),
						h.mark.children(hit.match),
						hit.text.slice(hit.start + hit.match.length, hit.start + hit.match.length + 40),
					),
			opening !== undefined
				? openingView(h, opening)
				: opened._tag === "kira"
					? KiraLine(h, opened)
					: // words and pictures alone: the pictures are what it says
						opened.words.trim() !== "" && saidView(h, opened.words),
			opening === undefined &&
				turn.files !== undefined &&
				SentFilesView(h, turn.files, (path) => sentFileHref("bot", chat, path)),
			opening === undefined && turn.pictures !== undefined && PicturesNotKept(h, turn.pictures),
			// on a group's page the group says it for itself
			opening === undefined &&
				turn.about !== undefined &&
				KiraLine(h, { line: ABOUT_LINE, words: turn.about }),
			// who answers, above its answer: thinking until it does anything, working while it does
			answerer !== undefined &&
				answererView(
					h,
					answerer,
					turn.state !== "running" ? "idle" : turn.items.length === 0 ? "thinking" : "working",
				),
			unkept && h.p.attrs(sx(turnLook.thinking)).children(THOUGHT_UNKEPT),
			parts.map((part) =>
				!("calls" in part)
					? part.item._tag === "Thinking"
						? h.details
								.key(part.item.id)
								.attrs(sx(turnLook.thinking))
								.children(h.summary.children("Thinking"), h.p.children(part.item.body))
						: h.div
								.key(part.item.id)
								.attrs({ ...QUOTABLE, ...sx(turnLook.text) })
								.children(
									written(
										h,
										`${chat}:${turn.id}:${part.item.id}`,
										part.item.body,
										prefixes,
										turn.state === "running",
									),
								)
					: h.div
							.key(part.item.id)
							.attrs(sx(turnLook.calls))
							.children(
								ToolCallGroup(h, {
									key: `${turn.id}:${part.item.id}`,
									props: {
										id: `${chat}:${turn.id}:${part.item.id}`,
										calls: part.calls,
										agentId: `bot-calls:${chat}:${turn.id}:${part.item.id}`,
									},
								}),
								madeCards(h, `made:${turn.id}:${part.item.id}`, part.made),
							),
			),
			turn.limit === true &&
				limitWords !== undefined &&
				limitFixView(h, { words: limitWords, href: limitHref ?? null }),
			turn.failure !== undefined && FailedReply(h, turn.failure, turn.items, retry),
			turnNote(h, turn, last),
			lost && h.p.key("away").attrs(sx(turnLook.suggested)).children(CUT_OFF_AWAY),
			!lost &&
				(turn.state !== "running" || last) &&
				h.div.attrs(sx(turnLook.foot)).children(
					TurnFooter(h, {
						key: `${chat}:${turn.id}`,
						elapsed: workedFor(turn, now),
						at: turn.endedAt ?? undefined,
						// a bot's chat has nobody to give a yes: its turns are never `asked`, and read as stopped
						state: footerState(turn),
						...(turn.tokens > 0 ? { tokens: turn.tokens } : {}),
						...(cost === null
							? {}
							: { cost: cost._tag === "NotKnown" ? "cost not known" : costWords(cost) }),
						copy:
							turn.neverBegun === true
								? turn.prompt
								: answer?._tag === "Text"
									? answer.body
									: undefined,
						// any finished answer may be quoted in the next message
						...(live && moves !== undefined && answer?._tag === "Text" && answer.body.trim() !== ""
							? { quoted: moves.quote(answer.body) }
							: {}),
						...(moves?.pin !== undefined &&
						pinned !== undefined &&
						turn.state === "done" &&
						answer?._tag === "Text" &&
						answer.body.trim() !== ""
							? { pin: { on: pinned, pressed: moves.pin(turn.id, !pinned) } }
							: {}),
						// the last turn, begun by a person: its words go again as they were, or are changed first
						...(moves !== undefined && again !== undefined
							? {
									...(turn.failure === undefined ? { asked: again } : {}),
									edited: moves.edit(opened.words),
								}
							: {}),
						...(calling
							? {}
							: {
									listen: Listen(h, {
										key: `listen:${chat}:${turn.id}`,
										props: {
											chat,
											answer: turn.state === "done" && answer?._tag === "Text" ? answer.body : null,
										},
									}),
								}),
						beside:
							turn.state === "done" &&
							answer?._tag === "Text" &&
							answer.body.trim() !== "" &&
							BotReactions(h, {
								key: `marks:${chat}:${turn.id}`,
								props: { chat, turn: turn.id, answer: answer.body, can: live },
							}),
					}),
				),
		)
}
