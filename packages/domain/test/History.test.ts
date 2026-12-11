import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { CodeSessionMoved } from "@kira/code/CodeSessionEdit.command"
import { CodeSessionStarted } from "@kira/code/CodeSessionStart.command"
import { Counter, TASKS, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { projectFieldOf } from "@kira/core/History/HistoryRow"
import { HistoryStore, makeHistoryInMemory } from "@kira/core/History/HistoryStore"
import { PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Person } from "@kira/core/Person/Person.aggregate"
import { ProjectCardStoreInMemory } from "@kira/core/Project/ProjectCards.projection"
import { ProjectId } from "@kira/core/Project/Project.id"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Task } from "@kira/tasks/Task.aggregate"
import { TaskId } from "@kira/tasks/Task.id"
import { TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import { TaskCardStoreInMemory } from "@kira/tasks/TaskCards.projection"
import { TaskFiled } from "@kira/tasks/TaskFile.command"
import { TaskSetStatus, TaskStatusSet } from "@kira/tasks/TaskSetStatus.command"
import { TaskProjectSet } from "@kira/tasks/TaskSetProject.command"
import { History } from "../src/History.projection.ts"
import { KiraOpposites } from "../src/Kira.apps.ts"
import { Kira, KiraHandlers } from "../src/Kira.model.ts"

describe("History's sources come from the model", () => {
	it("it is fed every aggregate of the model, and every event of each", () => {
		expect(History.definition.from).toEqual(Kira.definitions.aggregates)
		const events = Kira.definitions.aggregates.flatMap((aggregate) =>
			aggregate.definition.events.map((event) => event.tag),
		)
		expect(History.definition.on.map((event) => event.tag).toSorted()).toEqual(events.toSorted())
	})

	it("every event it is fed names its opposite", () => {
		expect(
			History.definition.on.map((event) => event.tag).filter((tag) => !(tag in KiraOpposites)),
		).toEqual([])
	})

	it("finds the field that sets a record's project", () => {
		expect(projectFieldOf(TaskProjectSet)).toBe("to")
		expect(projectFieldOf(CodeSessionMoved)).toBe("to")
		expect(projectFieldOf(CodeSessionStarted)).toBe("project")
		expect(projectFieldOf(TaskFiled)).toBeUndefined()
		expect(projectFieldOf(TaskStatusSet)).toBeUndefined()
	})
})

describe("History is written for every event", () => {
	const ada = Email.make("ada@example.com")
	const stamp = personOnScreen(ada)
	const task = Task.ref(TaskId.make("task_1"))
	const launch = ProjectId.make("project_launch")

	it.effect("each event of each record has its row, and each record its current row", () => {
		const history = makeHistoryInMemory()
		const story = Story.make(Kira, {
			layer: KiraHandlers.pipe(
				Layer.provide(
					Layer.mergeAll(
						TaskCardStoreInMemory,
						ProjectCardStoreInMemory,
						Layer.succeed(HistoryStore, history.store),
					),
				),
				Layer.provideMerge(Domain.VaultTest),
			),
		})
		return story(
			Story.given(
				Person.ref(ada),
				new PersonJoined({ name: Domain.sealedInTest(PersonName, ada, "Ada"), stamp }),
			),
			Story.given(Counter.ref(TASKS), new NumberTaken({ from: 0, to: 1, stamp })),
			Story.given(
				task,
				new TaskFiled({
					counter: TASKS,
					number: 1,
					title: Domain.sealedInTest(TaskTitle, task.id, "Add search"),
					description: Domain.sealedInTest(TaskDescription, task.id, ""),
					status: "backlog",
					priority: "none",
					assignee: null,
					stamp,
				}),
				new TaskProjectSet({ from: null, to: launch, stamp }),
			),
			Story.provide(CurrentStamp, stamp),
			Story.when(new TaskSetStatus({ taskId: task.id, was: "backlog", status: "done" })),
			Story.then(task, new TaskStatusSet({ from: "backlog", to: "done", stamp })),
		).pipe(
			Effect.andThen(
				Effect.sync(() => {
					expect([...history.events.keys()].toSorted()).toEqual([
						`${ada}:1`,
						`${TASKS}:1`,
						"task_1:1",
						"task_1:2",
						"task_1:3",
					])
					expect([...history.events.values()].filter((row) => row.problem !== null)).toEqual([])
					expect(history.records.get(task.id)).toMatchObject({
						type: "Task",
						seq: 3,
						event: "TaskStatusSet",
						project: launch,
						projectSeq: 2,
					})
					expect(history.records.get(ada)).toMatchObject({ type: "Person", seq: 1 })
				}),
			),
		)
	})
})
