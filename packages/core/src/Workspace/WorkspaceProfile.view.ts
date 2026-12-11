import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Session } from "../Session.middleware.ts"
import { FIRST_PREFIX, TaskPrefix, Workspace, WORKSPACE } from "../Workspace.ts"
import { WorkspaceSettings } from "./WorkspaceSettings.aggregate.ts"

export const WorkspaceProfileState = Schema.Struct({ prefix: TaskPrefix })
export type WorkspaceProfileState = typeof WorkspaceProfileState.Type

/** What the screens and the door show of the workspace: the prefix before every task's number. */
export class WorkspaceProfile extends Domain.View("WorkspaceProfile", {
	from: [WorkspaceSettings],
	key: Workspace,
	middleware: [Session],
	keyOf: { WorkspaceSettings: () => WORKSPACE },
	state: WorkspaceProfileState,
	initial: { prefix: FIRST_PREFIX },
	evolve: {
		WorkspaceClaimed: (_, event) => ({ prefix: event.prefix }),
	},
}) {}

export const WorkspaceProfileLive = WorkspaceProfile.toLayer(
	Effect.succeed(Effect.fn(function* () {})),
)

/** The prefix a read of the profile gives: the first prefix until the workspace has one of its own. */
export const prefixOf = (profile: WorkspaceProfileState | null | undefined): TaskPrefix =>
	profile?.prefix ?? FIRST_PREFIX
