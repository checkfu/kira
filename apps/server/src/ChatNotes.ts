import type { Board } from "@kira/board/Board"
import type { Told } from "./ToldWith.ts"

// What a bot's conversation has not heard yet, told with the next message that goes to it, whoever's
// it is (a person's, a task's, a watch's, a group's, one that waited), as notes of kira's that no feed
// shows. The agent keeps what it was made with, so what its person changed reaches it only so; and an
// emoji they put on an answer sends nothing by itself.

/**
 * The notes to send with a message to a conversation: its bot's name, its instructions and the tools of its
 * connected apps, when they changed since it last heard them, the notes of its own that its person
 * changed or dropped since, the emoji its person put on its
 * answers, and the notes that bear on `words`, the message itself. `told` is for once the host took the message, so that each is said once.
 */
export const chatNotes = (board: Board, chat: string, words: string, at: number) => {
	const name = board.hosted.nameToTell(chat)
	const text = board.hosted.instructionsToTell(chat)
	const tools = board.hosted.toolsToTell(chat)
	const marks = board.botReactions.toTell(chat)
	const changed = board.botRecall.changedFor(chat, at)
	const corrected = changed?.notes ?? []
	const recalled = board.botRecall
		.toTell(chat, words, at)
		.filter(({ path, shared }) => shared || !corrected.some((note) => note.path === path))
	const notes: ReadonlyArray<Told> = [
		...(name === null ? [] : [{ _tag: "NameChanged" as const, name }]),
		...(text === null ? [] : [{ _tag: "InstructionsChanged" as const, text }]),
		...(tools === null ? [] : [{ _tag: "ToolsChanged" as const, tools }]),
		...(corrected.length === 0 ? [] : [{ _tag: "NotesChanged" as const, notes: corrected }]),
		...(marks.length === 0 ? [] : [{ _tag: "Reacted" as const, marks }]),
		// last: what changed is told first when there is little room
		...(recalled.length === 0 ? [] : [{ _tag: "Recalled" as const, notes: recalled }]),
	]
	return {
		notes,
		told: (): void => {
			if (name !== null) {
				board.hosted.nameTold(chat, name)
			}
			if (text !== null) {
				board.hosted.instructionsTold(chat, text)
			}
			if (tools !== null) {
				board.hosted.toolsTold(chat, tools)
			}
			board.botReactions.told(chat, marks)
			if (changed !== null) {
				board.botRecall.changedTold(chat, changed)
			}
			board.botRecall.told(
				chat,
				[
					...recalled,
					...corrected.flatMap(({ path, text, saved }) =>
						text === null || saved === null ? [] : [{ path, text, saved, shared: false }],
					),
				],
				at,
			)
		},
	}
}
