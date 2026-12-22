import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"

/** The person every scene is made by, and signed in as when it is looked at. */
export const BEA = "bea@example.com"

/** When the first thing of a scene was done; the rest follow, a minute apart. */
const BEGAN = Date.UTC(2026, 11, 1, 9)

/** Bea, so many minutes into the scene. */
export const bea = (minute: number) => person(BEA, BEGAN + minute * 60_000)

export interface Scene {
	/** puts the scene on a board Bea has joined, with nothing else on it */
	readonly seed: (board: Board) => void
	/** the page that shows it */
	readonly path: string
	/** A visible selector that requires the seeded data on this route. */
	readonly ready?: string
}
