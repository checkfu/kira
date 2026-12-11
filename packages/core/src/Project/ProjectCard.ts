import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Priority } from "../Values.ts"
import { ProjectId } from "./Project.id.ts"
import { Day, ProjectDescription, ProjectStatus, ProjectTitle } from "./Project.values.ts"

/** A project as lists show it. Its progress is worked out when read, from the tasks that point at it. */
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

/** A card as a list shows it: with its name opened. */
export const ProjectListed = Schema.Struct({ ...ProjectCard.fields, titleText: Schema.String })
export type ProjectListed = typeof ProjectListed.Type

/** Which projects a read wants. Every part given must hold. */
export const ProjectFilter = {
	/** Include archived projects. */
	archived: Schema.optional(Schema.Boolean),
	/** The projects with exactly this name, in any case, or this id. */
	name: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
	/** These words, in any order, somewhere in the name. */
	text: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
	/** Only these projects. */
	ids: Schema.optional(Schema.Array(ProjectId).check(Schema.isMaxLength(200))),
}
const ProjectFilterStruct = Schema.Struct(ProjectFilter)
export type ProjectFilter = typeof ProjectFilterStruct.Type

/** A name as names are compared: no case, no spaces around it. */
export const sameName = (name: string) => name.trim().toLowerCase()

export const ProjectDetails = Schema.Struct({
	...ProjectCard.fields,
	description: ProjectDescription,
})
export type ProjectDetails = typeof ProjectDetails.Type
