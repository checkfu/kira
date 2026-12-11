import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { Counter, TASKS, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Person } from "@kira/core/Person/Person.aggregate"
import { Project } from "@kira/core/Project/Project.aggregate"
import { react, Shard, shardOf } from "@kira/kit/Reaction"
import { CurrentStamp, externalAtDoor, personOnScreen, reactionStamp } from "@kira/kit/Stamp"
import type { Stamp } from "@kira/kit/Stamp"
import { Task } from "@kira/tasks/Task.aggregate"
import { TaskId } from "@kira/tasks/Task.id"
import { TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import { TaskAssign, TaskAssigned } from "@kira/tasks/TaskAssign.command"
import { TaskAssignment } from "@kira/tasks/TaskAssignment.decision"
import { TaskFile, TaskFiled } from "@kira/tasks/TaskFile.command"
import { TaskFiling } from "@kira/tasks/TaskFiling.decision"
import { TaskImporting } from "@kira/tasks/TaskImporting.decision"
import { TaskProjecting } from "@kira/tasks/TaskProjecting.decision"
import { ProjectCreation } from "@kira/core/Project/ProjectCreation.decision"
import { ProjectLeading } from "@kira/core/Project/ProjectLeading.decision"

/**
 * A reaction written with the kit's helper (StampFollowsTheCause, ground rule 13): a task filed
 * with nobody on it goes to whoever it was filed for. Keyed by shard, never one per task. Its
 * layer delivers every event twice, so a command it sends must do nothing the second time.
 */
class AssignToTheFiler extends Domain.Policy("AssignToTheFiler", {
	from: Task,
	on: [TaskFiled],
	key: Shard,
	keyOf: { TaskFiled: ({ source }) => shardOf(source.id) },
}) {}

const AssignToTheFilerTwice = AssignToTheFiler.toLayer(
	Effect.gen(function* () {
		const assigning = yield* TaskAssignment
		return (trigger) => {
			const filer = trigger.event.stamp.for
			if (trigger.event.assignee !== null || filer === null) {
				return Effect.void
			}
			// a rejection here fails the story: a second delivery that sent a new command would meet Changed
			const assign = react(trigger, `assign:${filer}`, (options) =>
				assigning.send(
					new TaskAssign({ taskId: trigger.source.id, was: null, assignee: Email.make(filer) }),
					options,
				),
			).pipe(Effect.asVoid, Effect.orDie)
			return Effect.andThen(assign, assign)
		}
	}),
)

class Reacting extends Domain.Model("Reacting", {
	aggregates: [Counter, Person, Task, Project],
	decisions: [
		TaskFiling,
		TaskImporting,
		TaskAssignment,
		TaskProjecting,
		ProjectCreation,
		ProjectLeading,
	],
	policies: [AssignToTheFiler],
}) {}

const story = Story.make(Reacting, {
	layer: AssignToTheFilerTwice.pipe(Layer.provideMerge(Domain.VaultTest)),
})

const ada = Email.make("ada@example.com")
const counter = Counter.ref(TASKS)
const first = Task.ref(TaskId.make("task-1"))

const file = (assignee: Email | null = null) =>
	new TaskFile({
		taskId: first.id,
		title: TaskTitle.plain(first.id, "Add search"),
		description: TaskDescription.plain(first.id, ""),
		status: "backlog",
		priority: "none",
		assignee,
		project: null,
	})

const filed = (stamp: Stamp, assignee: Email | null = null) =>
	new TaskFiled({
		counter: TASKS,
		number: 1,
		title: Domain.sealedInTest(TaskTitle, first.id, "Add search"),
		description: Domain.sealedInTest(TaskDescription, first.id, ""),
		status: "backlog",
		priority: "none",
		assignee,
		stamp,
	})

const joined = new PersonJoined({
	name: Domain.sealedInTest(PersonName, ada, "Ada"),
	stamp: personOnScreen(ada),
})

/** An agent's call in a marked session, one hop on: what the reaction must carry forward. */
const byAgent: Stamp = { ...externalAtDoor("agent_1", ada, "2026-12-11"), hops: 1, outside: true }

it.effect("a reaction's command follows its cause, once, though the event comes twice", () =>
	story(
		Story.given(Person.ref(ada), joined),
		Story.provide(CurrentStamp, byAgent),
		Story.when(file()),
		Story.then(counter, new NumberTaken({ from: 0, to: 1, stamp: byAgent })),
		Story.then(
			first,
			Story.inOrder(
				filed(byAgent),
				new TaskAssigned({ from: null, to: ada, stamp: reactionStamp(byAgent, "Task/task-1:1") }),
			),
		),
		Story.state(first, (task) => {
			expect(task._tag === "Live" && task.assignee).toBe(ada)
		}),
	),
)

it("the reaction's stamp names its cause and keeps who it is for", () => {
	expect(reactionStamp(byAgent, "Task/task-1:1")).toEqual({
		by: "system",
		kind: "system",
		for: ada,
		session: "agent_1/2026-12-11",
		run: null,
		cause: "Task/task-1:1",
		door: "system",
		hops: 1,
		outside: true,
		undoes: null,
	})
})

it.effect("a task filed with someone on it sets off nothing", () =>
	story(
		Story.given(Person.ref(ada), joined),
		Story.provide(CurrentStamp, personOnScreen(ada)),
		Story.when(file(ada)),
		Story.then(counter, new NumberTaken({ from: 0, to: 1, stamp: personOnScreen(ada) })),
		Story.then(first, filed(personOnScreen(ada), ada)),
	),
)
