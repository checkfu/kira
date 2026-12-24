import type { Board } from "@kira/board/Board"

/**
 * Whether a person may be on a record's page: seated there, told who else is, and nudged by it.
 * A member may open any doc that is there and not put away (a page or a design file), and a
 * table, or the thread of a channel or a project, that is there and not put away.
 */
export const mayOpen = (board: Board, person: string, id: string): boolean => {
	if (!board.people.member(person)) {
		return false
	}
	const doc = board.docs.flags(id)
	if (doc !== undefined) {
		return !doc.archived && !doc.hidden
	}
	// a channel by the board's one rule: a direct conversation is its members' alone, so nobody
	// else is seated in it, nudged by it, or shown who is there
	const channel = board.channels.get(id)
	if (channel !== undefined) {
		return !channel.archived && board.channels.mayRead(id, person)
	}
	// a table: its page hears who else has it open
	const table = board.tables.get(id)
	if (table !== undefined) {
		return !table.archived
	}
	const project = board.projects.get(id)
	return project !== undefined && !project.archived
}
