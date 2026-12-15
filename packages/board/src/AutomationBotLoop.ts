import type { Schema } from "effect"
import type { Definition, Step } from "./Automations.ts"

// A loop whose step for each item is a bot's. The agent service's own loop runs requests and code
// alone, so Kira sends this one as steps that go round: one takes the next item, the bot works on
// it, and a test goes back while items are left, at most ten times, the most the service goes back.
// The loop's own name is the last of them, and answers what the service's loop does: what each item
// gave back, in order. The page draws one loop, and the run's page puts each bot under it.

type Loop = Extract<Step, { readonly kind: "loop" }>
type BotStep = Extract<Step, { readonly kind: "agent" }>

/** The most items a loop with a bot's step takes: the agent service goes back at most ten times. */
export const BOT_LOOP_MOST = 10

/** The steps that go round beside a loop, by what is put after its name. */
export const ITEM = "__item"
export const MORE = "__more"
export const BACK = "__back"

/** Which item a run failed at, as its line says it after its step's name, and as the page reads it. */
export const atItem = (at: number, of: number): string => `At item ${at} of ${of}.`
export const AT_ITEM = /^[a-z][a-z0-9_]*: At item (\d+) of (\d+)\. /u

/** A loop and the bot's step it runs for each item; undefined for any other step. */
export const botLoopOf = (
	definition: Definition,
	id: string,
): { readonly loop: Loop; readonly each: BotStep } | undefined => {
	const loop = definition.steps[id]
	const each = loop?.kind === "loop" ? definition.steps[loop.each] : undefined
	return loop?.kind === "loop" && each?.kind === "agent" ? { loop, each } : undefined
}

/** What is gathered before the first item, as the step that takes the items writes it. */
const NONE_GATHERED = "const kept = [];"

/** The script that takes a loop's items, going on after those that gave `gathered`. */
export const itemsKept = (script: unknown, gathered: ReadonlyArray<Schema.Json>) =>
	typeof script === "string" && script.includes(NONE_GATHERED)
		? // a function: an answer may hold "$&", which a replacement's text would read
			script.replace(NONE_GATHERED, () => `const kept = ${JSON.stringify(gathered)};`)
		: undefined

/** Why a loop's list can't be read: the agent service takes one value, and nothing written around it. */
export const listProblem = (items: string): string | null =>
	/^\s*\{\{[^{}]+\}\}\s*$/u.test(items)
		? null
		: "The list it goes through is one value a trigger or a step gave, as {{trigger.body.items}}, with nothing written around it."

/** Why a loop with a bot's step can't be sent, or null. */
export const botLoopProblem = ({ max, items }: Loop): string | null =>
	max > BOT_LOOP_MOST
		? `A loop with a bot's step takes at most ${BOT_LOOP_MOST} items: lower the most it takes.`
		: listProblem(items)

/** A bot's words with the loop's item and its place read from the step that took the item. */
const ofItem = (prompt: string, item: string) =>
	prompt.replaceAll(
		/\{\{\s*trigger\.(item|index)(?=[\s.}])/gu,
		(_, field: string) => `{{nodes.${item}.output.${field}`,
	)

/**
 * The nodes of a loop with a bot's step, by name, `bot` being the node of that step. Whatever led
 * to the loop leads to `ITEM` instead. An item's bot that fails fails the run, as any loop's step.
 */
export const botLoopNodes = <Node extends { readonly prompt?: unknown }>(
	id: string,
	{ loop, each }: { readonly loop: Loop; readonly each: BotStep },
	bot: Node,
) => {
	const item = `${id}${ITEM}`
	const back = `${id}${BACK}`
	const path = JSON.stringify(loop.items.replaceAll(/[{}]/gu, "").trim().split("."))
	const gave = `nodes[${JSON.stringify(loop.each)}]?.output ?? null`
	const going = (field: string, then: string) => ({
		when: { all: [{ value: `{{nodes.${item}.output.${field}}}`, op: "equals", to: true }] },
		then,
	})
	return {
		[item]: {
			type: "code",
			script: [
				`const list = ${path}.reduce((at, key) => (at === null || at === undefined ? undefined : at[key]), { trigger, nodes });`,
				`if (!Array.isArray(list) || list.length > ${loop.max}) { throw new Error("What it goes through has to be a list of at most ${loop.max} items."); }`,
				NONE_GATHERED,
				`const before = nodes[${JSON.stringify(item)}]?.output ?? null;`,
				`const gave = before === null ? kept : [...before.gave, ${gave}];`,
				"const index = gave.length;",
				"return { item: list[index] ?? null, index, of: list.length, going: index < list.length, more: index + 1 < list.length, gave };",
			].join("\n"),
			then: { out: `${id}${MORE}`, error: null },
		},
		[`${id}${MORE}`]: { type: "if", cases: [going("going", loop.each)], else: id },
		[loop.each]: {
			...bot,
			prompt: ofItem(each.prompt, item),
			then: { done: back, needs_action: null, error: null },
		},
		[back]: {
			type: "if",
			cases: [going("more", item)],
			else: id,
			repeat: { exit: "case_1", max_attempts: BOT_LOOP_MOST, exhausted: id },
		},
		[id]: {
			type: "code",
			script: `const { going, gave } = nodes[${JSON.stringify(item)}].output;\nreturn going ? [...gave, ${gave}] : gave;`,
			then: { out: loop.next, error: null },
		},
	}
}
