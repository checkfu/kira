import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { CodeApp } from "../../../code/src/Code.app.ts"
import { sliceOf } from "../../../core/src/Slice.ts"

/** Code sessions, and the core types they read: none, a session names its project by id only. */
export const lists = sliceOf([CodeApp])

export class Code extends Domain.Model("Code", {
	aggregates: lists.aggregates,
	decisions: lists.decisions,
	views: lists.views,
	projections: lists.projections,
	queries: lists.queries,
	sometimes: {
		ACodeSessionIsOpen: (code) => code.CodeSession.some((session) => session.state._tag === "Open"),
		ACodeSessionIsInAProject: (code) =>
			code.CodeSession.some(
				(session) => session.state._tag === "Open" && session.state.project !== null,
			),
		ACodeSessionIsArchived: (code) =>
			code.CodeSession.some((session) => session.state._tag === "Archived"),
	},
}) {}

/** What callers reach in the slice: the app's commands, and every view and query. */
export class CodeApi extends Domain.Api("CodeApi", {
	model: Code,
	commands: lists.commands,
}) {}

/** The slice's handlers, with its stores in memory. */
export const CodeInMemory = Layer.mergeAll(...lists.handlers).pipe(
	Layer.provide(Layer.mergeAll(...lists.stores)),
)

export const story = Story.make(Code, { layer: CodeInMemory })
