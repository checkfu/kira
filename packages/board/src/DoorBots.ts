import { unseenWritten } from "./Approvals.ts"
import type { Board } from "./Board.ts"
import { dollars } from "./BotBudgets.ts"
import { siblingIdOf } from "./BotSiblings.ts"
import { priceAsked } from "./DoorModels.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import type { Command, DoorCall } from "./DoorSchemas.ts"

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

const onOneLine = (text: string) => unseenWritten(text.replaceAll(/\s+/gu, " "))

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
	const marked = (mark: string, lines: ReadonlyArray<string>) =>
		lines.map((line) => `${mark} ${unseenWritten(line)}`)
	return [
		...marked(" ", now.slice(0, top)),
		...marked("-", was.slice(top, was.length - end)),
		...marked("+", now.slice(top, now.length - end)),
		...marked(" ", now.slice(now.length - end)),
	].join("\n")
}

const card = (
	fields: ReadonlyArray<readonly [label: string, value: string | null | undefined]>,
	text?: string,
): string =>
	[
		...fields.flatMap(([label, value]) =>
			value === undefined || value === null ? [] : [`${label}: ${onOneLine(value)}`],
		),
		...(text === undefined ? [] : ["", text]),
	].join("\n")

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
			const limit = board.botBudgets.limitOf(maker.id)
			const price = priceAsked(
				given.model === undefined ? [] : [given.model],
				null,
				models,
				"the usual one",
			)
			return {
				input: JSON.stringify(given),
				does: "make a new bot",
				shown: card(
					[
						["Name", given.name],
						["Look", given.look],
						["Model", given.model],
						["Price", price],
						[
							"Limit",
							limit === null
								? `None, as ${maker.name} has none`
								: `${dollars(limit)} a month of its own, as ${maker.name} has`,
						],
						["Starts with", "No apps, no changes in kira, and a yes from you before each step"],
					],
					unseenWritten(given.instructions),
				),
			}
		}
		case "BotChange": {
			const { bot, look, base, ...given } = decode(Acts.BotChange.input, input)
			const { to, told, now } = board.siblings.planChange(
				bot,
				{ ...given, base, ...(look === undefined ? {} : { emoji: look }) },
				actor,
			)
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
				shown: card(
					[
						["Bot", to.name],
						["Runs on", to.engine === null ? null : `Your own computer, with ${to.engine.name}`],
						["Name", now.name],
						["Look", now.emoji],
						["Model", now.model],
						["Price", price],
						[
							"Shared",
							to.shared &&
							(now.name !== undefined || now.emoji !== undefined || now.model !== undefined)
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
				shown: card([
					["Bot", to.name],
					["Shared", to.shared ? "Your teammates use it too: it stops for them as well" : null],
					["Then", "It does nothing more. You can bring it back from your bots"],
				]),
			}
		}
	}
}
