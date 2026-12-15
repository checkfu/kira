import { oneLine, plainly } from "@kira/wire/MachineApi"
import type { MachineArchiving, SetupPlan } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type { MachineSession } from "./Bridge.ts"

// `kira-connector setup`: where this machine's owner reads what a project would run and copy here,
// and allows it. It is the one way to a yes. Said on this machine, about the text as this machine
// was given it, so no page, server or teammate can say it for them.

interface Waiting {
	readonly project: { readonly id: string; readonly title: string }
	readonly plan: SetupPlan
	/** the sessions that wait for it, by title */
	readonly titles: ReadonlyArray<string>
}

/** Each text that waits, once, with the sessions that wait for it. */
const waitingIn = (sessions: ReadonlyArray<MachineSession>): ReadonlyArray<Waiting> => {
	const found = new Map<string, Waiting>()
	for (const { project, setup, terminal, ending, title } of sessions) {
		if (
			terminal !== null ||
			ending === true ||
			project === null ||
			project === undefined ||
			setup === undefined ||
			(setup.plan.script ?? setup.plan.copy) === null
		) {
			continue
		}
		const key = JSON.stringify([project.id, setup.plan.script, setup.plan.copy])
		const titles = found.get(key)?.titles ?? []
		found.set(key, { project, plan: setup.plan, titles: [...titles, title] })
	}
	return [...found.values()]
}

/** A text, each line behind a bar, so none of it passes for something this program says. */
const quoted = (text: string) =>
	plainly(text)
		.split("\n")
		.map((line) => `  | ${line}`)
		.join("\n")

/** What is read before it is allowed: the whole text. */
const shownOf = ({ project, plan, titles }: Waiting): string =>
	[
		`Project: ${oneLine(project.title)}`,
		`Waiting for it: ${titles.map(oneLine).join(", ")}`,
		...(plan.script === null ? [] : ["Script to run:", quoted(plan.script)]),
		...(plan.copy === null ? [] : ["Files to copy into the worktree:", quoted(plan.copy)]),
		"It runs on this machine as you, for each new session of this project. Anyone in your Kira",
		"workspace can write it. If one character changes, you are asked again.",
	].join("\n")

/** What is read before an archive script is allowed. */
const archiveShownOf = (project: string, script: string): string =>
	[
		`Project: ${oneLine(project)}`,
		"Script to run when a session of it is archived:",
		quoted(script),
		"It runs on this machine as you, in the session's worktree, before its work is saved and the",
		"worktree is removed. Anyone in your Kira workspace can write it. If one character changes, you",
		"are asked again.",
	].join("\n")

/** Shows each text that waits and is not allowed yet, and keeps a yes to it. */
export const allowing = <E, R>({
	sessions,
	is,
	keep,
	archiving = [],
	isArchive,
	keepArchive,
	say,
	ask,
}: {
	readonly sessions: ReadonlyArray<MachineSession>
	readonly is: (project: string, plan: SetupPlan) => Effect.Effect<boolean, E, R>
	readonly keep: (project: string, plan: SetupPlan) => Effect.Effect<void, E, R>
	/** the projects with an archive script, or none said */
	readonly archiving?: ReadonlyArray<MachineArchiving>
	readonly isArchive: (project: string, script: string) => Effect.Effect<boolean, E, R>
	readonly keepArchive: (project: string, script: string) => Effect.Effect<void, E, R>
	readonly say: (line: string) => Effect.Effect<void>
	/** says this and answers the line typed after it */
	readonly ask: (line: string) => Effect.Effect<string>
}): Effect.Effect<void, E, R> =>
	Effect.gen(function* () {
		const left = yield* Effect.filter(waitingIn(sessions), ({ project, plan }) =>
			Effect.map(is(project.id, plan), (agreed) => !agreed),
		)
		const scripts = yield* Effect.filter(
			archiving.flatMap(({ project, script }) => (script === null ? [] : [{ project, script }])),
			({ project, script }) => Effect.map(isArchive(project.id, script), (agreed) => !agreed),
		)
		if (left.length === 0 && scripts.length === 0) {
			return yield* say("Nothing waits to be allowed on this machine.")
		}
		for (const each of left) {
			yield* say(shownOf(each))
			const typed = yield* ask("Allow this on this machine? Type yes to allow it: ")
			if (typed.trim().toLowerCase() === "yes") {
				yield* keep(each.project.id, each.plan)
				yield* say("Allowed. It runs within half a minute, while the connector is running here.")
			} else {
				yield* say(
					"Not allowed, and nothing runs. To start the agent without it, use the session's page in Kira.",
				)
			}
		}
		for (const { project, script } of scripts) {
			yield* say(archiveShownOf(project.title, script))
			const typed = yield* ask("Allow this on this machine? Type yes to allow it: ")
			if (typed.trim().toLowerCase() === "yes") {
				yield* keepArchive(project.id, script)
				yield* say("Allowed. It runs the next time a session of this project is archived.")
			} else {
				yield* say("Not allowed. Sessions are archived without it.")
			}
		}
	})
