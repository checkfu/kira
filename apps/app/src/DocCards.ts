import type { Block } from "./ui/uicontext/components/Blocks.ts"

// A task's card in a doc. A doc is kept as markdown, and a card is not a kind of block there: a
// line that is nothing but a link to one of this workspace's tasks is drawn as that task's card,
// with the task as it is now. The doc keeps the line, never a copy of the task.

/** A task's address in this app: its page, by key, with or without the words after it. */
const TASK_PATH = /^\/(?:task|issue)\/[A-Za-z][A-Za-z0-9]*-([1-9][0-9]{0,8})(?:\/[^/?#]*)?$/u

/**
 * The number of the task an address is the page of, when it is this workspace's own: a path of
 * this app, or a whole address on `origin`. Any other address is only a link.
 */
export const taskNumberOf = (href: string, origin: string): number | undefined => {
	const trimmed = href.trim()
	const path = trimmed.startsWith(`${origin}/`) ? trimmed.slice(origin.length) : trimmed
	const found = TASK_PATH.exec(path)
	return found?.[1] === undefined ? undefined : Number(found[1])
}

/** The task a block is a link to and nothing else: one run of text, all of it the link. */
const linkedTask = (block: Block, origin: string) => {
	const [only, ...more] = block.content
	if (block.type !== "paragraph" || only === undefined || more.length > 0) {
		return undefined
	}
	if (only.href === undefined || only.mention !== undefined || (only.marks ?? []).length > 0) {
		return undefined
	}
	const number = taskNumberOf(only.href, origin)
	return number === undefined ? undefined : { number, href: only.href, label: only.text }
}

/** The tasks a doc's lines name as cards, each once: what one read fetches. */
export const cardNumbers = (
	blocks: ReadonlyArray<Block>,
	origin: string,
): ReadonlyArray<number> => [
	...new Set(blocks.flatMap((block) => linkedTask(block, origin)?.number ?? [])),
]

/** A task as its card shows it. */
export interface CardTask {
	readonly number: number
	readonly key: string
	readonly title: string
	/** its status, and who has it: "In Progress · Ada" */
	readonly detail: string
}

const CARD = "task-card:"

/**
 * The blocks to draw: each line that is only a task's link becomes that task's card. `tasks` is
 * undefined until the read answers, and the lines stay links till then; a task the read did not
 * find is drawn as purged. The card keeps the line's own words, to write them back unchanged.
 */
export const withCards = (
	blocks: ReadonlyArray<Block>,
	origin: string,
	tasks: ReadonlyMap<number, CardTask> | undefined,
	keyOf: (number: number) => string,
): ReadonlyArray<Block> =>
	tasks === undefined
		? blocks
		: blocks.map((block): Block => {
				const linked = linkedTask(block, origin)
				if (linked === undefined) {
					return block
				}
				const task = tasks.get(linked.number)
				return {
					...block,
					type: "embed",
					content: [],
					embed: {
						kind: task?.key ?? keyOf(linked.number),
						// the line's own words, kept for `withoutCards`
						id: `${CARD}${linked.label}`,
						title: task?.title ?? "This task was purged",
						...(task === undefined ? {} : { detail: task.detail }),
						href: linked.href,
					},
				}
			})

/** The blocks to keep: each card is the line it was drawn from again, word for word. */
export const withoutCards = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> =>
	blocks.map((block): Block => {
		const embed = block.embed
		if (block.type !== "embed" || embed === undefined || !embed.id.startsWith(CARD)) {
			return block
		}
		const { embed: _, ...rest } = block
		return {
			...rest,
			type: "paragraph",
			content: [
				{
					text: embed.id.slice(CARD.length),
					...(embed.href === undefined ? {} : { href: embed.href }),
				},
			],
		}
	})
