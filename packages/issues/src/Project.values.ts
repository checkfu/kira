import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Title } from "./Issue.values.ts"

/** Where a project stands. Any status may follow any other: undo has to be able to put each one back. */
export const ProjectStatus = Schema.Literals([
	"backlog",
	"planned",
	"started",
	"paused",
	"completed",
	"canceled",
])
export type ProjectStatus = typeof ProjectStatus.Type

/**
 * A calendar day as the number 20270331 (31 March 2027, written 20_270_331 in code): a project's start or target. Days compare
 * as numbers, so the prover can check that a project starts before its target.
 */
export const Day = Schema.Int.check(Schema.isBetween({ minimum: 19_700_101, maximum: 29_991_231 }))
export type Day = typeof Day.Type

export const ProjectTitle = Domain.Sealed(Title)
export type ProjectTitle = typeof ProjectTitle.Type

export const ProjectDescription = Domain.Sealed(Schema.String)
export type ProjectDescription = typeof ProjectDescription.Type
