import type { Schema } from "effect"
import type { Board } from "./Board.ts"
import type { Doc } from "./Docs.ts"
import type { ProjectListed } from "./Projects.ts"
import { refusal } from "./Refused.ts"
import type { TaskListed } from "./Tasks.ts"
import type { Change } from "./Values.ts"
import type {
	ActivityLine,
	ChangeLine,
	DocSummary,
	LinkLine,
	MentionLine,
	MessageHit,
	ProjectSummary,
	TaskSummary,
	UpdateLine,
	DoorCall,
} from "./DoorSchemas.ts"
import { SAID, THREAD_SHOWN, dayText, linkWordOf } from "./DoorSchemas.ts"
import type { DoorFinders } from "./DoorFinders.ts"

const TASKS_IN_A_PROJECT = 100
const UPDATES_SHOWN = 5
export const projectSummaryOf = (project: ProjectListed, call: DoorCall): ProjectSummary => ({
	name: project.title,
	status: project.status,
	priority: project.priority,
	lead: project.lead,
	start: dayText(project.start),
	target: dayText(project.target),
	archived: project.archived,
	progress: { done: project.done, total: project.tasks },
	health: project.health,
	url: call.link(`/project/${project.id}`),
})

/** What the door answers when it is read: a task, a project or a doc in full, with its thread, activity and links. */
export const makeDoorRead = (board: Board, finders: DoorFinders) => {
	const {
		keyOf,
		keyOfTask,
		findTask,
		findProject,
		findChannel,

		findDoc,
	} = finders
	const summaryOf = (task: TaskListed, call: DoorCall): TaskSummary => ({
		key: keyOf(task.number),
		title: task.title,
		status: task.status,
		priority: task.priority,
		assignee: task.assignee,
		project: task.projectTitle,
		duplicateOf: keyOfTask(task.original),
		parent: keyOfTask(task.parent),
		// a disconnected agent's name, as it was
		delegate: task.delegate === null ? null : (board.agents.get(task.delegate)?.client ?? null),
		archived: task.archived,
		updatedAt: new Date(task.updatedAt).toISOString(),
		url: call.link(`/task/${keyOf(task.number)}`),
	})
	/** Who did something, as the app names them: "Ada", or "Ada via Claude". */
	const actors = () => {
		const names = new Map(board.people.everyone(0).map((person) => [person.email, person.name]))
		return (line: Change) => {
			const person = names.get(line.for ?? line.by) ?? line.for ?? line.by
			const via = line.kind === "agent" ? board.agentName(line.by) : undefined
			return via === undefined ? person : `${person} via ${via}`
		}
	}
	/** Messages with these words, newest first, named as threads name people. */
	const messagesWith = (words: string): ReadonlyArray<MessageHit> => {
		const names = new Map(board.people.everyone(0).map((person) => [person.email, person.name]))
		return board.messages.find(words, 50).map((message) => {
			const person = names.get(message.author) ?? message.author
			const via = message.by === message.author ? undefined : board.agentName(message.by)
			return {
				in:
					message.homeType === "channel"
						? `# ${message.homeTitle}`
						: message.homeNumber === null
							? message.homeTitle
							: keyOf(message.homeNumber),
				id: message.id,
				by: via === undefined ? person : `${person} via ${via}`,
				said: message.body.length > 300 ? `${message.body.slice(0, 299)}…` : message.body,
				at: new Date(message.createdAt).toISOString(),
			}
		})
	}
	/** A record's newest messages, oldest first, named as activity names people. */
	/** A project's newest updates, each with who wrote it as the thread names them. */
	const updatesOf = (project: string): ReadonlyArray<UpdateLine> => {
		const names = new Map(board.people.everyone(0).map((person) => [person.email, person.name]))
		return board.updates
			.of(project)
			.slice(0, UPDATES_SHOWN)
			.map((update) => {
				const person = names.get(update.author) ?? update.author
				const via = update.by === update.author ? undefined : board.agentName(update.by)
				return {
					id: update.id,
					health: update.health,
					by: via === undefined ? person : `${person} via ${via}`,
					said: update.description,
					at: new Date(update.createdAt).toISOString(),
				}
			})
	}
	/** Whether a text field a list shows of a record was written from outside. */
	const shownOutside = (type: "task" | "project" | "message" | "doc", id: string, field: string) =>
		board.outside(type, id).some((each) => each === field || each === "created")
	const outsideOf = (type: "task" | "project" | "doc", id: string) => {
		const fields = board.outside(type, id).filter((field) => field !== "archived")
		return fields.length === 0 ? {} : { outside: fields }
	}
	const threadOf = (type: "task" | "project" | "channel" | "doc", id: string) => {
		// a doc's comment quotes the doc: when an untrusted agent wrote the body, so are the quoted words
		const quoteOutside = type === "doc" && shownOutside("doc", id, "body")
		const names = new Map(board.people.everyone(0).map((person) => [person.email, person.name]))
		const all = board.messages.thread(type, id)
		return {
			thread: all.slice(-THREAD_SHOWN).map((message) => {
				const person = names.get(message.author) ?? message.author
				const via = message.by === message.author ? undefined : board.agentName(message.by)
				return {
					id: message.id,
					replyTo: message.parent,
					by: via === undefined ? person : `${person} via ${via}`,
					body: message.archived ? null : message.body,
					edited: message.updatedAt !== message.createdAt,
					at: new Date(message.createdAt).toISOString(),
					...(board.outside("message", message.id).some((field) => field !== "archived")
						? { outside: true }
						: {}),
					...(message.spot === null
						? {}
						: { quote: message.spot.quote, ...(quoteOutside ? { quoteOutside: true } : {}) }),
					...(message.resolved ? { resolved: true } : {}),
				}
			}),
			moreMessages: all.length > THREAD_SHOWN,
		}
	}
	/** Any change in words, with what it was on. */
	const changeLine = (line: Change): ChangeLine => {
		const who = actors()
		const kind = line.type === "task" || line.type === "project" ? line.type : null
		const on =
			line.type === "task"
				? (keyOfTask(line.record) ?? "a task")
				: line.type === "project"
					? (board.projects.get(line.record)?.title ?? "a project")
					: line.type
		const did =
			line.field === "created"
				? kind === "task"
					? "filed the task"
					: kind === "project"
						? "created the project"
						: `added a ${line.type}`
				: line.field === "archived"
					? line.now === true
						? kind === null
							? `removed a ${line.type}`
							: "archived it"
						: kind === null
							? `put back a ${line.type}`
							: "restored it"
					: kind === null
						? `changed a ${line.type}'s ${line.field}`
						: (SAID.get(line.field) ?? `changed ${line.field}`)
		const plain = (value: Schema.Json): string | null =>
			kind === null || value === null || typeof value === "object" ? null : String(value)
		const bare = line.field === "created" || line.field === "archived"
		return {
			change: line.seq,
			by: who(line),
			did: line.undoes === null ? did : `${did}, undoing change ${line.undoes}`,
			from: bare ? null : plain(line.was),
			to: bare ? null : plain(line.now),
			at: new Date(line.at).toISOString(),
			on,
			outside: line.outside,
		}
	}
	const activityOf = (type: "task" | "project", id: string): ReadonlyArray<ActivityLine> => {
		const who = actors()
		const projectNames = new Map<string, string>()
		const shown = (field: string, value: Schema.Json): string | null => {
			if (value === null || typeof value === "object") {
				return null
			}
			if (field === "project" && typeof value === "string") {
				if (!projectNames.has(value)) {
					projectNames.set(value, board.projects.get(value)?.title ?? value)
				}
				return projectNames.get(value) ?? value
			}
			if ((field === "start" || field === "target") && typeof value === "number") {
				return dayText(value)
			}
			if ((field === "original" || field === "parent") && typeof value === "string") {
				return keyOfTask(value) ?? value
			}
			return String(value)
		}
		const said = (line: Change): string =>
			line.field === "created"
				? type === "task"
					? "filed the task"
					: "created the project"
				: line.field === "archived"
					? line.now === true
						? "archived it"
						: "restored it"
					: (SAID.get(line.field) ?? `changed ${line.field}`)
		// a link's lines name the other end through the link, which history doesn't hold
		const links = board.links.of(type, id)
		const linkSaid = (line: Change) => {
			const link = links.find((each) => each.id === line.record)
			const other =
				link === undefined
					? "a record"
					: link.other.number === null
						? link.other.title
						: keyOf(link.other.number)
			const what = link === undefined ? "link" : `${linkWordOf(link)} ${other}`
			return line.field === "archived" && line.now === true
				? `unlinked: ${what}`
				: `linked: ${what}`
		}
		return board.activity(type, id).map((line) => {
			const did = line.type === "link" ? linkSaid(line) : said(line)
			const bare = line.type === "link" || line.field === "created" || line.field === "archived"
			return {
				change: line.seq,
				by: who(line),
				did: line.undoes === null ? did : `${did}, undoing change ${line.undoes}`,
				from: bare ? null : shown(line.field, line.was),
				to: bare ? null : shown(line.field, line.now),
				at: new Date(line.at).toISOString(),
			}
		})
	}

	/** A record's links that are on, named as TaskLink names them. */
	/** The files and the other apps' things on a record. */
	const onIt = (type: "task" | "project", id: string) => ({
		files: board.files.of(type, id).map(({ name, kind, size }) => ({ name, kind, size })),
		attachments: board.attachments
			.of(type, id)
			.map(({ title, address, app }) => ({ title, address, app })),
	})
	const linksOf = (type: "task" | "project", id: string): ReadonlyArray<LinkLine> =>
		board.links.of(type, id).flatMap((link) =>
			link.on
				? [
						{
							kind: linkWordOf(link),
							to: link.other.number === null ? link.other.title : keyOf(link.other.number),
							archived: link.other.archived,
						},
					]
				: [],
		)
	const projectById = (id: string, call: DoorCall): ProjectSummary => {
		const [project] = board.projects.list({ ids: [id], archived: true }, { take: 1 }).entries
		if (project === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists what there is.")
		}
		return projectSummaryOf(project, call)
	}

	const docSummaryOf = (doc: Doc, call: DoorCall): DocSummary => ({
		id: doc.id,
		title: doc.title,
		project: doc.project === null ? null : (board.projects.get(doc.project)?.title ?? null),
		task: doc.home?.startsWith("task:") === true ? keyOfTask(doc.home.slice(5)) : null,
		under: doc.home?.startsWith("doc:") === true ? doc.home.slice(4) : null,
		archived: doc.archived || doc.hidden,
		base: doc.body,
		updatedAt: new Date(doc.updatedAt).toISOString(),
		url: call.link(`/doc/${doc.id}`),
	})

	/** Where a message was said, as the door names it and as a person opens it; undefined once that is gone. */
	const placeOf = (
		message: { readonly homeType: "task" | "project" | "channel" | "doc"; readonly home: string },
		call: DoorCall,
	): { readonly in: string; readonly url: string } | undefined => {
		if (message.homeType === "channel") {
			const channel = board.channels.get(message.home)
			return channel === undefined
				? undefined
				: { in: `# ${channel.title}`, url: call.link(`/chat/${channel.id}`) }
		}
		if (message.homeType === "doc") {
			const doc = board.docs.get(message.home)
			return doc === undefined ? undefined : { in: doc.title, url: call.link(`/doc/${doc.id}`) }
		}
		if (message.homeType === "task") {
			const key = keyOfTask(message.home)
			return key === null ? undefined : { in: key, url: call.link(`/task/${key}`) }
		}
		const project = board.projects.get(message.home)
		return project === undefined
			? undefined
			: { in: project.title, url: call.link(`/project/${project.id}`) }
	}
	/**
	 * The messages that name the agent calling, oldest first, marked read as
	 * they are handed over. One whose message or place is gone by now is
	 * skipped, and stays read: it never holds back the ones behind it.
	 */
	const mentionsOf = (call: DoorCall) => {
		const { mentions, more } = board.agentMentions.read(call.actor)
		const names = new Map(board.people.everyone(0).map((person) => [person.email, person.name]))
		return {
			messages: mentions.flatMap((mention): ReadonlyArray<MentionLine> => {
				const message = board.messages.get(mention.message)
				const place = message === undefined ? undefined : placeOf(message, call)
				if (message === undefined || message.archived || place === undefined) {
					return []
				}
				const person = names.get(message.author) ?? message.author
				const via = message.by === message.author ? undefined : board.agentName(message.by)
				return [
					{
						id: message.id,
						in: place.in,
						replyTo: message.parent,
						by: via === undefined ? person : `${person} via ${via}`,
						said: message.body,
						at: new Date(message.createdAt).toISOString(),
						url: place.url,
						// the message's own mark: from outside, or written by an agent its person doesn't trust
						...(board.outside("message", message.id).some((field) => field !== "archived")
							? { outside: true }
							: {}),
					},
				]
			}),
			more,
		}
	}

	/** A task or a project in full: what `get` answers with. */
	const read = (
		given: {
			readonly mentions?: boolean | undefined
			readonly key?: string | undefined
			readonly project?: string | undefined
			readonly channel?: string | undefined
			readonly doc?: string | undefined
			readonly code?: string | undefined
		},
		call: DoorCall,
	) => {
		if (given.mentions === true) {
			return { mentions: mentionsOf(call) }
		}
		if (given.doc !== undefined) {
			const doc = findDoc(given.doc)
			return {
				doc: {
					...docSummaryOf(doc, call),
					markdown: doc.text,
					...outsideOf("doc", doc.id),
					...threadOf("doc", doc.id),
				},
			}
		}
		if (given.key !== undefined) {
			const listed = findTask(given.key)
			const task = board.tasks.get(listed.id)
			return {
				task: {
					...summaryOf(listed, call),
					description: task?.description ?? "",
					filedAt: new Date(listed.createdAt).toISOString(),
					activity: activityOf("task", listed.id),
					...outsideOf("task", listed.id),
					links: linksOf("task", listed.id),
					...onIt("task", listed.id),
					...threadOf("task", listed.id),
				},
			}
		}
		if (given.project !== undefined) {
			const listed = findProject(given.project)
			const page = board.tasks.list({ project: listed.id }, { take: TASKS_IN_A_PROJECT })
			return {
				project: {
					...projectSummaryOf(listed, call),
					description: board.projects.get(listed.id)?.description ?? "",
					tasks: page.entries.map((task) => summaryOf(task, call)),
					moreTasks: page.cursor !== null,
					activity: activityOf("project", listed.id),
					...outsideOf("project", listed.id),
					links: linksOf("project", listed.id),
					...onIt("project", listed.id),
					updates: updatesOf(listed.id),
					...threadOf("project", listed.id),
				},
			}
		}
		if (given.channel !== undefined) {
			const channel = findChannel(given.channel)
			return {
				channel: {
					name: channel.title,
					topic: channel.description,
					...threadOf("channel", channel.id),
				},
			}
		}
		if (given.code !== undefined) {
			const session = board.code.get(given.code)
			if (session === undefined) {
				throw refusal("NotFound", "There is no coding session with that id.")
			}
			const names = new Map(board.people.everyone(0).map((each) => [each.email, each.name]))
			const first = board
				.history("code_session", session.id)
				.find((line) => line.field === "created")
			const via =
				first === undefined || first.by === session.owner ? undefined : board.agentName(first.by)
			const person = names.get(session.owner) ?? session.owner
			return {
				code: {
					id: session.id,
					title: session.title,
					// how its machine last said it stands; null before its terminal started, or in the cloud
					state: session.state,
					machine:
						session.machine === null
							? null
							: (board.machines
									.of(session.owner, { revoked: true })
									.find((machine) => machine.id === session.machine)?.name ?? null),
					tool: session.harness,
					startedBy: via === undefined ? person : `${person} via ${via}`,
					archived: session.archived,
					url: call.link(`/code/${session.id}`),
					...(board.outside("code_session", session.id).length > 0 ? { outside: true } : {}),
				},
			}
		}
		throw refusal(
			"BadInput",
			"Give a task's key, a project's name, a channel's name, a doc's id, or a coding session's id, or ask for your mentions.",
		)
	}
	return {
		summaryOf,
		messagesWith,
		shownOutside,
		changeLine,
		activityOf,
		projectById,
		docSummaryOf,
		read,
	}
}
