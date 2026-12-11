import type * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import type { Project } from "./Project.aggregate.ts"
import { Archived, NotFound } from "@kira/kit/Refusal"

/** Refuses unless every project read is live: a task only joins a project that exists and is neither archived nor purged. */
export const liveProject = Effect.fn(function* (
	projects: ReadonlyArray<Domain.Decision.Read<typeof Project>>,
) {
	for (const project of projects) {
		if (project.state._tag === "Absent") {
			return yield* new NotFound()
		}
		if (project.state._tag !== "Live") {
			return yield* new Archived()
		}
	}
})
