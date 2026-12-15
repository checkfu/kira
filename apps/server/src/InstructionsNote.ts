import type { Board } from "@kira/board/Board"
import type { Told } from "./ToldWith.ts"

// A bot's conversation keeps the agent it was made with, so what its person changed of its instructions
// reaches it only if it is told: with the next message that goes to it, whoever's it is (a person's, a
// task's, a watch's, one that waited), as a note of Kira's that no feed shows.

/**
 * The notes to send with a message to a conversation: its bot's instructions when they changed since
 * it last heard them, and what to do once the host took the message, so that they are said once.
 */
export const instructionsNote = (board: Board, chat: string) => {
	const text = board.hosted.instructionsToTell(chat)
	const notes: ReadonlyArray<Told> = text === null ? [] : [{ _tag: "InstructionsChanged", text }]
	return {
		notes,
		told: (): void => {
			if (text !== null) {
				board.hosted.instructionsTold(chat, text)
			}
		},
	}
}
