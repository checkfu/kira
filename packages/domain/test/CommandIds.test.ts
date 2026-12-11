import * as Domain from "@alchemy.run/domain"
import { CommandIdReused } from "@alchemy.run/domain/Command"
import { Story } from "@alchemy.run/domain/Story"
import type { Step } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { it } from "@effect/vitest"
import { Email } from "@kira/core/Email"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Project } from "@kira/core/Project/Project.aggregate"
import { ProjectCreate, ProjectCreated } from "@kira/core/Project/ProjectCreate.command"
import { ProjectSetStatus, ProjectStatusSet } from "@kira/core/Project/ProjectEdit.command"
import { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectDescription, ProjectTitle } from "@kira/core/Project/Project.values"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"

// Ids (spec §4, §13): a command sent again with the same id runs once, and the same id with
// another input is refused, never answered with the first command's answer as if it ran.
// Alchemy does this; the test keeps it so if Alchemy ever stops.

const story = Story.make(Kira, { layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)) })

const ada = Email.make("ada@example.com")
const launch = Project.ref(ProjectId.make("project-1"))

// Story's types list only a command's own rejections, not CommandIdReused, which every command
// sent with an id can answer; at run time the step checks it like any other.
const reused = (commandId: string): Step => Story.rejected(new CommandIdReused({ commandId }))

const create = (name: string) =>
	new ProjectCreate({
		projectId: launch.id,
		title: ProjectTitle.plain(launch.id, name),
		description: ProjectDescription.plain(launch.id, ""),
		status: "planned",
		priority: "high",
		lead: null,
		start: null,
		target: null,
	})

const created = new ProjectCreated({
	title: Domain.sealedInTest(ProjectTitle, launch.id, "Launch"),
	description: Domain.sealedInTest(ProjectDescription, launch.id, ""),
	status: "planned",
	priority: "high",
	lead: null,
	start: null,
	target: null,
	stamp: personOnScreen(ada),
})

it.effect("a command id used again with another input is refused", () =>
	story(
		Story.provide(CurrentStamp, personOnScreen(ada)),
		Story.when(create("Launch"), { commandId: "create-launch" }),
		Story.then(launch, created),
		Story.when(new ProjectSetStatus({ projectId: launch.id, was: "planned", status: "started" }), {
			commandId: "start-launch",
		}),
		Story.then(
			launch,
			new ProjectStatusSet({ from: "planned", to: "started", stamp: personOnScreen(ada) }),
		),
		Story.when(new ProjectSetStatus({ projectId: launch.id, was: "started", status: "paused" }), {
			commandId: "start-launch",
		}),
		reused("start-launch"),
	),
)

// Alchemy leaves sealed values out of a command's fingerprint (sealing changes their bytes on each
// send), so the same id with only another text is answered as the first and records nothing. Kira
// picks a fresh id for every new intent (@kira/kit/Id), so this only happens on a retry, where the
// first answer is the right one.
it.effect("a command id used again with only another text is answered as the first", () =>
	story(
		Story.provide(CurrentStamp, personOnScreen(ada)),
		Story.when(create("Launch"), { commandId: "create-launch" }),
		Story.then(launch, created),
		Story.when(create("Something else"), { commandId: "create-launch" }),
		Story.then(launch),
	),
)

it.effect("the same command sent twice with its id runs once", () =>
	story(
		Story.provide(CurrentStamp, personOnScreen(ada)),
		Story.when(create("Launch"), { commandId: "create-launch" }),
		Story.then(launch, created),
		Story.when(create("Launch"), { commandId: "create-launch" }),
		Story.then(launch),
	),
)
