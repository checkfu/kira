import type { GroupMemberView, GroupTurn, GroupView } from "@kira/board/BotGroups"
import type { Turn } from "../CodeRun.ts"
import type { PersonaState } from "../ui/uicontext/components/Persona.ts"

// A group as one conversation. The group keeps what its person wrote and to whom; each bot answers
// in a chat of its own. A round is one message and what its bot did with it, so the two are joined
// here, by the words that were sent.

/** A turn of a group that a bot was written to: its person's words, or a suggestion they took. */
export type Sent = Extract<GroupTurn, { readonly _tag: "Said" | "PassTaken" }>

export const wasSent = (turn: GroupTurn): turn is Sent =>
	turn._tag === "Said" || turn._tag === "PassTaken"

/** The bot a turn was sent to. */
export const sentTo = (turn: Sent): string => (turn._tag === "Said" ? turn.bot : turn.to)

/** The words its bot was sent: a suggestion taken keeps them as its note. */
const wordsOf = (turn: Sent): string => (turn._tag === "Said" ? turn.text : turn.note)

/** Whether a message is the one before it, said to another bot: one message for several. */
export const saidAgain = (sent: ReadonlyArray<Sent>, turn: Sent): boolean => {
	const before = sent[sent.findIndex((each) => each.seq === turn.seq) - 1]
	return (
		turn._tag === "Said" &&
		before?._tag === "Said" &&
		before.text === turn.text &&
		before.bot !== turn.bot
	)
}

/** How much earlier than kira's clock the agents' host may say a message came. */
const CLOCKS_APART = 5000

/** Whether a turn of the chat could be this message: not where it began well before it was sent. */
const notBefore = (turn: Turn, sent: Sent): boolean => {
	const began = Date.parse(turn.startedAt)
	return Number.isNaN(began) || began >= sent.at - CLOCKS_APART
}

/**
 * Which turns of one bot's chat belong to each message of the group sent to it, by the message's
 * `seq`. The chat's first turn is the first message, with kira's words about the group before it.
 * After that a turn is the next message with its words. Any other turn (a yes it was told, what was
 * written to it on its own page) belongs to the round it came in.
 */
export const roundsOf = (
	sent: ReadonlyArray<Sent>,
	turns: ReadonlyArray<Turn>,
): ReadonlyMap<number, ReadonlyArray<Turn>> => {
	const rounds = new Map<number, Array<Turn>>()
	let at = 0
	turns.forEach((turn, index) => {
		const next =
			index === 0
				? 0
				: sent.findIndex(
						(each, place) =>
							place > at && wordsOf(each) === turn.prompt.trim() && notBefore(turn, each),
					)
		at = next === -1 ? at : next
		const seq = sent[at]?.seq
		if (seq !== undefined) {
			rounds.set(seq, [...(rounds.get(seq) ?? []), turn])
		}
	})
	return rounds
}

/**
 * The turn a message began, among those of its round. A conversation a group grew from has turns from
 * before the group: they are drawn over the first message, as they were, and are not what it began.
 */
export const begunBy = (sent: Sent, round: ReadonlyArray<Turn>): Turn | undefined =>
	round.find((turn) => notBefore(turn, sent)) ?? round[0]

/** How a bot of a group stands, in a few words. */
export const standingWords = (member: GroupMemberView): string =>
	member.failure !== null
		? "couldn't start"
		: member.chat === null
			? "not spoken to yet"
			: member.standing === "working"
				? "answering"
				: member.standing === "waiting"
					? "needs you"
					: member.standing === "idle"
						? "ready"
						: "starting"

/** How its face moves, for how it stands. */
export const standingFace = (member: GroupMemberView): PersonaState =>
	member.failure !== null
		? "blocked"
		: member.standing === "working"
			? "working"
			: member.standing === "waiting"
				? "waiting"
				: member.chat !== null && member.standing === null
					? "thinking"
					: "idle"

/** The bot answering now, if any: one answers at a time. */
export const speakerOf = (
	group: Pick<GroupView, "members" | "speaking">,
): GroupMemberView | undefined => group.members.find((member) => member.bot === group.speaking)

/** Who the group waits on, in the box's words, or null: what is written meanwhile goes after. */
export const busyWords = (group: Pick<GroupView, "members" | "speaking">): string | null => {
	const speaking = speakerOf(group)
	return speaking === undefined
		? null
		: speaking.standing === "waiting"
			? `${speaking.name} needs your answer. What you write goes after it…`
			: `${speaking.name} is answering. What you write goes after it…`
}
