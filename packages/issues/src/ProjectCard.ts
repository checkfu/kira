import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Priority } from "./Issue.values.ts"
import { ProjectId } from "./Project.id.ts"
import { Day, ProjectDescription, ProjectStatus, ProjectTitle } from "./Project.values.ts"

/** A project as lists show it. Its progress is worked out when read, from the issues that point at it. */
export const ProjectCard = Schema.Struct({
	id: ProjectId,
	title: ProjectTitle,
	status: ProjectStatus,
	priority: Priority,
	lead: Schema.NullOr(Email),
	start: Schema.NullOr(Day),
	target: Schema.NullOr(Day),
	archived: Schema.Boolean,
	createdAt: Schema.DateTimeUtc,
	updatedAt: Schema.DateTimeUtc,
})
export type ProjectCard = typeof ProjectCard.Type

export const ProjectDetails = Schema.Struct({
	...ProjectCard.fields,
	description: ProjectDescription,
})
export type ProjectDetails = typeof ProjectDetails.Type
