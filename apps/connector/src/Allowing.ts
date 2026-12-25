import { oneLine, plainly } from "@kira/wire/MachineApi"
/** What this machine's owner allowed, as this machine keeps it. Only they add to it. */
export interface Agreements {
	readonly is: (project: string, text: ProjectText) => Effect.Effect<boolean>
}

import type {
	MachineArchiving,
	MachineOwnProgram,
	MachineProjectServers,
} from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type { ProjectText } from "./Agreed.ts"
import type { MachineSession } from "./Bridge.ts"

// `bun connector setup`: where this machine's owner reads what a project would run and copy here,
// and allows it. It is the one way to a yes. Said on this machine, about the text as this machine
// was given it, so no page, server or teammate can say it for them.

interface Waiting {
	/** none for what is this machine's own */
	readonly project: { readonly id: string; readonly title: string } | null
	readonly text: ProjectText
	/** the sessions that wait for it, by title; none for what waits for no session */
	readonly titles: ReadonlyArray<string>
}

/** What a session waits for a yes to: its setup before it starts, its run once it has. */
const textOf = ({ setup, terminal, ending, run }: MachineSession): ProjectText | undefined => {
	if (ending === true) {
		return undefined
	}
	if (terminal === null) {
		return setup === undefined || (setup.plan.script ?? setup.plan.copy) === null
			? undefined
			: { _tag: "Setup", plan: setup.plan }
	}
	return run === undefined ||
		run === null ||
		run.script === null ||
		run.stopping ||
		!(run.state === null || run.state._tag === "Asks")
		? undefined
		: { _tag: "Run", script: run.script }
}

/** Each text that waits, once, with the sessions that wait for it. */
const waitingIn = (sessions: ReadonlyArray<MachineSession>): ReadonlyArray<Waiting> => {
	const found = new Map<string, Waiting>()
	for (const session of sessions) {
		const { project, title } = session
		const text = textOf(session)
		if (text === undefined || project === null || project === undefined) {
			continue
		}
		const key = JSON.stringify([project.id, text])
		const titles = found.get(key)?.titles ?? []
		found.set(key, { project, text, titles: [...titles, title] })
	}
	return [...found.values()]
}

/** A text, each line behind a bar, so none of it passes for something this program says. */
const quoted = (text: string) =>
	plainly(text)
		.split("\n")
		.map((line) => `  | ${line}`)
		.join("\n")

/** What a tool server is given of this machine's environment, by name. */
const givenOf = (values: ReadonlyArray<string>): ReadonlyArray<string> =>
	values.length === 0
		? []
		: ["It is given these, read from this machine's environment:", quoted(values.join("\n"))]

/** What is read before each kind is allowed: the whole text, and when it would run. */
const wordsOf = (text: ProjectText): ReadonlyArray<string> => {
	switch (text._tag) {
		case "Setup": {
			return [
				...(text.plan.script === null ? [] : ["Script to run:", quoted(text.plan.script)]),
				...(text.plan.copy === null
					? []
					: ["Files to copy into the worktree:", quoted(text.plan.copy)]),
				"It runs on this machine as you, for each new session of this project. Anyone in your kira",
				"workspace can write it. If one character changes, you are asked again.",
			]
		}
		case "Run": {
			return [
				"Run script:",
				quoted(text.script),
				"It runs on this machine as you, each time you press Run in a session of this project. Anyone",
				"in your kira workspace can write it. If one character changes, you are asked again.",
			]
		}
		case "Archive": {
			return [
				"Script to run when a session of it is archived:",
				quoted(text.script),
				"It runs on this machine as you, in the session's worktree, before its work is saved and the",
				"worktree is removed. Anyone in your kira workspace can write it. If one character changes, you",
				"are asked again.",
			]
		}
		case "Browser": {
			return [
				"Browser that agents here may be given:",
				quoted(text.program),
				"Only a session you give one as you start it has it. It runs on this machine without a window,",
				"on an empty profile of its own that is deleted as the session ends, and never on yours. Its",
				"agent opens web pages in it, also ones only this machine can reach. You alone can watch it, on",
				"the session's page: the pictures pass through kira's server, which keeps none of them.",
			]
		}
		case "Server": {
			const { server } = text
			const values =
				server._tag === "Http"
					? server.values.map(({ header, from }) => `${header}: the value of ${from}`)
					: server.values.map(({ name, from }) => `${name}: the value of ${from}`)
			return [
				...(server._tag === "Http"
					? ["Tool server to send requests to:", quoted(server.url)]
					: [
							"Tool server to run, the program and then each of its arguments:",
							quoted([server.command, ...server.args].join("\n")),
						]),
				...givenOf(values),
				"Agents of new sessions of this project use it, as you, and it sees what they send it. Anyone in",
				"your kira workspace can change it. If one character changes, you are asked again.",
			]
		}
		case "OwnProgram": {
			const { command, args, values } = text.server
			return [
				"Program you gave this bot for its tools, and then each of its arguments:",
				quoted([command, ...args].join("\n")),
				...givenOf(values.map(({ name, from }) => `${name}: the value of ${from}`)),
				"It runs on this machine as you, whenever the bot's agent starts here, with your files and all",
				"that is set in this machine's environment in reach, and sees what the agent sends it. A command",
				"that names no version, as `npx` does by itself, may run another program later than it does now.",
				"The bot has only the tools you confirm in kira. If one character changes, you are asked again.",
			]
		}
	}
}

const shownOf = ({ project, text, titles }: Waiting): string =>
	[
		...(project === null
			? []
			: [`${text._tag === "OwnProgram" ? "Bot" : "Project"}: ${oneLine(project.title)}`]),
		...(titles.length === 0 ? [] : [`Waiting for it: ${titles.map(oneLine).join(", ")}`]),
		...wordsOf(text),
	].join("\n")

const SOON = "Allowed. It runs within half a minute, while the connector is running here."
/** What is said once it is allowed, and once it is not. */
const SAID = {
	Setup: {
		yes: SOON,
		no: "Not allowed, and nothing runs. To start the agent without it, use the session's page in kira.",
	},
	Run: {
		yes: SOON,
		no: "Not allowed, and nothing runs. To stop asking, press Stop on the session's page in kira.",
	},
	Archive: {
		yes: "Allowed. It runs the next time a session of this project is archived.",
		no: "Not allowed. Sessions are archived without it.",
	},
	Server: {
		yes: "Allowed. Agents started from now on have it.",
		no: "Not allowed. Agents start without it, and their sessions say so.",
	},
	OwnProgram: {
		yes: "Allowed. Check it now on the bot's page in kira, to see its tools and confirm them.",
		no: "Not allowed, and it is not run. The bot goes without it.",
	},
	Browser: {
		yes: "Allowed. A new session on this machine can be given one, where you start it in kira.",
		no: "Not allowed. No session here is given a browser.",
	},
} as const satisfies Readonly<
	Record<ProjectText["_tag"], { readonly yes: string; readonly no: string }>
>

/** Shows each text that waits and is not allowed yet, and keeps a yes to it. */
export const allowing = <E, R>({
	sessions,
	is,
	keep,
	archiving = [],
	servers = [],
	programs = [],
	browser,
	say,
	ask,
}: {
	readonly sessions: ReadonlyArray<MachineSession>
	readonly is: (project: string, text: ProjectText) => Effect.Effect<boolean, E, R>
	readonly keep: (project: string, text: ProjectText) => Effect.Effect<void, E, R>
	/** the projects with an archive script, or none said */
	readonly archiving?: ReadonlyArray<MachineArchiving>
	/** the projects with tool servers, or none said */
	readonly servers?: ReadonlyArray<MachineProjectServers>
	/** the programs this machine's owner gave their bots, or none said */
	readonly programs?: ReadonlyArray<MachineOwnProgram>
	/** the browser installed here; left out where there is none */
	readonly browser?: string | undefined
	readonly say: (line: string) => Effect.Effect<void>
	/** says this and answers the line typed after it */
	readonly ask: (line: string) => Effect.Effect<string>
}): Effect.Effect<void, E, R> =>
	Effect.gen(function* () {
		const scripts = archiving.flatMap(({ project, script }): ReadonlyArray<Waiting> =>
			script === null ? [] : [{ project, text: { _tag: "Archive", script }, titles: [] }],
		)
		const tools = servers.flatMap((each) =>
			each.servers.map((server): Waiting => ({
				project: each.project,
				text: { _tag: "Server", server },
				titles: [],
			})),
		)
		const given = programs.map(({ id, bot, server }): Waiting => ({
			project: { id, title: bot },
			text: { _tag: "OwnProgram", server },
			titles: [],
		}))
		const own: ReadonlyArray<Waiting> =
			browser === undefined
				? []
				: [{ project: null, text: { _tag: "Browser", program: browser }, titles: [] }]
		const left = yield* Effect.filter(
			[...waitingIn(sessions), ...scripts, ...tools, ...given, ...own],
			({ project, text }) => Effect.map(is(project?.id ?? "", text), (agreed) => !agreed),
		)
		if (left.length === 0) {
			return yield* say("Nothing waits to be allowed on this machine.")
		}
		for (const each of left) {
			yield* say(shownOf(each))
			const typed = yield* ask("Allow this on this machine? Type yes to allow it: ")
			const words = SAID[each.text._tag]
			if (typed.trim().toLowerCase() === "yes") {
				yield* keep(each.project?.id ?? "", each.text)
				yield* say(words.yes)
			} else {
				yield* say(words.no)
			}
		}
	})
