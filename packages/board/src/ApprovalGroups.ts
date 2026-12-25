import type { Approval, Holdable } from "./Approvals.ts"
import { askedFor, isHoldable, sentence } from "./ApprovalWords.ts"

// What one bot asks for in many requests of a kind, read as one row of a list and opened together,
// each with its own answer: each costs, reaches or shows something of its own, so there is no yes to
// all of them. What belongs together is worked out from the open requests as they are read, and kept
// nowhere.

/** The commands read as one row when a bot asks for several, and what so many of each do. */
const TOGETHER: Partial<Record<Holdable, (n: number) => string>> = {
	PictureMake: (n) => `make ${n} pictures`,
	Handoff: (n) => `hand work to your bots ${n} times`,
	Propose: (n) => `propose ${n} notes for its own memory`,
	WatchAdd: (n) => `set itself ${n} watches`,
	TaskAdd: (n) => `do ${n} things on a schedule`,
	DesignShare: (n) => `make ${n} public links to designs`,
	BotMake: (n) => `make ${n} new bots`,
	BotRetire: (n) => `retire ${n} of your bots`,
}
const manyOf = (command: string) => (isHoldable(command) ? TOGETHER[command] : undefined)

/** Begins the id of requests read as one, which no request's own id does. */
const GROUP = "group-"
export const isGroup = (id: string): boolean => id.startsWith(GROUP)

/** A short name for what is the same of a group's requests: the same as long as any is open. */
const hashed = (text: string): string => {
	let hash = 5381
	for (const each of text) {
		hash = (Math.imul(hash, 33) ^ (each.codePointAt(0) ?? 0)) >>> 0
	}
	return hash.toString(36)
}

/**
 * Which group a request is in: the same agent, for the same person, asked in the same message if
 * in one, for the same kind of thing. Undefined for one that stands alone whatever else waits, as a
 * coding session does.
 */
export const groupOf = (approval: Approval): string | undefined =>
	manyOf(approval.command) === undefined
		? undefined
		: `${GROUP}${hashed([approval.bot, approval.for, approval.askedIn ?? "", approval.command].join("\n"))}`

/** Open requests as a list shows them: one by itself, or several of a kind together. */
export interface Waiting {
	/** a lone request's own id, or its group's */
	readonly id: string
	/** oldest first, never empty */
	readonly approvals: readonly [Approval, ...ReadonlyArray<Approval>]
}

/** The open requests, those that belong together as one, each where its oldest stood. */
export const waitingIn = (approvals: ReadonlyArray<Approval>): ReadonlyArray<Waiting> => {
	const found = new Map<string, [Approval, ...Array<Approval>]>()
	for (const approval of approvals) {
		if (approval.state === "asked") {
			const key = groupOf(approval) ?? approval.id
			const before = found.get(key)
			if (before === undefined) {
				found.set(key, [approval])
			} else {
				before.push(approval)
			}
		}
	}
	return [...found].map(([key, held]) => ({
		id: held.length === 1 ? held[0].id : key,
		approvals: held,
	}))
}

/** What requests of one kind ask for together: "Make 5 pictures". */
export const askedTogether = ([first, ...others]: readonly [
	Approval,
	...ReadonlyArray<Approval>,
]): string => {
	const many = manyOf(first.command)
	return many === undefined || others.length === 0
		? askedFor(first)
		: sentence(many(others.length + 1))
}
