import { Api, ChannelPage, ThreadPage } from "@kira/board/Api"
import { Refused } from "@kira/board/Refused"
import { AttachmentHome, NewAttachment } from "@kira/board/Attachments"
import { FileHome } from "@kira/board/Files"
import {
	Edge,
	HomeType,
	Message,
	MessageField,
	NewMessage,
	PageFrom,
	PageWay,
} from "@kira/board/Messages"
import { Value } from "@kira/board/Sql"
import { Id } from "@kira/board/Values"
import { Context, Effect, Layer, Option, Queue, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { HtmlFiles } from "effect/ui/html"
import { Query, UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { sendBytes } from "./SendBytes.ts"
import type { Sent } from "./SendBytes.ts"
import { KiraClient, withClient, Failure, together, held, problemOf, refreshed } from "./Client.ts"

/** The channels, by name, each with how much is new to the reader. */
export class Channels extends UiRpc.QueryService<Channels>()("kira/Channels", {
	group: Api,
	client: KiraClient,
	tag: "Channels",
	staleTime: "1 minute",
}) {}

/** The live channels that name a project, for its page. */
export class ProjectChannels extends UiRpc.QueryService<ProjectChannels>()("kira/ProjectChannels", {
	group: Api,
	client: KiraClient,
	tag: "ProjectChannels",
	staleTime: "1 minute",
}) {}

/** The channel threads the reader follows, latest talk first, with what is new to them. */
export class ThreadsMine extends UiRpc.QueryService<ThreadsMine>()("kira/ThreadsMine", {
	group: Api,
	client: KiraClient,
	tag: "ThreadsMine",
	staleTime: "1 minute",
}) {}

/** The projects whose thread holds a message, latest talk first. */
export class ProjectThreads extends UiRpc.QueryService<ProjectThreads>()("kira/ProjectThreads", {
	group: Api,
	client: KiraClient,
	tag: "ProjectThreads",
	staleTime: "1 minute",
}) {}

/** One standing message, with who wrote it and where: what a session started from it shows. */
export class GetMessage extends UiRpc.QueryService<GetMessage>()("kira/GetMessage", {
	group: Api,
	client: KiraClient,
	tag: "MessageGet",
	staleTime: "30 seconds",
}) {}

/**
 * The thread of anything but a channel, a page of conversations at a time from the one spoken in
 * last (`threadOf` puts them in order). `named` is a message its address opens at: the first page
 * has its conversation, however old.
 */
export class Thread extends Query.InfiniteService<Thread>()("kira/Thread", {
	args: { homeType: HomeType, home: Id, named: Schema.optional(Id) },
	page: ThreadPage.successSchema,
	items: (page) => page.messages,
	key: (message) => message.id,
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	cursor: Edge,
	next: (page) => Option.fromNullishOr(page.next),
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => (args, cursor) =>
				UiRpc.wrap(
					client.ThreadPage({
						...args,
						...Option.match(cursor, { onNone: () => ({}), onSome: (before) => ({ before }) }),
					}),
				),
		),
	)
}

/**
 * A channel's own messages, a page at a time, going out one way from where reading starts: older
 * ones newest first, newer ones oldest first. Replies are left out, each message saying what its
 * thread holds.
 */
export class ChannelPages extends Query.InfiniteService<ChannelPages>()("kira/ChannelPages", {
	args: { id: Id, from: PageFrom, way: PageWay },
	page: ChannelPage.successSchema,
	items: (page) => page.messages,
	key: (message) => message.id,
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	cursor: Edge,
	next: (page) => Option.fromNullishOr(page.next),
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => (args, cursor) =>
				UiRpc.wrap(
					client.ChannelPage({
						...args,
						...Option.match(cursor, { onNone: () => ({}), onSome: (after) => ({ after }) }),
					}),
				),
		),
	)
}

/** The thread one message of a channel is in: its first message, then every reply, oldest first. */
export class ChannelThreadOf extends UiRpc.QueryService<ChannelThreadOf>()("kira/ChannelThread", {
	group: Api,
	client: KiraClient,
	tag: "ChannelThread",
	staleTime: "30 seconds",
}) {}

/** Every read that shows what is said in a home: what a change to a message there makes stale. */
const saidIn = (homeType: HomeType) =>
	homeType === "channel" ? [ChannelPages, ChannelThreadOf] : [Thread]

const rereadChannel = Effect.all([ChannelPages.invalidate(), ChannelThreadOf.invalidate()], {
	discard: true,
})

/** A pulse during a page load joins the thread's queued reread. Idle and cached channels invalidate normally. */
export class ReadingChannels extends Context.Service<ReadingChannels, Set<() => void>>()(
	"kira/ReadingChannels",
) {
	static readonly layer = Layer.sync(ReadingChannels, () => new Set<() => void>())
	static readonly refresh = Effect.map(ReadingChannels, (readers) =>
		Effect.suspend(() => {
			if (readers.size === 0) {
				return rereadChannel
			}
			for (const notify of readers) {
				notify()
			}
			return Effect.void
		}),
	)
}

/**
 * Reads one home's thread again now: what the workspace's nudge asks of the pages on that home,
 * so a message someone else saved shows without waiting for the pulse's paced reading of all.
 */
export class RereadThread extends AppCommand.Service<RereadThread>()("kira/RereadThread", {
	args: { homeType: HomeType, home: Id },
}) {
	static readonly layer = this.toLayer(
		Effect.succeed((args) => (args.homeType === "channel" ? rereadChannel : Thread.invalidate())),
	)
}

/**
 * Posts a message with the files picked for it: each goes up first, then
 * one post names them all, so the message and its files arrive together.
 */
export class PostMessage extends AppCommand.Service<PostMessage>()("kira/PostMessage", {
	args: {
		message: NewMessage.mapFields(({ id: _, ...fields }) => fields),
		uploads: Schema.optional(Schema.Array(Schema.instanceOf(globalThis.File))),
		/**
		 * The message's own name, made once when its words are first sent and kept through every send of
		 * them after an answer that did not come: the board takes a message of one name once.
		 */
		once: Schema.optional(Schema.String),
	},
	success: Message,
	error: Failure,
	invalidates: ({ message }) => [
		...saidIn(message.homeType),
		// a project's first message puts it in Chat's list, and any moves it up
		...(message.homeType === "project" ? [ProjectThreads] : []),
	],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const upload = yield* makeUpload
			const random = yield* SecureRandom.SecureRandom
			const client = yield* KiraClient
			return ({ message, uploads = [], once }) =>
				Effect.gen(function* () {
					const files = yield* Effect.forEach(uploads, (file) =>
						Effect.flatMap(bytesOf(file), (bytes) => upload(file.name, file.type, bytes)),
					)
					const key = once === undefined ? yield* random.uuidV4() : `post:${once}`
					const id =
						once === undefined
							? `message_${(yield* random.uuidV4()).replaceAll("-", "")}`
							: `message_${once.replaceAll(/[^A-Za-z0-9]/gu, "")}`
					return yield* UiRpc.wrap(
						client.MessagePost({
							message: files.length === 0 ? { ...message, id } : { ...message, id, files },
							key,
						}),
					)
				})
		}),
	)
}

/** Puts the caller's emoji on a message, or takes it off. Not a change in history: the thread is read again. */
export class SetEmoji extends UiRpc.CommandService<SetEmoji>()("kira/SetEmoji", {
	group: Api,
	client: KiraClient,
	tag: "EmojiSet",
	args: { message: Id, homeType: HomeType, home: Id, emoji: Schema.String, on: Schema.Boolean },
	request: ({ message, emoji, on }) => ({ payload: { message, emoji, on } }),
	invalidates: ({ homeType }) => saidIn(homeType),
}) {}

/** The messages pinned in a channel, the newest pin first. */
export class ChannelPinsOf extends UiRpc.QueryService<ChannelPinsOf>()("kira/ChannelPins", {
	group: Api,
	client: KiraClient,
	tag: "ChannelPins",
	staleTime: "10 seconds",
}) {}

/** Pins a message to its channel, or takes its pin off. */
export class SetPin extends AppCommand.Service<SetPin>()("kira/SetPin", {
	args: { message: Id, channel: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ channel }) => [...saidIn("channel"), ChannelPinsOf.entry({ id: channel })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ message, on }) =>
					Effect.asVoid(UiRpc.wrap(keyed((key) => client.PinSet({ message, on, key })))),
		),
	)
}

export class EditMessage extends AppCommand.Service<EditMessage>()("kira/EditMessage", {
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
	invalidates: ({ homeType }) => saidIn(homeType),
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.MessageEdit({ id, field, was, to, key }))),
		),
	)
}

/** The files on an issue, a project or a message, oldest first. */
export class FilesOf extends UiRpc.QueryService<FilesOf>()("kira/Files", {
	group: Api,
	client: KiraClient,
	tag: "Files",
	staleTime: "1 minute",
}) {}

/** The files on the messages of a channel or direct conversation, newest first. */
export class ChannelFilesOf extends UiRpc.QueryService<ChannelFilesOf>()("kira/ChannelFiles", {
	group: Api,
	client: KiraClient,
	tag: "ChannelFiles",
	staleTime: "10 seconds",
}) {}

/** SHA-256 of some bytes, in hex: what the board checks an upload against. */
export const digestOf = (bytes: ArrayBuffer) =>
	Effect.tryPromise({
		try: () => crypto.subtle.digest("SHA-256", bytes),
		// only a page not served securely has no digest to offer
		catch: () => uploadRefused("This browser can't check a file here, so it wasn't sent."),
	}).pipe(
		Effect.map((hash) =>
			[...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
		),
	)

/** Says what an upload the server turned away was refused for, as the board would. */
export const uploadRefused = (message: string) => new Refused({ tag: "BadInput", message })

/**
 * Sends bytes up under a new id and answers the id: they wait an hour for
 * whoever sent them to attach them, or to post a message naming them. `sent`
 * hears how far they have got, where the browser can say.
 */
export const makeUpload = Effect.gen(function* () {
	const random = yield* SecureRandom.SecureRandom
	const http = yield* HttpClient.HttpClient
	return (name: string, type: string, bytes: ArrayBuffer, sent?: Sent) =>
		Effect.gen(function* () {
			const id = `file_${(yield* random.uuidV4()).replaceAll("-", "")}`
			const path = `/api/files/${id}`
			const said = {
				name,
				kind: type === "" ? "application/octet-stream" : type,
				digest: yield* digestOf(bytes),
			}
			const lost = () =>
				uploadRefused(`${name} couldn't be sent. Check your connection and try again.`)
			const answer = yield* sent === undefined || typeof XMLHttpRequest === "undefined"
				? http
						.execute(
							HttpClientRequest.put(path).pipe(
								HttpClientRequest.setUrlParams(said),
								HttpClientRequest.bodyUint8Array(new Uint8Array(bytes)),
							),
						)
						.pipe(Effect.mapError(lost))
				: sendBytes(`${path}?${new URLSearchParams(said).toString()}`, bytes, sent).pipe(
						Effect.mapError(lost),
					)
			if (answer.status >= 400) {
				const refused = yield* problemOf(answer)
				return yield* uploadRefused(`${name}: ${refused ?? "it couldn't be uploaded."}`)
			}
			return id
		})
})

/** A file's bytes, to send up: read from the browser, which may no longer have them. */
export const bytesOf = (file: globalThis.File) =>
	HtmlFiles.readAsBytes(file).pipe(
		Effect.mapBoth({
			onSuccess: (bytes) => new Uint8Array(bytes).buffer,
			onFailure: () => uploadRefused(`${file.name} couldn't be read. Pick it again.`),
		}),
	)

/**
 * Sends a picture up under no record, for a text not filed yet: the board attaches it to the issue
 * whose description names it, as that is filed. Answers the id the text names it by.
 */
export class UploadPasted extends AppCommand.Service<UploadPasted>()("kira/UploadPasted", {
	args: { file: Schema.instanceOf(globalThis.File) },
	success: Schema.String,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			makeUpload,
			(upload) =>
				({ file }) =>
					Effect.flatMap(bytesOf(file), (bytes) => upload(file.name, file.type, bytes)),
		),
	)
}

/**
 * A file its person picked, as the browser holds it until it goes up: its name, its kind, and the
 * browser's own address for its bytes.
 */
export const HeldFile = Schema.Struct({
	name: Schema.String,
	type: Schema.String,
	uri: Schema.String,
})
export type HeldFile = typeof HeldFile.Type

/** A file to send up: the browser's own, as picked, pasted or dropped, or one held at an address. */
export const GivenFile = Schema.Union([Schema.instanceOf(globalThis.File), HeldFile])
export type GivenFile = typeof GivenFile.Type

/**
 * Uploads files and attaches each to an issue or a project: the bytes go up
 * first, under a new id, then the board attaches them.
 */
export class AttachFiles extends AppCommand.Service<AttachFiles>()("kira/AttachFiles", {
	args: {
		homeType: FileHome,
		home: Schema.String,
		files: Schema.Array(GivenFile),
	},
	/** what was stored, in the order given: a picture's id is what a description names it by */
	success: Schema.Array(
		Schema.Struct({ id: Schema.String, name: Schema.String, type: Schema.String }),
	),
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
				Effect.forEach(files, (file) =>
					Effect.gen(function* () {
						const bytes = yield* "uri" in file
							? http.get(file.uri).pipe(
									Effect.flatMap((answer) => answer.arrayBuffer),
									Effect.mapError(() => uploadRefused(`${file.name} couldn't be read.`)),
								)
							: bytesOf(file)
						const id = yield* upload(file.name, file.type, bytes)
						const key = yield* random.uuidV4()
						yield* UiRpc.wrap(client.FileAttach({ id, homeType, home, key }))
						return { id, name: file.name, type: file.type }
					}),
				)
		}),
	)
}

/** A file on its way to a record: how much of it has gone up, then the id it is stored under. */
export const Storing = Schema.Union([
	Schema.TaggedStruct("Sending", { loaded: Schema.Finite }),
	Schema.TaggedStruct("Stored", { id: Schema.String }),
])

/**
 * Uploads one file and attaches it, saying how far it has got. `block` is whose it is on the page:
 * `Command.interrupt` with it stops that file and no other.
 */
export class StoreFile extends AppCommand.Service<StoreFile>()("kira/StoreFile", {
	args: { block: Schema.String, homeType: FileHome, home: Schema.String, file: HeldFile },
	stream: true,
	group: ["block"],
	success: Storing,
	error: Failure,
	invalidates: ({ homeType, home }) => [FilesOf.entry({ homeType, home })],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const random = yield* SecureRandom.SecureRandom
			const client = yield* KiraClient
			const http = yield* HttpClient.HttpClient
			const upload = yield* makeUpload
			return ({ homeType, home, file }) =>
				Stream.callback<typeof Storing.Type, typeof Failure.Type>((queue) =>
					Effect.gen(function* () {
						// the browser holds the file at its uri until it goes up
						const bytes = yield* http.get(file.uri).pipe(
							Effect.flatMap((answer) => answer.arrayBuffer),
							Effect.mapError(() => uploadRefused(`${file.name} couldn't be read.`)),
						)
						const id = yield* upload(file.name, file.type, bytes, (loaded) => {
							Queue.offerUnsafe(queue, { _tag: "Sending", loaded })
						})
						const key = yield* random.uuidV4()
						yield* UiRpc.wrap(client.FileAttach({ id, homeType, home, key }))
						yield* Queue.offer(queue, { _tag: "Stored", id })
						yield* Queue.end(queue)
					}),
				)
		}),
	)
}

/** Takes a file off what it is on, or puts it back: it stays in history either way. */
export class ArchiveFile extends AppCommand.Service<ArchiveFile>()("kira/ArchiveFile", {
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

/** The addresses attached to an issue or a project: another app's thing, shown here. */
export class AttachmentsOf extends UiRpc.QueryService<AttachmentsOf>()("kira/Attachments", {
	group: Api,
	client: KiraClient,
	tag: "Attachments",
	staleTime: "1 minute",
}) {}

/** Attaches a web address to an issue or a project. */
export class AttachLink extends AppCommand.Service<AttachLink>()("kira/AttachLink", {
	args: { attachment: NewAttachment.mapFields(({ id: _, ...fields }) => fields) },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ attachment }) => [
		AttachmentsOf.entry({ homeType: attachment.homeType, home: attachment.home }),
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ attachment }) =>
					Effect.flatMap(newId("attachment"), (id) =>
						UiRpc.wrap(
							keyed((key) => client.AttachmentAttach({ attachment: { ...attachment, id }, key })),
						),
					).pipe(Effect.asVoid),
		),
	)
}

/** Detaches an address, or puts it back. */
export class DetachLink extends AppCommand.Service<DetachLink>()("kira/DetachLink", {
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

/** This file's services, threads, channels, files and attachments. */
export const MessagesData = together(
	// read again by a refresh
	refreshed(Channels, "Channels"),
	refreshed(ProjectChannels, "ProjectChannels"),
	refreshed(ThreadsMine, "ThreadsMine"),
	refreshed(ProjectThreads, "ProjectThreads"),
	refreshed(Thread, "ThreadPage"),
	// ReadingChannels handles these together.
	held(ChannelPages),
	held(ChannelThreadOf),
	refreshed(GetMessage, "MessageGet"),
	refreshed(FilesOf, "Files"),
	refreshed(ChannelFilesOf, "ChannelFiles"),
	refreshed(ChannelPinsOf, "ChannelPins"),
	held(SetPin),
	refreshed(AttachmentsOf, "Attachments"),
	held(RereadThread),
	// the rest: commands
	held(PostMessage),
	held(UploadPasted),
	held(SetEmoji),
	held(EditMessage),
	held(AttachFiles),
	held(StoreFile),
	held(ArchiveFile),
	held(AttachLink),
	held(DetachLink),
)
