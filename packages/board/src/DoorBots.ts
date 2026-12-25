import { cardOf } from "./Approvals.ts"
import { linesOf, WHY_IT_ASKS } from "./ApprovalWords.ts"
import type { Board } from "./Board.ts"
import { dollars } from "./BotBudgets.ts"
import { siblingIdOf } from "./BotSiblings.ts"
import { priceAsked } from "./DoorModels.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import type { Command, DoorCall } from "./DoorSchemas.ts"
import type { BotSiblingChange, HostedBot } from "./HostedBots.ts"
import type { Actor } from "./Values.ts"

// What a bot asks its person before it makes, changes or retires another of their bots: always,
// trusted or not, and the whole of it on the card (BotSiblings.ts says what it may not ask at all).

type BotCommand = Extract<Command, "BotMake" | "BotChange" | "BotRetire">
export const isBotCommand = (command: Command): command is BotCommand =>
	command === "BotMake" || command === "BotChange" || command === "BotRetire"

/** A question to a bot's person: the command's input as it will run, what it asks to do, and the card's words. */
interface BotAsked {
	readonly input: string
	readonly does: string
	readonly shown: string
}

const marked = (mark: string, lines: ReadonlyArray<string>) =>
	lines.map((line) => `${mark} ${line}`)

/** Two texts as one, line by line: what goes, what comes in its place, and what stays around it. */
const changedLines = (before: string, after: string): string => {
	const [was, now] = [before.split("\n"), after.split("\n")]
	const most = Math.min(was.length, now.length)
	let top = 0
	while (top < most && was[top] === now[top]) {
		top += 1
	}
	let end = 0
	while (end < most - top && was[was.length - 1 - end] === now[now.length - 1 - end]) {
		end += 1
	}
	return [
		...marked(" ", now.slice(0, top)),
		...marked("-", was.slice(top, was.length - end)),
		...marked("+", now.slice(top, now.length - end)),
		...marked(" ", now.slice(now.length - end)),
	].join("\n")
}

/** A bot's new instructions on its card: what goes of the ones it has, and what comes. */
export const instructionsCard = (now: string, to: string, why: string | null = null): string =>
	cardOf(
		[
			["What it should do", "- goes, + comes"],
			[WHY_IT_ASKS, why],
		],
		changedLines(now, to.trim()),
	)

type Field = readonly [label: string, value: string | null]

// What a card says of a bot as it stands. These lines are read again as the yes is given: a limit
// may have been taken off since, or a bot shared.

const limitField = (
	board: Pick<Board, "botBudgets">,
	maker: Pick<HostedBot, "id" | "name">,
): Field => {
	const limit = board.botBudgets.limitOf(maker.id)
	return [
		"Limit",
		limit === null
			? `None, as ${maker.name} has none`
			: `${dollars(limit)} a month of its own, as ${maker.name} has`,
	]
}

const sharedFields = (
	to: Pick<HostedBot, "shared">,
	now: BotSiblingChange,
): ReadonlyArray<Field> => [
	[
		"Shared",
		to.shared && (now.name !== undefined || now.emoji !== undefined || now.model !== undefined)
			? "Your teammates use it too: what it is called, looks like and runs on changes for them at once"
			: null,
	],
	[
		"What it should do",
		now.instructions === undefined
			? null
			: to.shared
				? "Kept as a draft until you publish it, as it is shared. - goes, + comes"
				: "- goes, + comes",
	],
]

const retireField = (to: Pick<HostedBot, "shared">): Field => [
	"Shared",
	to.shared ? "Your teammates use it too: it stops for them as well" : null,
]

const changeOf = (board: Pick<Board, "siblings">, input: unknown, actor: Actor) => {
	const { bot, look, base, ...given } = decode(Acts.BotChange.input, input)
	return {
		base,
		...board.siblings.planChange(
			bot,
			{ ...given, base, ...(look === undefined ? {} : { emoji: look }) },
			actor,
		),
	}
}

const RUNS_ON = "Runs on"
const engineField = ({ engine }: Pick<HostedBot, "engine">): Field => [
	RUNS_ON,
	engine === null ? null : `Your own computer, with ${engine.name}`,
]

/** The lines and the words of a card that are read again, as they would be written now. */
export interface Rests {
	readonly lines: ReadonlyArray<string>
	readonly said?: string
	/** a line the card may not have either, by its label */
	readonly without?: string
}

/** The lines of a card its yes rests on, as they would be written now. */
export const botRests = (
	board: Pick<Board, "siblings" | "botBudgets">,
	command: BotCommand,
	input: unknown,
	actor: Actor,
): Rests => {
	switch (command) {
		case "BotMake":
			return { lines: linesOf(cardOf([limitField(board, board.siblings.planMake(actor))])).head }
		case "BotChange": {
			const { to, now } = changeOf(board, input, actor)
			return {
				lines: linesOf(cardOf([engineField(to), ...sharedFields(to, now)])).head,
				...(to.engine === null ? { without: RUNS_ON } : {}),
			}
		}
		case "BotRetire": {
			const to = board.siblings.planRetire(decode(Acts.BotRetire.input, input).bot, actor)
			return { lines: linesOf(cardOf([retireField(to)])).head }
		}
	}
}

/** What its person is asked; undefined where there is nothing to ask, as the command changes nothing more. */
export const botAsked = (
	board: Pick<Board, "siblings" | "botBudgets">,
	command: BotCommand,
	input: unknown,
	{ actor, models }: Pick<DoorCall, "actor" | "models">,
	key: string,
): BotAsked | undefined => {
	switch (command) {
		case "BotMake": {
			if (board.siblings.madeBefore(siblingIdOf(key), actor.by)) {
				return undefined
			}
			const given = decode(Acts.BotMake.input, input)
			const maker = board.siblings.planMake(actor)
			const price = priceAsked(
				given.model === undefined ? [] : [given.model],
				null,
				models,
				"the usual one",
			)
			return {
				input: JSON.stringify(given),
				does: "make a new bot",
				shown: cardOf(
					[
						["Name", given.name],
						["Look", given.look],
						["Model", given.model],
						["Price", price],
						limitField(board, maker),
						["Starts with", "No apps, no changes in kira, and a yes from you before each step"],
					],
					given.instructions,
				),
			}
		}
		case "BotChange": {
			const { base, to, told, now } = changeOf(board, input, actor)
			if (Object.keys(now).length === 0) {
				return undefined
			}
			const price = priceAsked(
				now.model === undefined || now.model === null ? [] : [now.model],
				to.model,
				models,
			)
			return {
				// the bot by its id: a name may be another's by the time they answer. Of the rest, only what
				// the card shows: a field given as it stands now would undo what they change before they answer
				input: JSON.stringify({
					bot: to.id,
					name: now.name,
					look: now.emoji,
					model: now.model,
					instructions: now.instructions,
					base: now.instructions === undefined ? undefined : base,
				}),
				does: `change ${to.name}`,
				shown: cardOf(
					[
						["Bot", to.name],
						engineField(to),
						["Name", now.name],
						["Look", now.emoji],
						["Model", now.model],
						["Price", price],
						...sharedFields(to, now),
					],
					now.instructions === undefined ? undefined : changedLines(told, now.instructions),
				),
			}
		}
		case "BotRetire": {
			const to = board.siblings.planRetire(decode(Acts.BotRetire.input, input).bot, actor)
			return {
				input: JSON.stringify({ bot: to.id }),
				does: `retire ${to.name}`,
				shown: cardOf([
					["Bot", to.name],
					retireField(to),
					["Then", "It does nothing more. You can bring it back from your bots"],
				]),
			}
		}
	}
}
