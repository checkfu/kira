import type { Board } from "@kira/board/Board"
import * as designs from "./designs.ts"
import { large19000, large2000, large8000 } from "./large.ts"
import * as pages from "./pages.ts"
import { bea, BEA } from "./scene.ts"
import type { Scene } from "./scene.ts"

// What `bun run look` can put on an empty workspace before it opens a page.

/** The designs whose pictures are kept and compared. */
export const DESIGNS = {
	"design-basic": designs.basic,
	"design-states": designs.states,
	"design-placed": designs.placed,
	"design-looks": designs.looks,
	"design-grid": designs.grid,
	"design-widths": designs.widths,
	"design-vector": designs.vector,
	"design-components": designs.components,
} as const

export const SCENES: ReadonlyMap<string, Scene> = new Map<string, Scene>([
	...Object.entries(DESIGNS),
	["design-large-2000", large2000],
	["design-large-8000", large8000],
	["design-large-19000", large19000],
	["issues", pages.issues],
	["issue-activity", pages.issueActivity],
	["issues-chips", pages.issuesChips],
	["code-project", pages.codeProject],
	["code", pages.code],
	["automation", pages.automation],
	["table", pages.table],
	["usage", pages.usage],
	["chat", pages.chat],
	["models", pages.models],
	["suggestions", pages.suggestions],
	["bots", pages.bots],
	["automation-tool", pages.automationTool],
	["automation-listen", pages.automationListen],
	["automation-chat", pages.automationChat],
	["automation-made", pages.automationMade],
])

/** Scenes on a board that holds nothing yet: each has ids of its own, so one board may hold many. */
export const seeded = (board: Board, scenes: ReadonlyArray<Scene>): Board => {
	board.people.join(BEA, "Bea", bea(0))
	for (const scene of scenes) {
		scene.seed(board)
	}
	return board
}
