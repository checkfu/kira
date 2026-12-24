import type { UsageBy, UsageLine, UsagePeriod, Used } from "@kira/board/Usage"
import { costWords } from "./CostWords.ts"
import { limitWords } from "./SpendWords.ts"
import { compactCount } from "./ui/uicontext/components/domain/Comment.ts"

// What the Usage page says: the words of its choices, and of what each line used.

/** Months are UTC's, as limits count them. */
export const PERIODS: ReadonlyArray<{ readonly value: UsagePeriod; readonly label: string }> = [
	{ value: "month", label: "This month" },
	{ value: "last_month", label: "Last month" },
	{ value: "7", label: "7 days" },
	{ value: "30", label: "30 days" },
	{ value: "90", label: "90 days" },
]

/** Each way to split it: its pill, and what a line is of when it has none of that. */
export const SPLITS: ReadonlyArray<{
	readonly value: UsageBy
	readonly label: string
	readonly none: string
}> = [
	{ value: "kind", label: "What for", none: "Something else" },
	{ value: "project", label: "Project", none: "In no project" },
	{ value: "bot", label: "Bot", none: "Not a bot's" },
	{ value: "person", label: "Person", none: "Nobody's" },
	{ value: "model", label: "Model", none: "Model not recorded" },
	{ value: "automation", label: "Automation", none: "Not an automation's" },
]

const KINDS = new Map([
	["session", "Coding sessions"],
	["bot", "Chats with bots"],
	["automation", "Automations"],
	["kira:title", "kira: naming sessions"],
	["kira:notes", "kira: keeping what bots learn"],
	["kira:pick", "kira: choosing which bot answers a group"],
])
export const kindWords = (id: string): string => KINDS.get(id) ?? id

/** "12K in, 3K out"; nothing where none was counted. */
export const tokenWords = ({ input, output }: Used): string =>
	input + output === 0 ? "" : `${compactCount(input)} in, ${compactCount(output)} out`

/** The tokens a model read again from its cache, which cost less. */
export const cachedWords = ({ cached }: Used): string =>
	cached === 0 ? "" : `${compactCount(cached)} from cache`

/** What it cost: never $0 for what ran on a person's own plan, or had no price. */
export const usedWords = ({ cost, ownPlan }: Used): string =>
	cost !== null ? costWords(cost) : ownPlan > 0 ? "own plan" : ""

/** The limit its page sets: a bot's is for a month, a project's for each new session. */
export const lineLimitWords = (by: UsageBy, { limit }: Pick<UsageLine, "limit">): string =>
	limit === null ? "" : `${limitWords(limit)} a ${by === "bot" ? "month" : "session"}`

const count = (n: number, one: string, other: string) =>
	`${n.toLocaleString("en")} ${n === 1 ? one : other}`

/** What the whole leaves out, each in a line, so it is never read as all there was. */
export const leftOut = ({ unpriced, uncounted, ownPlan }: Used): ReadonlyArray<string> => [
	...(unpriced === 0
		? []
		: [
				`${count(unpriced, "model request", "model requests")} had no price from the agent service, so it cost more than this.`,
			]),
	...(uncounted === 0
		? []
		: [
				`Tokens are not known for ${count(uncounted, "turn or question", "turns and questions")}: from before they were counted, or from work kira has only the cost of.`,
			]),
	...(ownPlan === 0
		? []
		: [
				`${count(ownPlan, "turn", "turns")} ran on people's own plans: their tokens are here, and they cost the workspace nothing.`,
			]),
]
