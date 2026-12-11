import type * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import type { IssueProject } from "./IssueProject.aggregate.ts"
import { IssueProjectIsArchived, IssueProjectNotCreated } from "./IssueProjectRejections.ts"

/** Refuses unless every project read is live: an issue only joins a project that exists and isn't archived. */
export const liveProject = Effect.fn(function* (
	projects: ReadonlyArray<Domain.Decision.Read<typeof IssueProject>>,
) {
	for (const project of projects) {
		if (project.state._tag === "Absent") {
			return yield* new IssueProjectNotCreated()
		}
		if (project.state._tag === "Archived") {
			return yield* new IssueProjectIsArchived()
		}
	}
})
