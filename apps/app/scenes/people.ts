import type { Board } from "@kira/board/Board"
import type { Role } from "@kira/board/People"
import { person } from "@kira/board/Values"
import { bea, BEA } from "./scene.ts"

/** Everybody a stage can hold, by what they are: whoever is `removed` was a member and left. */
export const PEOPLE = {
	owner: { email: BEA, name: "Bea" },
	admin: { email: "alma@example.com", name: "Alma" },
	member: { email: "milo@example.com", name: "Milo" },
	viewer: { email: "vera@example.com", name: "Vera" },
	removed: { email: "remy@example.com", name: "Remy" },
} as const
export type Who = keyof typeof PEOPLE
export const EVERYONE: ReadonlyArray<Who> = ["owner", "admin", "member", "viewer", "removed"]

/** The minute of a scene its people join at: after what any scene does. */
const JOINED = 600

/** Puts these people on a board Bea owns, each with the role they are named after. */
export const peopled = (board: Board, who: ReadonlyArray<Who>): Board => {
	for (const each of who) {
		if (each === "owner") {
			continue
		}
		const { email, name } = PEOPLE[each]
		const role: Role = each === "removed" ? "member" : each
		board.people.invite(email, bea(JOINED), role)
		board.people.join(email, name, person(email, bea(JOINED + 1).at))
		if (each === "removed") {
			board.removePerson(email, bea(JOINED + 2), "stage-removed")
		}
	}
	return board
}

/** Their addresses, by what they are. */
export const emailsOf = (who: ReadonlyArray<Who>): Readonly<Record<string, string>> =>
	Object.fromEntries(who.map((each) => [each, PEOPLE[each].email]))
