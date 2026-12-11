import * as Domain from "@alchemy.run/domain"
import { KiraLists } from "./Kira.apps.ts"
import { Kira } from "./Kira.model.ts"

/** What callers reach: every app's commands, and every view and query of the model. */
export class WorkspaceApi extends Domain.Api("WorkspaceApi", {
	model: Kira,
	commands: KiraLists.commands,
}) {}
