import { CARRIED_ON_WORDS, isCarryOn } from "@kira/board/CarryOn"
import type { Made } from "@kira/board/ChatMade"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { runCardOf } from "@kira/board/ConversationRuns"
import type { Cost } from "@kira/board/Costs"
import * as stylex from "@stylexjs/stylex"
import { Html } from "effect/ui/html"
import { footerState, turnKeeper } from "../CodeRun.ts"
import type { Turn } from "../CodeRun.ts"
import { costOfTurn, costWords } from "../CostWords.ts"
import { withLinks } from "../KeyLinks.ts"
import type { PersonaState } from "../ui/uicontext/components/Persona.ts"
import { Prose } from "../ui/uicontext/components/Prose.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { ToolCallGroup } from "../ui/uicontext/components/ToolCallGroup.ts"
import type { ToolCall } from "../ui/uicontext/components/ToolCallGroup.ts"
import { TurnFooter } from "../ui/uicontext/components/TurnFooter.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { spoken } from "./CallWords.ts"
import { BotFace } from "./Face.ts"
import type { Faced } from "./Face.ts"
import { MadeCards } from "./Made.ts"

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
	suggested: { margin: 0, fontSize: font.sm, color: color.muted },
	// Kira carrying a turn on at the service's cap: a quiet line, never a person's bubble
	carriedOn: {
		alignSelf: "flex-start",
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
	},
	/** a task's or a watch's run, which Kira sent: not the person's words */
	runCard: {
		alignSelf: "flex-start",
		maxInlineSize: "min(85%, 560px)",
		paddingInline: space.lg,
		paddingBlock: space.sm,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontSize: font.sm,
		color: color.muted,
	},
	runWords: { margin: 0, marginBlockStart: space.xs, whiteSpace: "pre-wrap", color: color.fg },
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
	text: { fontSize: font.base, lineHeight: 1.6, color: color.fg, minWidth: 0 },
})

/**
 * What a bot wrote, as Markdown, with each issue key and web address in its words a link: the
 * same links a thread's messages have.
 */
const written = <M>(h: Html.H<M>, body: string, prefix: string) => {
	const linked = (text: string) => h.span.children(...withLinks(h, text, prefix))
	return Prose(h, body, { views: { Text: (_h, node) => linked(node.value) } })
}

/** The cards of what a group of calls made, or nothing where they made nothing. */
const madeCards = <M>(h: Html.H<M>, key: string, made: ReadonlyArray<Made>) =>
	made.length === 0 ? null : MadeCards(h, { key, props: { made } })

/** Who answers: the bot, and its name where more than one may. */
export interface Answerer {
	readonly bot: Faced
	readonly name?: string | undefined
}

/**
 * What a group says over an answer in place of the words the bot was sent, which carry Kira's own:
 * what its person wrote and to whom, or whose suggestion it was that this bot answers.
 */
export type Opening =
	| { readonly _tag: "Wrote"; readonly to: string; readonly words: string }
	| { readonly _tag: "Suggested"; readonly to: string; readonly by: string }

type TextItem = Extract<Turn["items"][number], { readonly _tag: "Text" }>
type ToolsItem = Extract<Turn["items"][number], { readonly _tag: "Tools" }>

/** A turn with all it shows: who answers, what its groups of calls say, and what each made in Kira. */
export interface ShownTurn {
	readonly id: string
	readonly turn: Turn
	readonly cost: Cost | null
	readonly answerer: Answerer | undefined
	readonly opening: Opening | undefined
	readonly parts: ReadonlyArray<
		| { readonly item: TextItem }
		| {
				readonly item: ToolsItem
				readonly calls: ReadonlyArray<ToolCall>
				readonly made: ReadonlyArray<Made>
		  }
	>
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
		/** what a group of calls made or changed in Kira */
		readonly madeOf: (calls: ReadonlyArray<{ readonly id: string }>) => ReadonlyArray<Made>
		readonly answerer: Answerer | undefined
		readonly openings?: ReadonlyMap<string, Opening> | undefined
	},
): ReadonlyArray<ShownTurn> =>
	keptTurns(
		events,
		turns.map((turn, index) => ({
			id: turn.id,
			turn,
			cost: costOfTurn(of.costs, turn, turns[index + 1]),
			answerer: of.answerer,
			opening: of.openings?.get(turn.id),
			parts: turn.items.map((item) =>
				item._tag === "Text"
					? { item }
					: {
							item,
							calls: item.calls.map((call) => spoken(call, of.tools.get(call.id) ?? null)),
							made: of.madeOf(item.calls),
						},
			),
		})),
	)

/** What a person said, on their side of a conversation. */
const saidView = <M>(h: Html.H<M>, words: string) =>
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
					h.p.attrs(sx(turnLook.to)).children(`To ${opening.to}`),
					saidView(h, opening.words),
				)
		: h.p
				.attrs(sx(turnLook.suggested))
				.children(`${opening.to} was asked to answer, on ${opening.by}'s suggestion.`)

/** What a turn under a group's words is called. */
export const openingLabel = (opening: Opening): string =>
	opening._tag === "Wrote"
		? `To ${opening.to}: ${opening.words.split("\n")[0] ?? ""}`
		: `${opening.to}, on ${opening.by}'s suggestion`

/** One turn: all it shows is in what it is given, so it is drawn again only when that changes. */
export const turnView = <M>(
	h: Html.H<M>,
	{ turn, cost, parts, answerer, opening }: ShownTurn,
	chat: string,
	last: boolean,
	prefix: string,
) => {
	const answer = [...turn.items].reverse().find((item) => item._tag === "Text")
	const elapsed = Date.parse(turn.endedAt ?? turn.lastAt) - Date.parse(turn.startedAt)
	const run = runCardOf(turn.prompt)
	return h.article
		.key(turn.id)
		.ref(TurnAt.at(turn.id))
		.attrs({
			"aria-label": `Turn: ${opening === undefined ? (turn.prompt.split("\n")[0] ?? "") : openingLabel(opening)}`,
			...sx(turnLook.turn),
		})
		.children(
			opening !== undefined
				? openingView(h, opening)
				: isCarryOn(turn.prompt)
					? h.div.attrs(sx(turnLook.carriedOn)).children(CARRIED_ON_WORDS)
					: run !== undefined
						? h.div
								.attrs({
									"aria-label": `${run.what}: ${run.title}, ${run.at}`,
									...sx(turnLook.runCard),
								})
								.children(
									h.span.children(`${run.what}: ${run.title}, ${run.at}`),
									run.rest !== "" &&
										h.details.children(
											h.summary.children("What it was asked"),
											h.p.attrs(sx(turnLook.runWords)).children(run.rest),
										),
								)
						: saidView(h, turn.prompt),
			// who answers, above its answer: thinking until it does anything, working while it does
			answerer !== undefined &&
				answererView(
					h,
					answerer,
					turn.state !== "running" ? "idle" : turn.items.length === 0 ? "thinking" : "working",
				),
			parts.map((part) =>
				!("calls" in part)
					? h.div
							.key(part.item.id)
							.attrs(sx(turnLook.text))
							.children(written(h, part.item.body, prefix))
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
			(turn.state !== "running" || last) &&
				TurnFooter(h, {
					key: `${chat}:${turn.id}`,
					elapsed: Math.max(0, Number.isNaN(elapsed) ? 0 : elapsed),
					at: turn.endedAt ?? undefined,
					// a bot's chat has nobody to give a yes: its turns are never `asked`, and read as stopped
					state: footerState(turn.state),
					...(turn.tokens > 0 ? { tokens: turn.tokens } : {}),
					...(cost === null
						? {}
						: { cost: cost._tag === "NotKnown" ? "cost not known" : costWords(cost) }),
					copy: answer?._tag === "Text" ? answer.body : undefined,
				}),
		)
}
