import { Backup } from "@kira/board/Backup"
import { Api } from "@kira/board/Api"
import { AgentId } from "@kira/board/Agents"
import { CodeSession, CodeSessionField, CodeSessionListed } from "@kira/board/CodeSessions"
import { NewProject, Project, ProjectField, ProjectListed } from "@kira/board/Projects"
import { BodyDigest, Doc, DocField, NewDoc } from "@kira/board/Docs"
import { Refused } from "@kira/board/Refused"
import { GoBackLine } from "@kira/board/GoBack"
import { UndoGroup, UndoRun } from "@kira/board/Sessions"
import { PeopleMatches } from "@kira/board/Imports"
import { NewLink } from "@kira/board/Links"
import { StarType } from "@kira/board/Stars"
import { NoticeState, SubjectType } from "@kira/board/Notices"
import { Approval } from "@kira/board/Approvals"
import { AttachmentHome, NewAttachment } from "@kira/board/Attachments"
import { FileHome } from "@kira/board/Files"
import { NewUpdate, Update } from "@kira/board/Updates"
import { HomeType, Message, MessageField, NewMessage } from "@kira/board/Messages"
import { Value } from "@kira/board/Sql"
import { NewTask, Task, TaskField, TaskFilter, TaskListed } from "@kira/board/Tasks"
import type { Change } from "@kira/board/Values"
import { Id } from "@kira/board/Values"
import { Cause, Context, DateTime, Effect, Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { RpcClient, RpcSerialization } from "effect/rpc"
import type { RpcClientError } from "effect/rpc"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Command, Query, UiRpc } from "effect/ui"
import type { Actor, DetailedTask, Person, TaskChange } from "./Task.ts"
import type { DetailedProject, Project as ShownProject, ProjectChange } from "./Project.ts"

/**
 * The screens' data: every read and change goes to the workspace's board
 * through one typed client of its contract (`@kira/board/Api`). Reads are
 * queries the screens hold; changes are commands that patch what the screen
 * shows at once and read again when the server answers.
 */

/** The one client of the board's contract. */
export class KiraClient extends Context.Service<
	KiraClient,
	RpcClient.FromGroup<typeof Api, RpcClientError.RpcClientError>
>()("kira/Client") {
	static readonly layer = Layer.effect(KiraClient, RpcClient.make(Api)).pipe(
		Layer.provide(RpcClient.layerProtocolHttp({ url: "/api/rpc" })),
		Layer.provide(RpcSerialization.layerNdjson),
	)
}

/** Builds something from the client, as a layer's build step. */
const withClient = <A>(
	build: (
		client: RpcClient.FromGroup<typeof Api, RpcClientError.RpcClientError>,
		keyed: Keyed,
	) => A,
) =>
	Effect.gen(function* () {
		const random = yield* SecureRandom.SecureRandom
		const keyed: Keyed = (send) => Effect.flatMap(random.uuidV4(), send)
		return build(yield* KiraClient, keyed)
	})

/** Sends a command with a key made once per intent, so the board runs it once whatever happens on the way. */
type Keyed = <A, E>(send: (key: string) => Effect.Effect<A, E>) => Effect.Effect<A, E>

/** How many tasks a list asks for at a time. */
export const TASKS_A_PAGE = 100
/** How many projects or sessions are read at a time when a screen needs them all. */
const ALL_A_PAGE = 200

/** What a read or a change fails with: the board said no, or it could not be reached. */
const Failure = Schema.Union([Refused, UiRpc.UiRpcError])

export class SignedOut extends Schema.TaggedError<SignedOut, { readonly brand: unique symbol }>()(
	"SignedOut",
	{},
) {}

/**
 * The person signed in, and the workspace's prefix, once they have joined.
 * Someone the gate let in who hasn't joined yet is SignedOut here: the
 * welcome screen (Welcome.ts) asks them to join, or to restore a backup first.
 */
export class GetMe extends Query.Service<GetMe>()("kira/GetMe", {
	success: Schema.Struct({ email: Schema.String, name: Schema.String, prefix: Schema.String }),
	error: SignedOut,
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				client.Me().pipe(
					Effect.mapError(() => new SignedOut()),
					Effect.flatMap(({ email, name, prefix }) =>
						name === null ? Effect.fail(new SignedOut()) : Effect.succeed({ email, name, prefix }),
					),
				),
		),
	)
}

/** Who the gate let in, joined or not: what the welcome screen needs. */
export class Whoami extends UiRpc.QueryService<Whoami>()("kira/Whoami", {
	group: Api,
	client: KiraClient,
	tag: "Me",
	staleTime: "1 hour",
}) {}

const Settled = Schema.Struct({ error: Schema.NullOr(Schema.String) })
const reload = Effect.sync(() => location.reload())
const settledBy = <E>(
	effect: Effect.Effect<void, E>,
	words: (error: E) => string,
): Effect.Effect<typeof Settled.Type> =>
	effect.pipe(
		Effect.as({ error: null }),
		Effect.catch((error: E) => Effect.succeed({ error: words(error) })),
	)
const refusalWords = (error: unknown, otherwise: string) =>
	Schema.is(Refused)(error) ? error.message : otherwise

/** Joins the workspace under a name, then opens it afresh: every screen reads as a member. */
export class JoinWorkspace extends Command.Service<JoinWorkspace>()("kira/JoinWorkspace", {
	args: { name: Schema.String, prefix: Schema.optional(Schema.String) },
	success: Settled,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ name, prefix }) =>
					settledBy(
						client
							.Join(prefix === undefined ? { name } : { name, prefix })
							.pipe(Effect.andThen(reload)),
						(error) => refusalWords(error, "Couldn't reach the workspace. Try again."),
					),
		),
	)
}

/**
 * Puts a backup file into a workspace that holds nothing yet, then opens it
 * afresh. Refused once anything is here, so it is offered before joining.
 */
export class RestoreBackup extends Command.Service<RestoreBackup>()("kira/RestoreBackup", {
	args: { file: Schema.instanceOf(File) },
	success: Settled,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ file }) =>
					settledBy(
						Effect.tryPromise({
							try: () => file.text(),
							catch: () => "Couldn't read the file.",
						}).pipe(
							Effect.flatMap((text) =>
								Effect.mapError(
									Schema.decodeEffect(Schema.fromJsonString(Backup))(text),
									() => "This isn't a Kira backup file.",
								),
							),
							Effect.flatMap((backup) => client.BackupRestore({ backup })),
							Effect.andThen(reload),
						),
						(error) =>
							typeof error === "string"
								? error
								: refusalWords(error, "Couldn't reach the workspace. Try again."),
					),
		),
	)
}

/** Everything the workspace holds, saved as a JSON file. Only a person may take it. */
export class DownloadBackup extends Command.Service<DownloadBackup>()("kira/DownloadBackup", {
	args: {},
	success: Settled,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				settledBy(
					Effect.all([client.BackupTake(), DateTime.now]).pipe(
						Effect.flatMap(([backup, now]) =>
							Effect.sync(() => {
								const url = URL.createObjectURL(
									new Blob([JSON.stringify(backup)], { type: "application/json" }),
								)
								const link = document.createElement("a")
								link.href = url
								link.download = `kira-backup-${DateTime.formatIsoDateUtc(now)}.json`
								link.click()
								URL.revokeObjectURL(url)
							}),
						),
					),
					(error) => refusalWords(error, "Couldn't reach the workspace. Try again."),
				),
		),
	)
}

export class People extends UiRpc.QueryService<People>()("kira/People", {
	group: Api,
	client: KiraClient,
	tag: "People",
	staleTime: "1 minute",
}) {}

export class Agents extends UiRpc.QueryService<Agents>()("kira/Agents", {
	group: Api,
	client: KiraClient,
	tag: "Agents",
	staleTime: "1 minute",
}) {}

export class TaskCounts extends UiRpc.QueryService<TaskCounts>()("kira/TaskCounts", {
	group: Api,
	client: KiraClient,
	tag: "TaskCounts",
	staleTime: "30 seconds",
}) {}

export class TaskGet extends UiRpc.QueryService<TaskGet>()("kira/TaskGet", {
	group: Api,
	client: KiraClient,
	tag: "TaskGet",
	staleTime: "30 seconds",
}) {}

export class ProjectGet extends UiRpc.QueryService<ProjectGet>()("kira/ProjectGet", {
	group: Api,
	client: KiraClient,
	tag: "ProjectGet",
	staleTime: "30 seconds",
}) {}

/** Every doc, without its text: the tree the sidebar draws. */
export class Docs extends UiRpc.QueryService<Docs>()("kira/Docs", {
	group: Api,
	client: KiraClient,
	tag: "DocList",
	staleTime: "1 minute",
}) {}

export class DocGet extends UiRpc.QueryService<DocGet>()("kira/DocGet", {
	group: Api,
	client: KiraClient,
	tag: "DocGet",
	staleTime: "30 seconds",
}) {}

export class CodeGet extends UiRpc.QueryService<CodeGet>()("kira/CodeGet", {
	group: Api,
	client: KiraClient,
	tag: "CodeGet",
	staleTime: "30 seconds",
}) {}

/** The channels, by name, each with how much is new to the reader. */
export class Channels extends UiRpc.QueryService<Channels>()("kira/Channels", {
	group: Api,
	client: KiraClient,
	tag: "Channels",
	staleTime: "1 minute",
}) {}

/** Every machine people connected to run Code sessions on: everyone sees them all. */
export class Machines extends UiRpc.QueryService<Machines>()("kira/Machines", {
	group: Api,
	client: KiraClient,
	tag: "Machines",
	staleTime: "1 minute",
}) {}

const TaskPage = Schema.Struct({
	entries: Schema.Array(TaskListed),
	cursor: Schema.NullOr(Schema.String),
})

/** A list of tasks, a page at a time: more as the reader scrolls. */
export class Tasks extends Query.InfiniteService<Tasks>()("kira/Tasks", {
	args: {
		filter: TaskFilter,
		order: Schema.optional(Schema.Literals(["newest", "oldest", "board"])),
	},
	page: TaskPage,
	items: (page) => page.entries,
	key: (task) => task.id,
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	cursor: Schema.String,
	next: (page) => Option.fromNullishOr(page.cursor),
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ filter, order }, cursor) =>
					UiRpc.wrap(
						client.TaskList({
							filter,
							take: TASKS_A_PAGE,
							...(order === undefined ? {} : { order }),
							...Option.match(cursor, { onNone: () => ({}), onSome: (after) => ({ after }) }),
						}),
					),
		),
	)
}

/** Every page of a list, for the lists a screen needs whole: a workspace has few projects and sessions. */
const allPages = <A>(
	read: (
		after: string | undefined,
	) => Effect.Effect<
		{ readonly entries: ReadonlyArray<A>; readonly cursor: string | null },
		RpcClientError.RpcClientError | Refused
	>,
) =>
	Effect.gen(function* () {
		const all: Array<A> = []
		let after: string | undefined
		do {
			const page = yield* read(after)
			all.push(...page.entries)
			after = page.cursor ?? undefined
		} while (after !== undefined)
		return all
	}).pipe(UiRpc.wrap)

/** Every project, archived ones too, newest first. Lists leave archived ones out themselves. */
export class Projects extends Query.Service<Projects>()("kira/Projects", {
	success: Schema.Array(ProjectListed),
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				allPages((after) =>
					client.ProjectList({
						filter: { archived: true },
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				),
		),
	)
}

/** The caller's coding sessions, archived ones too, newest first. */
export class CodeSessions extends Query.Service<CodeSessions>()("kira/CodeSessions", {
	success: Schema.Array(CodeSessionListed),
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				allPages((after) =>
					client.CodeList({
						filter: { archived: true },
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				),
		),
	)
}

/** Everyone's coding sessions, the caller's among them, newest first. */
export class TeamCodeSessions extends Query.Service<TeamCodeSessions>()("kira/TeamCodeSessions", {
	success: Schema.Array(CodeSessionListed),
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				allPages((after) =>
					client.CodeList({
						filter: { everyone: true },
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				),
		),
	)
}

const changeOf = <S extends { readonly entries: ReadonlyArray<{ readonly id: string }> }>(
	page: S,
	id: string,
	change: Readonly<Record<string, Value>>,
): S => ({
	...page,
	entries: page.entries.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)),
})

export class FileTask extends Command.Service<FileTask>()("kira/FileTask", {
	args: { task: NewTask },
	success: Task,
	error: Failure,
	// a subtask shows on its parent's page
	invalidates: () => [Tasks, TaskCounts, Projects, TaskGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ task }) =>
					UiRpc.wrap(keyed((key) => client.TaskFile({ task, key }))),
		),
	)
}

/** A task's or project's thread, oldest first. */
/** One search over tasks, projects and messages. */
export class Everything extends UiRpc.QueryService<Everything>()("kira/Search", {
	group: Api,
	client: KiraClient,
	tag: "Search",
	staleTime: "30 seconds",
}) {}

export class Thread extends UiRpc.QueryService<Thread>()("kira/Thread", {
	group: Api,
	client: KiraClient,
	tag: "Thread",
	staleTime: "30 seconds",
}) {}

/** A project's updates, newest first. */
export class UpdatesOf extends UiRpc.QueryService<UpdatesOf>()("kira/Updates", {
	group: Api,
	client: KiraClient,
	tag: "Updates",
	staleTime: "30 seconds",
}) {}

/** Posts an update on a project; the project's health in lists follows it. */
export class PostUpdate extends Command.Service<PostUpdate>()("kira/PostUpdate", {
	args: { update: NewUpdate },
	success: Update,
	error: Failure,
	invalidates: ({ update }) => [UpdatesOf.entry({ project: update.project }), Projects],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ update }) =>
					UiRpc.wrap(keyed((key) => client.UpdatePost({ update, key }))),
		),
	)
}

/** Archives an update or restores it: the one change an update takes. */
export class ArchiveUpdate extends Command.Service<ArchiveUpdate>()("kira/ArchiveUpdate", {
	args: { id: Id, project: Id, archived: Schema.Boolean },
	success: Update,
	error: Failure,
	invalidates: ({ project }) => [UpdatesOf.entry({ project }), Projects],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.UpdateEdit({ id, field: "archived", was: !archived, to: archived, key }),
						),
					),
		),
	)
}

/**
 * Posts a message with the files picked for it: each goes up first, then
 * one post names them all, so the message and its files arrive together.
 */
export class PostMessage extends Command.Service<PostMessage>()("kira/PostMessage", {
	args: {
		message: NewMessage,
		uploads: Schema.optional(Schema.Array(Schema.instanceOf(globalThis.File))),
	},
	success: Message,
	error: Failure,
	invalidates: ({ message }) => [Thread.entry({ homeType: message.homeType, home: message.home })],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const upload = yield* makeUpload
			const random = yield* SecureRandom.SecureRandom
			const client = yield* KiraClient
			return ({ message, uploads = [] }) =>
				Effect.gen(function* () {
					const files = yield* Effect.forEach(uploads, (file) =>
						Effect.promise(() => file.arrayBuffer()).pipe(
							Effect.flatMap((bytes) => upload(file.name, file.type, bytes)),
						),
					)
					const key = yield* random.uuidV4()
					return yield* UiRpc.wrap(
						client.MessagePost({
							message: files.length === 0 ? message : { ...message, files },
							key,
						}),
					)
				})
		}),
	)
}

/** Puts the caller's emoji on a message, or takes it off. Not a change in history: the thread is read again. */
export class SetEmoji extends Command.Service<SetEmoji>()("kira/SetEmoji", {
	args: { message: Id, homeType: HomeType, home: Id, emoji: Schema.String, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ homeType, home }) => [Thread.entry({ homeType, home })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ message, emoji, on }) =>
					UiRpc.wrap(client.EmojiSet({ message, emoji, on })),
		),
	)
}

export class EditMessage extends Command.Service<EditMessage>()("kira/EditMessage", {
	args: {
		id: Id,
		homeType: HomeType,
		home: Id,
		field: MessageField,
		was: Value,
		to: Value,
	},
	success: Message,
	error: Failure,
	invalidates: ({ homeType, home }) => [Thread.entry({ homeType, home })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.MessageEdit({ id, field, was, to, key }))),
		),
	)
}

export class EditTask extends Command.Service<EditTask>()("kira/EditTask", {
	args: { id: Id, number: Schema.Int, field: TaskField, was: Value, to: Value },
	success: Task,
	error: Failure,
	optimistic: ({ id, number, field, to }) => [
		Tasks.patchAll((page) => changeOf(page, id, { [field]: to })),
		TaskGet.patch({ number }, (detail) => ({ ...detail, task: { ...detail.task, [field]: to } })),
	],
	invalidates: ({ number }) => [Tasks, TaskCounts, Projects, TaskGet.entry({ number })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.TaskEdit({ id, field, was, to, key }))),
		),
	)
}

/** Erases an archived task for good: a person's choice, on the task's page. It can't be undone. */
export class PurgeTask extends Command.Service<PurgeTask>()("kira/PurgeTask", {
	args: { id: Id, number: Schema.Int },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ number }) => [Tasks, TaskCounts, Projects, TaskGet.entry({ number })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					UiRpc.wrap(keyed((key) => client.TaskPurge({ id, key }))),
		),
	)
}

/** The newest refused commands: who sent each, which command and why. */
export class RefusalsOf extends UiRpc.QueryService<RefusalsOf>()("kira/Refusals", {
	group: Api,
	client: KiraClient,
	tag: "Refusals",
	staleTime: "10 seconds",
}) {}

/** What the signed-in person starred. */
export class StarsOf extends UiRpc.QueryService<StarsOf>()("kira/Stars", {
	group: Api,
	client: KiraClient,
	tag: "Stars",
	staleTime: "1 minute",
}) {}

/** Stars a record for the signed-in person, or takes the star off: their own, not history. */
export class SetStar extends Command.Service<SetStar>()("kira/SetStar", {
	args: { type: StarType, id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	// no pulse moves for a star: this read is the one that shows it
	invalidates: () => [StarsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ type, id, on }) =>
					UiRpc.wrap(client.StarSet({ type, id, on })),
		),
	)
}

/** The signed-in person's inbox: their notices and how many are unread. */
export class InboxOf extends UiRpc.QueryService<InboxOf>()("kira/Inbox", {
	group: Api,
	client: KiraClient,
	tag: "InboxRead",
	staleTime: "1 minute",
}) {}

/** Marks one of the signed-in person's notices read, unread or done: their own, not history. */
export class MarkNotice extends Command.Service<MarkNotice>()("kira/MarkNotice", {
	args: { id: Schema.Int, state: NoticeState },
	success: Schema.Void,
	error: Failure,
	// no pulse moves for it: this read is the one that shows it
	invalidates: () => [InboxOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, state }) =>
					UiRpc.wrap(client.NoticeMark({ id, state })),
		),
	)
}

/** How the signed-in person hears of things: a browser notice while Kira is in another tab. */
export class NotifySettingsOf extends UiRpc.QueryService<NotifySettingsOf>()(
	"kira/NotifySettings",
	{
		group: Api,
		client: KiraClient,
		tag: "NotificationsGet",
		staleTime: "1 hour",
	},
) {}

/** Changes how the signed-in person hears of things. */
export class SetNotifySettings extends UiRpc.CommandService<SetNotifySettings>()(
	"kira/SetNotifySettings",
	{
		group: Api,
		client: KiraClient,
		tag: "NotificationsSet",
		invalidates: () => [NotifySettingsOf],
	},
) {}

/** What this browser allows: "granted", "denied", "default", or "unsupported" where it has no notices. */
export const notifyPermission = (): string =>
	typeof Notification === "undefined" ? "unsupported" : Notification.permission

/** Asks this browser to allow notices, and answers what it allows now. */
export class AskNotifyPermission extends Command.Service<AskNotifyPermission>()(
	"kira/AskNotifyPermission",
	{
		args: {},
		success: Schema.String,
	},
) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			typeof Notification === "undefined"
				? Effect.succeed("unsupported")
				: Effect.promise(() => Notification.requestPermission()).pipe(
						Effect.orElseSucceed(() => notifyPermission()),
					),
		),
	)
}

/** Shows a notice from the browser, if it allows them; pressing it brings Kira forward on `href`. */
export class ShowBrowserNotice extends Command.Service<ShowBrowserNotice>()(
	"kira/ShowBrowserNotice",
	{
		args: { title: Schema.String, body: Schema.String, href: Schema.String, tag: Schema.String },
		success: Schema.Void,
	},
) {
	static readonly layer = this.toLayer(
		Effect.succeed(({ title, body, href, tag }) =>
			Effect.sync(() => {
				if (notifyPermission() !== "granted") {
					return
				}
				const shown = new Notification(title, { body, tag })
				shown.addEventListener("click", () => {
					window.focus()
					location.assign(href)
					shown.close()
				})
			}),
		),
	)
}

/** The files on a task, a project or a message, oldest first. */
export class FilesOf extends UiRpc.QueryService<FilesOf>()("kira/Files", {
	group: Api,
	client: KiraClient,
	tag: "Files",
	staleTime: "1 minute",
}) {}

/** SHA-256 of some bytes, in hex: what the board checks an upload against. */
const digestOf = (bytes: ArrayBuffer) =>
	Effect.promise(() => crypto.subtle.digest("SHA-256", bytes)).pipe(
		Effect.map((hash) =>
			[...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
		),
	)

/** Says what an upload the server turned away was refused for, as the board would. */
const uploadRefused = (message: string) => new Refused({ tag: "BadInput", message })

/**
 * Sends bytes up under a new id and answers the id: they wait an hour for
 * whoever sent them to attach them, or to post a message naming them.
 */
const makeUpload = Effect.gen(function* () {
	const random = yield* SecureRandom.SecureRandom
	const http = yield* HttpClient.HttpClient
	return (name: string, type: string, bytes: ArrayBuffer) =>
		Effect.gen(function* () {
			const id = `file_${(yield* random.uuidV4()).replaceAll("-", "")}`
			const digest = yield* digestOf(bytes)
			const answer = yield* http
				.execute(
					HttpClientRequest.put(`/api/files/${id}`).pipe(
						HttpClientRequest.setUrlParams({
							name,
							kind: type === "" ? "application/octet-stream" : type,
							digest,
						}),
						HttpClientRequest.bodyUint8Array(new Uint8Array(bytes)),
					),
				)
				.pipe(
					Effect.mapError(() =>
						uploadRefused(`${name} couldn't be sent. Check your connection and try again.`),
					),
				)
			if (answer.status >= 400) {
				const said = yield* answer.json.pipe(
					Effect.map((body) =>
						typeof body === "object" &&
						body !== null &&
						"error" in body &&
						typeof body.error === "string"
							? body.error
							: null,
					),
					Effect.orElseSucceed(() => null),
				)
				return yield* uploadRefused(`${name}: ${said ?? "it couldn't be uploaded."}`)
			}
			return id
		})
})

/**
 * Uploads files and attaches each to a task or a project: the bytes go up
 * first, under a new id, then the board attaches them. `uri` is where the
 * browser holds each one now.
 */
export class AttachFiles extends Command.Service<AttachFiles>()("kira/AttachFiles", {
	args: {
		homeType: FileHome,
		home: Schema.String,
		files: Schema.Array(
			Schema.Struct({ name: Schema.String, type: Schema.String, uri: Schema.String }),
		),
	},
	success: Schema.Void,
	error: Failure,
	invalidates: ({ homeType, home }) => [FilesOf.entry({ homeType, home })],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const random = yield* SecureRandom.SecureRandom
			const client = yield* KiraClient
			const http = yield* HttpClient.HttpClient
			const upload = yield* makeUpload
			return ({ homeType, home, files }) =>
				Effect.forEach(
					files,
					(file) =>
						Effect.gen(function* () {
							// the browser holds the file at its uri until it goes up
							const bytes = yield* http.get(file.uri).pipe(
								Effect.flatMap((answer) => answer.arrayBuffer),
								Effect.mapError(() => uploadRefused(`${file.name} couldn't be read.`)),
							)
							const id = yield* upload(file.name, file.type, bytes)
							const key = yield* random.uuidV4()
							yield* UiRpc.wrap(client.FileAttach({ id, homeType, home, key }))
						}),
					{ discard: true },
				)
		}),
	)
}

/** Takes a file off what it is on, or puts it back: it stays in history either way. */
export class ArchiveFile extends Command.Service<ArchiveFile>()("kira/ArchiveFile", {
	args: { id: Schema.String, homeType: FileHome, home: Schema.String, archived: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ homeType, home }) => [FilesOf.entry({ homeType, home })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					UiRpc.wrap(
						keyed((key) => client.FileEdit({ id, was: !archived, to: archived, key })),
					).pipe(Effect.asVoid),
		),
	)
}

/** The addresses attached to a task or a project: another app's thing, shown here. */
export class AttachmentsOf extends UiRpc.QueryService<AttachmentsOf>()("kira/Attachments", {
	group: Api,
	client: KiraClient,
	tag: "Attachments",
	staleTime: "1 minute",
}) {}

/** Attaches a web address to a task or a project. */
export class AttachLink extends Command.Service<AttachLink>()("kira/AttachLink", {
	args: { attachment: NewAttachment },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ attachment }) => [
		AttachmentsOf.entry({ homeType: attachment.homeType, home: attachment.home }),
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ attachment }) =>
					UiRpc.wrap(keyed((key) => client.AttachmentAttach({ attachment, key }))).pipe(
						Effect.asVoid,
					),
		),
	)
}

/** Detaches an address, or puts it back. */
export class DetachLink extends Command.Service<DetachLink>()("kira/DetachLink", {
	args: { id: Id, homeType: AttachmentHome, home: Id, archived: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ homeType, home }) => [AttachmentsOf.entry({ homeType, home })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					UiRpc.wrap(
						keyed((key) => client.AttachmentEdit({ id, was: !archived, to: archived, key })),
					).pipe(Effect.asVoid),
		),
	)
}

/** Commands held for a person's yes, oldest first. Every member sees them. */
export class ApprovalsOf extends UiRpc.QueryService<ApprovalsOf>()("kira/Approvals", {
	group: Api,
	client: KiraClient,
	tag: "Approvals",
	// a held command moves no pulse: read again soon, and when the tab comes back
	staleTime: "15 seconds",
}) {}

/** Answers a held command: on a yes it runs as the agent, and the settled approval says what became of it. */
export class AnswerApproval extends Command.Service<AnswerApproval>()("kira/AnswerApproval", {
	args: { id: Schema.String, yes: Schema.Boolean },
	success: Approval,
	error: Failure,
	invalidates: () => [ApprovalsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, yes }) =>
					UiRpc.wrap(client.ApprovalAnswer({ id, yes })),
		),
	)
}

/** Reads the inbox and the held commands again: when the tab comes back, as nothing else would tell it. */
export class RefreshInbox extends Command.Service<RefreshInbox>()("kira/RefreshInbox", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.all([InboxOf.invalidate(), ApprovalsOf.invalidate()], { discard: true }),
		),
	)
}

/** Whether the signed-in person follows a task's or project's thread. */
export class FollowingOf extends UiRpc.QueryService<FollowingOf>()("kira/Following", {
	group: Api,
	client: KiraClient,
	tag: "Following",
	staleTime: "1 minute",
}) {}

/** Follows a thread for the signed-in person, or stops. */
export class SetFollow extends Command.Service<SetFollow>()("kira/SetFollow", {
	args: { type: SubjectType, id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [FollowingOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ type, id, on }) =>
					UiRpc.wrap(client.FollowSet({ type, id, on })),
		),
	)
}

/** Turns a link between two records on or off. */
export class SetLink extends Command.Service<SetLink>()("kira/SetLink", {
	args: { link: NewLink, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	// both ends show it, and either may be a project
	invalidates: () => [TaskGet, ProjectGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ link, on }) =>
					UiRpc.wrap(
						keyed((key) => (on ? client.LinkSet({ link, key }) : client.Unlink({ link, key }))),
					),
		),
	)
}

export class CreateProject extends Command.Service<CreateProject>()("kira/CreateProject", {
	args: { project: NewProject },
	success: Project,
	error: Failure,
	invalidates: () => [Projects],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ project }) =>
					UiRpc.wrap(keyed((key) => client.ProjectCreate({ project, key }))),
		),
	)
}

export class EditProject extends Command.Service<EditProject>()("kira/EditProject", {
	args: { id: Id, field: ProjectField, was: Value, to: Value },
	success: Project,
	error: Failure,
	optimistic: ({ id, field, to }) => [
		Projects.patchAll((list) =>
			list.map((project) => (project.id === id ? { ...project, [field]: to } : project)),
		),
		ProjectGet.patch({ id }, (detail) => ({
			...detail,
			project: { ...detail.project, [field]: to },
		})),
	],
	invalidates: ({ id }) => [Projects, ProjectGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.ProjectEdit({ id, field, was, to, key }))),
		),
	)
}

export class CreateDoc extends Command.Service<CreateDoc>()("kira/CreateDoc", {
	args: { doc: NewDoc },
	success: Doc,
	error: Failure,
	invalidates: () => [Docs],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ doc }) =>
					UiRpc.wrap(keyed((key) => client.DocCreate({ doc, key }))),
		),
	)
}

/** Renames a doc, moves it, sets its project, or archives it. */
export class EditDoc extends Command.Service<EditDoc>()("kira/EditDoc", {
	args: { id: Id, field: DocField, was: Value, to: Value },
	success: Doc,
	error: Failure,
	invalidates: ({ id }) => [Docs, DocGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.DocEdit({ id, field, was, to, key }))),
		),
	)
}

/** Saves a doc's text whole, against the digest of the text the writer has. */
export class SaveDoc extends Command.Service<SaveDoc>()("kira/SaveDoc", {
	args: { id: Id, was: BodyDigest, text: Schema.String },
	success: Doc,
	error: Failure,
	invalidates: ({ id }) => [DocGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, text }) =>
					UiRpc.wrap(keyed((key) => client.DocSave({ id, was, text, key }))),
		),
	)
}

/** A doc as the board has it now, read past what the screen holds: to take someone else's text. */
export class ReadDoc extends Command.Service<ReadDoc>()("kira/ReadDoc", {
	args: { id: Id },
	success: Doc,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id }) =>
					UiRpc.wrap(Effect.map(client.DocGet({ id }), (got) => got.doc)),
		),
	)
}

/** The text of one kept version of a doc. */
export class ReadDocVersion extends Command.Service<ReadDocVersion>()("kira/ReadDocVersion", {
	args: { id: Id, digest: BodyDigest },
	success: Schema.String,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, digest }) =>
					UiRpc.wrap(Effect.map(client.DocVersionGet({ id, digest }), (got) => got.text)),
		),
	)
}

export class DisconnectAgent extends UiRpc.CommandService<DisconnectAgent>()(
	"kira/DisconnectAgent",
	{
		group: Api,
		client: KiraClient,
		tag: "AgentDisconnect",
		invalidates: () => [Agents],
	},
) {}

/** Invites an address: it may join within 7 days. */
export class InvitePerson extends UiRpc.CommandService<InvitePerson>()("kira/InvitePerson", {
	group: Api,
	client: KiraClient,
	tag: "PersonInvite",
	invalidates: () => [People],
}) {}

/** Takes an invitation back before its person signs in. */
export class WithdrawInvite extends UiRpc.CommandService<WithdrawInvite>()("kira/WithdrawInvite", {
	group: Api,
	client: KiraClient,
	tag: "PersonWithdraw",
	invalidates: () => [People],
}) {}

/** Removes a member: their agents disconnect, their tasks are unassigned, their projects left without a lead. */
export class RemovePerson extends Command.Service<RemovePerson>()("kira/RemovePerson", {
	args: { email: Schema.String },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [People, Agents, Tasks, TaskCounts, Projects, TaskGet, ProjectGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ email }) =>
					UiRpc.wrap(keyed((key) => client.PersonRemove({ email, key }))),
		),
	)
}

/** Changes one of a person's choices about their own agent: paused, may write, trusted. */
export class SetAgent extends UiRpc.CommandService<SetAgent>()("kira/SetAgent", {
	group: Api,
	client: KiraClient,
	tag: "AgentSet",
	invalidates: () => [Agents],
}) {}

export class EditCode extends Command.Service<EditCode>()("kira/EditCode", {
	args: { id: Id, field: CodeSessionField, was: Value, to: Value },
	success: CodeSession,
	error: Failure,
	optimistic: ({ id, field, to }) => [
		CodeSessions.patchAll((list) =>
			list.map((session) => (session.id === id ? { ...session, [field]: to } : session)),
		),
	],
	invalidates: ({ id }) => [CodeSessions, CodeGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.CodeEdit({ id, field, was, to, key }))),
		),
	)
}

/** What going back to just after one of a record's changes would set, field by field. */
export class GoBackPlanOf extends UiRpc.QueryService<GoBackPlanOf>()("kira/GoBackPlan", {
	group: Api,
	client: KiraClient,
	tag: "GoBackPlan",
	staleTime: "0 seconds",
}) {}

/** Sets a record back to how it was just after one of its changes: each field its own undoable change. */
export class GoBackTo extends Command.Service<GoBackTo>()("kira/GoBackTo", {
	args: { type: Schema.Literals(["task", "project"]), id: Id, seq: Schema.Int },
	success: Schema.Array(GoBackLine),
	error: Failure,
	invalidates: () => [Tasks, TaskCounts, Projects, TaskGet, ProjectGet, GoBackPlanOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ type, id, seq }) =>
					UiRpc.wrap(keyed((key) => client.GoBack({ type, id, seq, key }))),
		),
	)
}

export class UndoChange extends Command.Service<UndoChange>()("kira/UndoChange", {
	args: { seq: Schema.Int },
	success: Schema.Struct({ type: Schema.String, record: Schema.String }),
	error: Failure,
	invalidates: () => [
		Tasks,
		TaskCounts,
		Projects,
		TaskGet,
		ProjectGet,
		CodeSessions,
		CodeGet,
		SessionsOf,
		SessionChangesOf,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ seq }) =>
					UiRpc.wrap(keyed((key) => client.Undo({ seq, key }))),
		),
	)
}

/** Agents' sessions: what each connected agent changed in one day. */
export class SessionsOf extends UiRpc.QueryService<SessionsOf>()("kira/Sessions", {
	group: Api,
	client: KiraClient,
	tag: "Sessions",
	staleTime: "10 seconds",
}) {}

/** Marks a session looked at, or not: it shows as reviewed until its agent changes something more. */
export class ReviewSession extends UiRpc.CommandService<ReviewSession>()("kira/ReviewSession", {
	group: Api,
	client: KiraClient,
	tag: "SessionReview",
	invalidates: () => [SessionsOf],
}) {}

/** What one agent's session changed, in order, each line with the task or project it is on. */
export class SessionChangesOf extends UiRpc.QueryService<SessionChangesOf>()(
	"kira/SessionChanges",
	{
		group: Api,
		client: KiraClient,
		tag: "SessionChanges",
		staleTime: "10 seconds",
	},
) {}

/** Puts back everything one agent's session changed that still stands. */
/** What Undo all would do to a session, line by line, without doing it. */
export class PlanSessionUndo extends Command.Service<PlanSessionUndo>()("kira/PlanSessionUndo", {
	args: { agent: AgentId, day: Schema.String },
	success: UndoRun,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ agent, day }) =>
					UiRpc.wrap(client.SessionUndoPlan({ agent, day })),
		),
	)
}

export class UndoSession extends Command.Service<UndoSession>()("kira/UndoSession", {
	args: { agent: AgentId, day: Schema.String },
	success: UndoRun,
	error: Failure,
	invalidates: () => [
		SessionsOf,
		SessionChangesOf,
		Tasks,
		TaskCounts,
		Projects,
		TaskGet,
		ProjectGet,
		CodeSessions,
		CodeGet,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ agent, day }) =>
					UiRpc.wrap(keyed((key) => client.SessionUndo({ agent, day, key }))),
		),
	)
}

/** The lines a group undo would take, oldest first: one person's or agent's changes in a window. */
export class GroupChangesOf extends UiRpc.QueryService<GroupChangesOf>()("kira/GroupChanges", {
	group: Api,
	client: KiraClient,
	tag: "GroupChanges",
	staleTime: "0 seconds",
}) {}

/** What undoing a group would do, line by line, without doing it. */
export class PlanGroupUndo extends Command.Service<PlanGroupUndo>()("kira/PlanGroupUndo", {
	args: { group: UndoGroup },
	success: UndoRun,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ group }) =>
					UiRpc.wrap(client.GroupUndoPlan({ group })),
		),
	)
}

/**
 * Puts back what a group changed that still stands. Answers with the undo's
 * key too: undoing `{undo: key}` puts back what this undo did.
 */
export class UndoGroupRun extends Command.Service<UndoGroupRun>()("kira/UndoGroupRun", {
	args: { group: UndoGroup },
	success: Schema.Struct({ run: UndoRun, key: Schema.String }),
	error: Failure,
	invalidates: () => [
		GroupChangesOf,
		SessionsOf,
		Tasks,
		TaskCounts,
		Projects,
		TaskGet,
		ProjectGet,
		ImportsOf,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ group }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.GroupUndo({ group, key }).pipe(Effect.map((run) => ({ run, key }))),
						),
					),
		),
	)
}

/** Every import, newest first. People only. */
export class ImportsOf extends UiRpc.QueryService<ImportsOf>()("kira/Imports", {
	group: Api,
	client: KiraClient,
	tag: "ImportList",
	staleTime: "0 seconds",
}) {}

/** Reads the imports again: a running import's progress moves no pulse. */
export class RefreshImports extends Command.Service<RefreshImports>()("kira/RefreshImports", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(Effect.succeed(() => ImportsOf.invalidate()))
}

/**
 * Starts an import from the tracker with the person's key. The key goes in
 * its own request, never in an RPC, and the board keeps it only while the
 * import runs. Answers with the board's words when it refuses.
 */
export class StartImport extends Command.Service<StartImport>()("kira/StartImport", {
	args: { key: Schema.String },
	success: Settled,
	invalidates: () => [ImportsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const random = yield* SecureRandom.SecureRandom
			const http = yield* HttpClient.HttpClient
			return ({ key }) =>
				Effect.gen(function* () {
					const id = (yield* random.uuidV4()).replaceAll("-", "")
					const answer = yield* http.execute(
						HttpClientRequest.post("/api/imports/start").pipe(
							HttpClientRequest.bodyJsonUnsafe({ id, source: "tracker", key: key.trim() }),
						),
					)
					if (answer.status < 300) {
						return { error: null }
					}
					const words = yield* Effect.orElseSucceed(answer.text, () => "")
					return {
						error: words.length > 0 && words.length < 200 ? words : "That import couldn't start.",
					}
				}).pipe(Effect.orElseSucceed(() => ({ error: "Couldn't reach the workspace. Try again." })))
		}),
	)
}

/** Says who is who and which private parts come too: then the import runs. */
export class ConfirmImport extends Command.Service<ConfirmImport>()("kira/ConfirmImport", {
	args: { id: Id, people: PeopleMatches, ticked: Schema.Array(Schema.String) },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ImportsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, people, ticked }) =>
					UiRpc.wrap(Effect.asVoid(client.ImportConfirm({ id, people, ticked }))),
		),
	)
}

/** Stops an import at its next step; what it brought in stays. */
export class StopImport extends Command.Service<StopImport>()("kira/StopImport", {
	args: { id: Id },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ImportsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id }) =>
					UiRpc.wrap(Effect.asVoid(client.ImportStop({ id }))),
		),
	)
}

/** When this page opened: Ctrl+Z reaches back no further than that. */
const PAGE_OPENED = Date.now()

export class UndoLastChange extends Command.Service<UndoLastChange>()("kira/UndoLastChange", {
	args: {},
	success: Schema.Struct({ type: Schema.String, record: Schema.String }),
	error: Failure,
	invalidates: () => [Tasks, TaskCounts, Projects, TaskGet, ProjectGet, CodeSessions, CodeGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) => () =>
				UiRpc.wrap(keyed((key) => client.UndoLast({ since: PAGE_OPENED, key }))),
		),
	)
}

/**
 * Reads everything again: the pages a screen holds, the counts, the projects,
 * the open records, threads, updates and stars. Run when the pulse says
 * someone changed something, and on Try again after a read failed.
 */
export class RefreshAll extends Command.Service<RefreshAll>()("kira/RefreshAll", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.all(
				[
					Tasks.invalidate(),
					TaskCounts.invalidate(),
					Projects.invalidate(),
					TaskGet.invalidate(),
					ProjectGet.invalidate(),
					Docs.invalidate(),
					DocGet.invalidate(),
					CodeSessions.invalidate(),
					TeamCodeSessions.invalidate(),
					Machines.invalidate(),
					Channels.invalidate(),
					People.invalidate(),
					Agents.invalidate(),
					Thread.invalidate(),
					UpdatesOf.invalidate(),
					StarsOf.invalidate(),
					InboxOf.invalidate(),
					ApprovalsOf.invalidate(),
					ImportsOf.invalidate(),
					FollowingOf.invalidate(),
					RefusalsOf.invalidate(),
					SessionsOf.invalidate(),
					Everything.invalidate(),
					CodeGet.invalidate(),
				],
				{ discard: true },
			),
		),
	)
}

/** Everything the screens' data needs, given an HTTP client. */
export const KiraLayer = Layer.mergeAll(
	GetMe.layer,
	Whoami.layer,
	Thread.layer,
	UpdatesOf.layer,
	Everything.layer,
	StarsOf.layer,
	InboxOf.layer,
	MarkNotice.layer,
	ApprovalsOf.layer,
	FilesOf.layer,
	AttachFiles.layer,
	ArchiveFile.layer,
	AttachmentsOf.layer,
	AttachLink.layer,
	DetachLink.layer,
	AnswerApproval.layer,
	NotifySettingsOf.layer,
	SetNotifySettings.layer,
	AskNotifyPermission.layer,
	ShowBrowserNotice.layer,
	RefreshInbox.layer,
	FollowingOf.layer,
	SetFollow.layer,
	PostMessage.layer,
	PostUpdate.layer,
	ArchiveUpdate.layer,
	EditMessage.layer,
	JoinWorkspace.layer,
	RestoreBackup.layer,
	DownloadBackup.layer,
	People.layer,
	Agents.layer,
	RefusalsOf.layer,
	SetAgent.layer,
	InvitePerson.layer,
	WithdrawInvite.layer,
	RemovePerson.layer,
	SessionsOf.layer,
	SessionChangesOf.layer,
	GroupChangesOf.layer,
	ReviewSession.layer,
	UndoSession.layer,
	GoBackPlanOf.layer,
	GoBackTo.layer,
	PlanSessionUndo.layer,
	PlanGroupUndo.layer,
	SetEmoji.layer,
	UndoGroupRun.layer,
	ImportsOf.layer,
	RefreshImports.layer,
	StartImport.layer,
	ConfirmImport.layer,
	StopImport.layer,
	TaskCounts.layer,
	TaskGet.layer,
	ProjectGet.layer,
	CodeGet.layer,
	Machines.layer,
	Channels.layer,
	Tasks.layer,
	Projects.layer,
	CodeSessions.layer,
	TeamCodeSessions.layer,
	FileTask.layer,
	EditTask.layer,
	PurgeTask.layer,
	SetLink.layer,
	SetStar.layer,
	CreateProject.layer,
	EditProject.layer,
	Docs.layer,
	DocGet.layer,
	CreateDoc.layer,
	EditDoc.layer,
	SaveDoc.layer,
	ReadDoc.layer,
	ReadDocVersion.layer,
	DisconnectAgent.layer,
	EditCode.layer,
	UndoChange.layer,
	UndoLastChange.layer,
	RefreshAll.layer,
).pipe(Layer.provideMerge(KiraClient.layer), Layer.provide(SecureRandom.layerWebCrypto))

/* What the screens read off their queries. */

type Loaded<A> = AsyncResult.AsyncResult<A, unknown>

const valueOr = <A, B>(result: Loaded<A>, none: B, some: (value: A) => B): B =>
	Option.match(AsyncResult.value(result), { onNone: () => none, onSome: some })

type TaskPages = Loaded<{
	readonly items: ReadonlyArray<TaskListed>
	readonly more: { readonly _tag: string }
}>

/** The tasks a list has loaded so far, in the order the list asked for. */
export const loadedTasks = (pages: TaskPages): ReadonlyArray<TaskListed> =>
	valueOr(pages, [], ({ items }) => items)

/** Whether a list has more pages to ask for, and isn't asking already. */
export const hasMoreTasks = (pages: TaskPages): boolean =>
	valueOr(pages, false, ({ more }) => more._tag === "Available")

type Counts = Loaded<Readonly<Record<string, number>>>

/** How many tasks a list has in all, by status; undefined until the counts arrive. */
export const countsOf = (counts: Counts): Readonly<Record<string, number>> | undefined =>
	valueOr<Readonly<Record<string, number>>, Readonly<Record<string, number>> | undefined>(
		counts,
		undefined,
		(byStatus) => byStatus,
	)

/** Every task a filter finds, from its counts. */
export const totalOf = (counts: Counts): number | undefined => {
	const byStatus = countsOf(counts)
	return byStatus === undefined
		? undefined
		: Object.values(byStatus).reduce((sum, count) => sum + count, 0)
}

type ProjectsResult = Loaded<ReadonlyArray<ProjectListed>>

/** Every project, archived ones too. */
export const projectsOf = (projects: ProjectsResult): ReadonlyArray<ShownProject> =>
	valueOr(projects, [], (all) => all)

/** The projects a task can join: the ones that aren't archived. */
export const liveProjectsOf = (projects: ProjectsResult): ReadonlyArray<ShownProject> =>
	projectsOf(projects).filter((project) => !project.archived)

/** Each project's progress, by its id: done tasks out of its live ones. */
export const progressByProject = (projects: ProjectsResult) =>
	new Map(
		projectsOf(projects).map(
			(project) => [project.id, { done: project.done, total: project.tasks }] as const,
		),
	)

type MeResult = Loaded<{ readonly email: string; readonly name: string; readonly prefix: string }>

/** The prefix before every task's number: KIR until the workspace has answered. */
export const prefixShown = (me: MeResult): string => valueOr(me, "KIR", ({ prefix }) => prefix)

/** The person signed in, once they have joined. */
export const meOf = (me: MeResult): Person | undefined =>
	valueOr<{ readonly email: string; readonly name: string }, Person | undefined>(
		me,
		undefined,
		({ email, name }) => ({ email, name }),
	)

type PeopleResult = Loaded<ReadonlyArray<Person>>

export const peopleOf = (people: PeopleResult): ReadonlyArray<Person> =>
	valueOr(people, [], (all) => all.toSorted((a, b) => a.name.localeCompare(b.name)))

/** An agent as screens offer it: its app's name, and whether it can still be given work. */
export interface AgentChoice {
	readonly id: string
	readonly client: string
	readonly owner: string
	readonly connected: boolean
}

type AgentsResult = Loaded<ReadonlyArray<AgentChoice>>

/** The signed-in person's agents, connected ones first. */
export const agentsOf = (agents: AgentsResult): ReadonlyArray<AgentChoice> =>
	valueOr(agents, [], (all) => all.toSorted((a, b) => Number(b.connected) - Number(a.connected)))

/**
 * Everyone who can appear in a record's history: people, and the agents
 * connected by the person signed in, as that person via the agent. Someone
 * else's agent shows as the person it acted for.
 */
export const actorsOf = (people: PeopleResult, agents: AgentsResult): ReadonlyArray<Actor> => {
	const everyone = peopleOf(people)
	const nameOf = (email: string) => everyone.find((p) => p.email === email)?.name ?? email
	return [
		...everyone,
		...valueOr(agents, [], (all) =>
			all.map((agent) => ({ email: agent.id, name: nameOf(agent.owner), via: agent.client })),
		),
	]
}

/** Who made a change, as history says it: "Ada", or "Ada via Claude". */
export const actorName = (actors: ReadonlyArray<Actor>, line: Change): string => {
	const known = actors.find((actor) => actor.email === line.by)
	if (known !== undefined) {
		return known.via === undefined ? known.name : `${known.name} via ${known.via}`
	}
	const person = actors.find((actor) => actor.email === line.for)?.name ?? line.for ?? line.by
	return line.kind === "agent" ? `${person} via an agent` : person
}

/** What a screen says in place of what it could not read. */
export const NOT_LOADED = "Try again in a moment. The rest of the page still works."

/**
 * Whether a read failed. A screen asks before it says "nothing here" or
 * "loading": a read that failed is neither, and saying either leaves a
 * person waiting for, or believing in, something that is not so.
 */
export const readFailed = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
	AsyncResult.isFailure(result)

/** Whether a read failed because the board refused it with this tag: NotFound, NotYours. */
export const refusedAs = (result: AsyncResult.AsyncResult<unknown, unknown>, tag: string) =>
	AsyncResult.isFailure(result) &&
	Option.match(Cause.findErrorOption(result.cause), {
		onNone: () => false,
		onSome: (error) => Schema.is(Refused)(error) && error.tag === tag,
	})

/** Why a change failed, in the same words the door gives an agent for the same refusal. */
export const failureText = (failure: typeof Failure.Type) =>
	failure._tag === "Refused"
		? failure.message
		: "This change couldn't be saved. Check your connection and try again."

export const EditSettled = Schema.TaggedStruct("EditSettled", {
	request: Schema.String,
	reason: Schema.NullOr(Schema.String),
})

const settled = (request: string) =>
	Command.match({
		onSuccess: () => EditSettled.make({ request, reason: null }),
		onFailure: (failure: typeof Failure.Type) =>
			EditSettled.make({ request, reason: failureText(failure) }),
	})

export const UndoSettled = Schema.TaggedStruct("UndoSettled", {
	reason: Schema.NullOr(Schema.String),
})

/** Puts back one change from a record's activity; the page says how it went in a toast. */
export const undoChange = (seq: number) =>
	UndoChange.make({ seq }).pipe(
		Command.match({
			onSuccess: () => UndoSettled.make({ reason: null }),
			onFailure: (failure: typeof Failure.Type) =>
				UndoSettled.make({ reason: failureText(failure) }),
		}),
	)

/** Ctrl+Z: puts back your own latest change; the page says how it went in a toast. */
export const undoLast = () =>
	UndoLastChange.make({}).pipe(
		Command.match({
			onSuccess: () => UndoSettled.make({ reason: null }),
			onFailure: (failure: typeof Failure.Type) =>
				UndoSettled.make({ reason: failureText(failure) }),
		}),
	)

/** The toast after an undo: done, or the board's reason it couldn't be. */
export const undoToast = (reason: string | null) => ({
	id: "undo",
	title: reason === null ? "Undone" : "Couldn't undo",
	...(reason === null ? {} : { description: reason }),
	variant: reason === null ? ("success" as const) : ("danger" as const),
})

export const describeTask = (request: string, shown: DetailedTask, description: string) =>
	EditTask.make({
		id: shown.id,
		number: shown.number,
		field: "description",
		was: shown.description,
		to: description,
	}).pipe(settled(request))

export const archiveTask = (
	request: string,
	shown: { readonly id: string; readonly number: number },
) =>
	EditTask.make({
		id: shown.id,
		number: shown.number,
		field: "archived",
		was: false,
		to: true,
	}).pipe(settled(request))

export const restoreTask = (
	request: string,
	shown: { readonly id: string; readonly number: number },
) =>
	EditTask.make({
		id: shown.id,
		number: shown.number,
		field: "archived",
		was: true,
		to: false,
	}).pipe(settled(request))

const TASK_FIELDS = [
	"title",
	"status",
	"priority",
	"project",
	"original",
	"parent",
	"assignee",
	"delegate",
] as const
const PROJECT_FIELDS = ["title", "status", "priority", "start", "target", "lead"] as const

/** One field of a task, from what the screen showed to what the person chose. */
export const editTask = (
	request: string,
	shown: Omit<TaskListed, "projectTitle" | "subtasks" | "subtasksDone">,
	change: Omit<TaskChange, "description">,
) => {
	// One field at a time: the first the change names. Clearing the assignee names none.
	const field = TASK_FIELDS.find((name) => change[name] !== undefined) ?? "assignee"
	const to = change[field] ?? null
	return EditTask.make({ id: shown.id, number: shown.number, field, was: shown[field], to }).pipe(
		settled(request),
	)
}

export const describeProject = (request: string, shown: DetailedProject, description: string) =>
	EditProject.make({
		id: shown.id,
		field: "description",
		was: shown.description,
		to: description,
	}).pipe(settled(request))

export const archiveProject = (request: string, id: string) =>
	EditProject.make({ id, field: "archived", was: false, to: true }).pipe(settled(request))

export const restoreProject = (request: string, id: string) =>
	EditProject.make({ id, field: "archived", was: true, to: false }).pipe(settled(request))

/** One field of a project, from what the screen showed to what the person chose. */
export const editProject = (
	request: string,
	shown: Omit<ShownProject, "tasks" | "done" | "health">,
	change: Omit<ProjectChange, "description">,
) => {
	const field = PROJECT_FIELDS.find((name) => change[name] !== undefined) ?? "lead"
	const to = change[field] ?? null
	return EditProject.make({ id: shown.id, field, was: shown[field], to }).pipe(settled(request))
}

export { AgentId }
