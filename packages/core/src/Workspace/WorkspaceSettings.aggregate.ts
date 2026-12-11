import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Stamp } from "@kira/kit/Stamp"
import { Email } from "../Email.ts"
import { TaskPrefix, Workspace } from "../Workspace.ts"

/** Someone claimed the workspace and chose the prefix of its task numbers. ClaimWorkspace writes it. */
export class WorkspaceClaimed extends Domain.Event("WorkspaceClaimed", {
	person: Email,
	prefix: TaskPrefix,
	stamp: Stamp,
}) {}

const WorkspaceSettingsState = Schema.Union([
	Schema.TaggedStruct("Unclaimed", {}),
	Schema.TaggedStruct("Claimed", { person: Email, prefix: TaskPrefix }),
])

/**
 * The settings of the whole install, one record: today who claimed it and the
 * prefix of task numbers. A workspace claimed before it could choose one is
 * Unclaimed here, and its prefix is the first one, KIR (see prefixOf).
 */
export class WorkspaceSettings extends Domain.Aggregate("WorkspaceSettings", {
	id: Workspace,
	state: WorkspaceSettingsState,
	initial: { _tag: "Unclaimed" },
	events: [WorkspaceClaimed],
	evolve: {
		WorkspaceClaimed: (_, event) => ({
			_tag: "Claimed" as const,
			person: event.person,
			prefix: event.prefix,
		}),
	},
}) {}
