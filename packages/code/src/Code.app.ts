import type { Part } from "@kira/core/Part"
import { CodeSession } from "./CodeSession.aggregate.ts"
import { CodeSessionOpposites } from "./CodeSession.opposites.ts"
import { CodeSessions, CodeSessionsLive } from "./CodeSessions.view.ts"

/** Code: an agent's coding sessions on Checkfu. */
export const CodeApp = {
	name: "Code",
	aggregates: [CodeSession],
	opposites: CodeSessionOpposites,
	decisions: [],
	views: [CodeSessions],
	projections: [],
	queries: [],
	commands: [
		"CodeSessionStart",
		"CodeSessionAttach",
		"CodeSessionFail",
		"CodeSessionRename",
		"CodeSessionMove",
		"CodeSessionArchive",
		"CodeSessionRestore",
	],
	handlers: [CodeSessionsLive],
	stores: [],
} as const satisfies Part
