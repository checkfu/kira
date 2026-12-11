import type * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import type { Project } from "./Project.aggregate.ts"
import { ProjectIsArchived, ProjectNotCreated } from "./ProjectRejections.ts"

/** Refuses unless every project read is live: a task only joins a project that exists and isn't archived. */
export const liveProject = Effect.fn(function* (
	projects: ReadonlyArray<Domain.Decision.Read<typeof Project>>,
) {
	for (const project of projects) {
		if (project.state._tag === "Absent") {
			return yield* new ProjectNotCreated()
		}
		if (project.state._tag === "Archived") {
			return yield* new ProjectIsArchived()
		}
	}
})
