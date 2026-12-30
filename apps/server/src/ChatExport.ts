import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type { LeftBehind } from "@kira/board/Imports"
import { FILES_A_HOME } from "@kira/board/Files"
import type { Paged, TrackerChannel } from "@kira/board/TrackerImport"
import * as Effect from "effect/Effect"
import { SourceError } from "./ImportJob.ts"
import type { SourcePage, TrackerSource } from "./ImportJob.ts"
import { unfit } from "./CarriedFiles.ts"
import type { CarriedFile } from "./CarriedFiles.ts"
import { hashOf, MOST_STEP, uploadedFiles, uploadError } from "./WorkspaceExport.ts"
import type { CarryingUpload, UploadUnread } from "./WorkspaceExport.ts"
import type { Wanted, ZipError, ZipFile } from "./Zip.ts"

// A chat workspace's export, read: its people, its conversations (public channels, private
// ones, direct and group messages), and each conversation's messages, a day to a file. Joins,
// leaves, pins and topic changes stay behind, and missing files leave their names as text. The
// export's own markup becomes Markdown: a mention is @Name, a link a link.

/** The most messages one export brings in; the rest stay behind. */
const MOST_MESSAGES = 200_000

const Profile = Schema.Struct({
	real_name: Schema.optional(Schema.String),
	display_name: Schema.optional(Schema.String),
	email: Schema.optional(Schema.String),
})
const User = Schema.Struct({
	id: Schema.String,
	name: Schema.optional(Schema.String),
	real_name: Schema.optional(Schema.String),
	profile: Schema.optional(Profile),
})
const Conversation = Schema.Struct({
	id: Schema.String,
	name: Schema.optional(Schema.String),
	created: Schema.optional(Schema.Finite),
	creator: Schema.optional(Schema.NullOr(Schema.String)),
	purpose: Schema.optional(Schema.Struct({ value: Schema.optional(Schema.String) })),
	members: Schema.optional(Schema.Array(Schema.String)),
})
const Reaction = Schema.Struct({
	name: Schema.String,
	users: Schema.optional(Schema.Array(Schema.String)),
})
const Message = Schema.Struct({
	subtype: Schema.optional(Schema.String),
	user: Schema.optional(Schema.String),
	username: Schema.optional(Schema.String),
	user_profile: Schema.optional(Schema.Struct({ real_name: Schema.optional(Schema.String) })),
	text: Schema.optional(Schema.String),
	ts: Schema.String,
	thread_ts: Schema.optional(Schema.String),
	reactions: Schema.optional(Schema.Array(Reaction)),
	files: Schema.optional(
		Schema.Array(
			Schema.Struct({ id: Schema.optional(Schema.String), name: Schema.optional(Schema.String) }),
		),
	),
})
const readList = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.Unknown)))
const readUser = Schema.decodeUnknownOption(User)
const readConversation = Schema.decodeUnknownOption(Conversation)
const readMessage = Schema.decodeUnknownOption(Message)

/** One bad record leaves the rest of the list readable. */
const details = <A>(contents: string, decode: (item: unknown) => Option.Option<A>) => {
	const list = Option.getOrUndefined(readList(contents))
	const valid = (list ?? []).flatMap((item) => Option.toArray(decode(item)))
	return { valid, incomplete: list?.length !== valid.length }
}

/** Kinds of message that are about the conversation, not said in it: they stay behind. */
const LEFT_BEHIND = new Set([
	"channel_join",
	"channel_leave",
	"group_join",
	"group_leave",
	"pinned_item",
	"unpinned_item",
	"channel_topic",
	"channel_purpose",
	"channel_name",
	"group_topic",
	"group_purpose",
	"group_name",
	"channel_archive",
	"channel_unarchive",
	"bot_add",
	"bot_remove",
	"reminder_add",
])

/** Emoji names the export uses, as the characters they stand for; others stay behind. */
const EMOJI: ReadonlyMap<string, string> = new Map([
	["+1", "👍"],
	["thumbsup", "👍"],
	["-1", "👎"],
	["thumbsdown", "👎"],
	["heart", "❤️"],
	["smile", "😄"],
	["slightly_smiling_face", "🙂"],
	["laughing", "😆"],
	["joy", "😂"],
	["sob", "😭"],
	["tada", "🎉"],
	["partying_face", "🥳"],
	["eyes", "👀"],
	["white_check_mark", "✅"],
	["heavy_check_mark", "✔️"],
	["x", "❌"],
	["warning", "⚠️"],
	["fire", "🔥"],
	["rocket", "🚀"],
	["pray", "🙏"],
	["clap", "👏"],
	["raised_hands", "🙌"],
	["muscle", "💪"],
	["100", "💯"],
	["thinking_face", "🤔"],
	["ok_hand", "👌"],
	["wave", "👋"],
	["star", "⭐"],
	["sparkles", "✨"],
	["point_up", "☝️"],
])

/** An emoji name as its character, a skin tone set aside; undefined for one not known. */
export const emojiOf = (name: string) => EMOJI.get(name.replace(/::skin-tone-\d$/u, ""))

/** A person there. */
interface ChatPerson {
	readonly id: string
	readonly name: string
	readonly email: string | null
}

/** A conversation there: a public channel, a private one, or direct messages. */
interface ChatConversation {
	readonly id: string
	readonly name: string
	readonly description: string
	readonly createdAt: number
	readonly creatorId: string | null
	readonly private: boolean
	/** its people's names, for the importing person to see who could read it */
	readonly members: ReadonlyArray<string>
}

/** A message there, in Markdown, with the emoji members put on it. */
export interface ChatMessage {
	readonly id: string
	readonly channelId: string
	/** the first message of its thread, for a reply */
	readonly parentId: string | null
	readonly body: string
	readonly authorId: string | null
	readonly authorName?: string
	readonly createdAt: number
	readonly reactions: ReadonlyArray<{
		readonly emoji: string
		readonly personIds: ReadonlyArray<string>
	}>
	readonly files?: ReadonlyArray<{ readonly id: string; readonly name: string }>
}

/** A message's time there as milliseconds. */
const timeOf = (ts: string) => Math.round(Number(ts) * 1000)

/** A message's id: its conversation and its time, the same on every import. */
const messageIdOf = (channel: string, ts: string) => `${channel}-${ts.replace(".", "")}`

const text = new TextDecoder("utf-8")

/** The export's markup as Markdown, with names from `names`. */
const markdownOf = (
	raw: string,
	people: ReadonlyMap<string, string>,
	channels: ReadonlyMap<string, string>,
) =>
	raw
		// one asterisk is bold there and emphasis in Markdown: only a word's own, not a link's or a sum's
		.replaceAll(/(^|[\s(])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?=$|[\s).,!?:;])/gu, "$1**$2**")
		// an emoji by its name, as a reaction's is: one not known stays as it was written
		.replaceAll(
			/:([a-z0-9_+-]+(?:::skin-tone-\d)?):/gu,
			(said, name: string) => emojiOf(name) ?? said,
		)
		.replaceAll(/<([^<>]+)>/gu, (_, inside: string) => {
			const [target = "", label] = inside.split("|", 2)
			if (target.startsWith("@")) {
				return `@${label ?? people.get(target.slice(1)) ?? "someone"}`
			}
			if (target.startsWith("#")) {
				return `#${label ?? channels.get(target.slice(1)) ?? "a channel"}`
			}
			if (target.startsWith("!")) {
				return `@${label ?? target.slice(1).split("^")[0]}`
			}
			if (target.startsWith("mailto:")) {
				return label ?? target.slice("mailto:".length)
			}
			if (/^https?:\/\//u.test(target)) {
				return label === undefined ? target : `[${label.replaceAll(/[[\]]/gu, "")}](${target})`
			}
			return label ?? target
		})
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&amp;", "&")

const KINDS = [
	["channels.json", "public"],
	["groups.json", "private"],
	["mpims.json", "direct"],
	["dms.json", "direct"],
] as const
const FILE_PREFIX = /^([A-Z0-9]{8,})(?=$|[-_.])/u

/** Only clearly identified attachments get the larger ZIP allowance. A conversation folder
 * can itself look like a file id, and a compact date can look like a numeric id. */
const comesIn: Wanted = (path) => {
	if (!/\.json$/iu.test(path)) {
		return "carried"
	}
	const parts = path.replaceAll("\\", "/").split("/")
	const name = parts.at(-1) ?? ""
	const inFiles = parts.some(
		(part, at) => part === "files" && FILE_PREFIX.test(parts[at + 1] ?? ""),
	)
	return inFiles || (FILE_PREFIX.test(name) && !/^\d+\.json$/iu.test(name)) ? "carried" : true
}

/** Who and what an export is about, and where each conversation's messages are. */
interface Roster<E> {
	readonly left: ReadonlyArray<LeftBehind>
	readonly people: ReadonlyArray<ChatPerson>
	readonly conversations: ReadonlyArray<ChatConversation>
	/** the days of every conversation, one conversation after another, each in order */
	readonly days: ReadonlyArray<{ readonly conversation: string; readonly file: ZipFile<E> }>
	/** the files on messages that the export holds, by the id a message calls each */
	readonly held: ReadonlyMap<string, ZipFile<E>>
}

/** The export's lists read, from the folder its people's list is in; none without that list. */
const rosterOf = <E>(files: ReadonlyArray<ZipFile<E>>) =>
	Effect.gen(function* () {
		const records = files.filter((file) => comesIn(file.path) === true)
		const paths = new Map(records.map((file) => [file.path, file]))
		const roots = records.flatMap(({ path }) =>
			/(?:^|\/)users\.json$/u.test(path) ? [path.slice(0, -"users.json".length)] : [],
		)
		const root =
			roots.find((folder) => KINDS.some(([name]) => paths.has(`${folder}${name}`))) ?? roots[0]
		const users = paths.get(`${root}users.json`)
		if (root === undefined || users === undefined) {
			return undefined
		}
		const folders = Map.groupBy(records, (file) =>
			file.path.slice(0, file.path.lastIndexOf("/") + 1),
		)
		const remaining = new Set(files)
		remaining.delete(users)
		const left: Array<LeftBehind> = []
		const listed = details(text.decode(yield* users.bytes), readUser)
		if (listed.incomplete) {
			left.push({ what: "People", why: "Some people could not be read." })
		}
		const people: ReadonlyArray<ChatPerson> = listed.valid.map((user) => ({
			id: user.id,
			name:
				user.profile?.real_name?.trim() ||
				user.real_name?.trim() ||
				user.profile?.display_name?.trim() ||
				user.name?.trim() ||
				user.id,
			email: user.profile?.email?.trim() || null,
		}))
		const names = new Map(people.map((person) => [person.id, person.name]))
		const nameOf = (id: string) => names.get(id) ?? "someone"
		const conversations: Array<ChatConversation> = []
		const days: Array<Roster<E>["days"][number]> = []
		const add = (found: typeof Conversation.Type, kind: "public" | "private" | "direct") => {
			const members = (found.members ?? []).map(nameOf)
			const named = found.name?.trim()
			conversations.push({
				id: found.id,
				name: (kind === "direct" || named === undefined || named === ""
					? members.join(", ") || found.id
					: named
				)
					.slice(0, 80)
					.trim(),
				description: found.purpose?.value ?? "",
				createdAt: Math.round((found.created ?? 0) * 1000),
				creatorId: found.creator ?? null,
				private: kind !== "public",
				members,
			})
			// a conversation's folder: a channel's is its name, direct messages' their id
			const folder = kind === "direct" || named === undefined ? found.id : named
			const held = folders.get(`${root}${folder}/`) ?? []
			for (const file of held.toSorted((one, other) => one.path.localeCompare(other.path))) {
				remaining.delete(file)
				days.push({ conversation: found.id, file })
			}
		}
		let incomplete = false
		for (const [name, kind] of KINDS) {
			const list = paths.get(`${root}${name}`)
			if (list === undefined) {
				continue
			}
			remaining.delete(list)
			const found = details(text.decode(yield* list.bytes), readConversation)
			incomplete ||= found.incomplete
			for (const each of found.valid) {
				add(each, kind)
			}
		}
		if (incomplete) {
			left.push({ what: "Conversation details", why: "Some conversations could not be read." })
		}
		const held = new Map<string, ZipFile<E>>()
		for (const file of remaining) {
			// Without every conversation's folder, an unclaimed JSON file may be a private day.
			if (incomplete && comesIn(file.path) === true) {
				continue
			}
			const path = file.path.replaceAll("\\", "/")
			const relative = path.startsWith(root) ? path.slice(root.length) : path
			for (const part of relative.split("/")) {
				const id = FILE_PREFIX.exec(part)?.[1]
				if (id !== undefined) {
					held.set(id, file)
				}
			}
		}
		return { people, conversations, days, held, left } satisfies Roster<E>
	})

/** A message, with the files on it that the export holds, and those it only names. */
interface SaidWith<E> {
	readonly message: ChatMessage
	readonly files: ReadonlyArray<CarriedFile<E>>
	readonly left: ReadonlyArray<LeftBehind>
}

/** What was said in one day of a conversation, in order: a thread's first before its replies. */
const saidIn = (day: string) => {
	const list = Option.getOrUndefined(readList(day))
	const messages: Array<typeof Message.Type> = []
	if (list === undefined) {
		return { messages, why: "The file could not be read." }
	}
	let invalid = 0
	for (const each of list) {
		if (
			typeof each === "object" &&
			each !== null &&
			"subtype" in each &&
			typeof each.subtype === "string" &&
			LEFT_BEHIND.has(each.subtype)
		) {
			continue
		}
		const message = Option.getOrUndefined(readMessage(each))
		if (
			message === undefined ||
			message.ts.trim() === "" ||
			!Number.isSafeInteger(timeOf(message.ts)) ||
			((message.text ?? "").trim() === "" && (message.files?.length ?? 0) === 0)
		) {
			invalid += 1
		} else {
			messages.push(message)
		}
	}
	// A reply can follow its parent by less than a millisecond. Round only when storing it.
	messages.sort((a, b) => Number(a.ts) - Number(b.ts))
	return {
		messages,
		why:
			invalid === 0
				? undefined
				: `${invalid} ${invalid === 1 ? "message" : "messages"} could not be read.`,
	}
}

/** A message as it comes in, and the files on it. */
const messageOf = <E>(
	message: typeof Message.Type,
	conversation: string,
	people: ReadonlyMap<string, string>,
	channels: ReadonlyMap<string, string>,
	held: ReadonlyMap<string, ZipFile<E>>,
): SaidWith<E> => {
	const id = messageIdOf(conversation, message.ts)
	const files: Array<CarriedFile<E>> = []
	const left: Array<LeftBehind> = []
	const named: Array<string> = []
	for (const [at, given] of (message.files ?? []).entries()) {
		const name = given.name?.trim().slice(-255) || "a file"
		const file = given.id === undefined ? undefined : held.get(given.id)
		const why =
			file === undefined
				? "The export holds only its name."
				: at >= FILES_A_HOME.message
					? `A message carries at most ${FILES_A_HOME.message} files.`
					: unfit(name, file.size)
		if (file === undefined || why !== undefined) {
			left.push({ what: name, why: why ?? "" })
			named.push(`[${name}]`)
		} else {
			files.push({ id: `file_${hashOf(id)}${hashOf(`${at}`)}`, name, file })
		}
	}
	const words = [markdownOf(message.text ?? "", people, channels), ...named]
		.filter((part) => part.trim() !== "")
		.join("\n\n")
	// a message says something: one that was files alone says their names
	const body = words === "" ? files.map(({ name }) => `[${name}]`).join(" ") : words
	const thread = message.thread_ts
	const authorName =
		message.user === undefined ? (message.username ?? message.user_profile?.real_name) : undefined
	return {
		files,
		left,
		message: {
			id,
			channelId: conversation,
			parentId:
				thread === undefined || thread === message.ts ? null : messageIdOf(conversation, thread),
			body,
			authorId: message.user ?? null,
			...(authorName === undefined ? {} : { authorName }),
			createdAt: timeOf(message.ts),
			reactions: (message.reactions ?? []).flatMap((reaction) => {
				const emoji = emojiOf(reaction.name)
				return emoji === undefined ? [] : [{ emoji, personIds: reaction.users ?? [] }]
			}),
			...(files.length === 0
				? {}
				: { files: files.map((file) => ({ id: file.id, name: file.name })) }),
		},
	}
}

/** How many records one step brings in. */
const PAGE = 200
/** The most days one step reads to fill its page: most conversations say little in one. */
const MOST_DAYS = 100
/** An upload's id, as the files routes name it. */
const FILE_ID = /^[A-Za-z0-9_-]{1,64}$/u

/** What the source needs: the held upload, as for a docs export, and who is a member here. */
interface ChatUpload extends CarryingUpload {
	readonly isMember: (email: string) => boolean
}

/** A page of `all` from `after`, and where the next starts. */
const pageOf = <A>(
	all: ReadonlyArray<A>,
	after: string | null,
	left: ReadonlyArray<LeftBehind>,
): SourcePage => {
	const from = Number(after ?? "0")
	const next = from + PAGE
	return {
		items: all.slice(from, next),
		next: next < all.length ? String(next) : null,
		left: from === 0 ? left : [],
	}
}

/** Where the messages are up to: the day, how many of its messages came in, and how many in all. */
interface Place {
	readonly day: number
	readonly said: number
	readonly all: number
}

/** A place as a step keeps it. One from before days were counted starts again, adding nothing twice. */
const placeOf = (after: string | null): Place => {
	const [, day, said, all] = /^(\d+):(\d+):(\d+)$/u.exec(after ?? "") ?? []
	return { day: Number(day ?? 0), said: Number(said ?? 0), all: Number(all ?? 0) }
}

/**
 * The day last read, kept from one step to the next: a busy one takes many steps, and its file would
 * be read again for each. One at most, and none once its last message is in.
 */
interface DayKept {
	last: { readonly of: string; readonly said: ReturnType<typeof saidIn> } | undefined
}

/** The messages from a place on: a page of them, or fewer when the days read for it were many or large. */
const messagesFrom = <E extends UploadUnread | ZipError>(
	roster: Roster<E>,
	after: string | null,
	held: ChatUpload,
	key: string,
	kept: DayKept,
	ticked: ReadonlyArray<string> | undefined,
) =>
	Effect.gen(function* () {
		const people = new Map(roster.people.map((person) => [person.id, person.name]))
		const selected = ticked === undefined ? undefined : new Set(ticked)
		const channels = new Map(
			roster.conversations
				.filter((each) => !each.private || selected === undefined || selected.has(each.id))
				.map((each) => [each.id, each.name]),
		)
		const items: Array<ChatMessage> = []
		const from = placeOf(after)
		const room = Math.min(PAGE, Math.max(0, MOST_MESSAGES - from.all))
		let { day, said } = from
		let read = 0
		const left: Array<LeftBehind> = []
		// one message's files at a time, however large: the step ends once it has read enough
		let full = false
		while (!full && items.length < PAGE && day < roster.days.length && day - from.day < MOST_DAYS) {
			const at = roster.days[day]
			if (at === undefined || (read > 0 && read + at.file.size > MOST_STEP)) {
				break
			}
			if (!channels.has(at.conversation) || !held.isHere("channel", at.conversation)) {
				day += 1
				said = 0
				continue
			}
			read += at.file.size
			const of = `${key}\n${day}`
			const parsed =
				kept.last?.of === of ? kept.last.said : saidIn(text.decode(yield* at.file.bytes))
			kept.last = { of, said: parsed }
			const all = parsed.messages
			const first = said === 0
			for (const message of all.slice(said, said + room - items.length)) {
				const each = messageOf(message, at.conversation, people, channels, roster.held)
				const weight = each.files.reduce((sum, { file }) => sum + file.size, 0)
				if (items.length > 0 && weight > 0 && read + weight > MOST_STEP) {
					full = true
					break
				}
				const here = held.isHere("message", each.message.id)
				const missing = new Set<string>()
				for (const file of here ? [] : each.files) {
					const behind = yield* held.carry(key, file)
					if (behind !== null) {
						left.push(behind)
						missing.add(file.id)
					}
				}
				read += weight
				left.push(...(here ? [] : each.left))
				items.push({
					...each.message,
					...(missing.size === 0
						? {}
						: { files: (each.message.files ?? []).filter(({ id }) => !missing.has(id)) }),
				})
				said += 1
			}
			if (first && parsed.why !== undefined && (said > 0 || all.length === 0)) {
				left.push({ what: `Message file ${day + 1}`, why: parsed.why })
			}
			if (said < all.length && from.all + items.length >= MOST_MESSAGES) {
				kept.last = undefined
				left.push({
					what: "Remaining messages",
					why: `A chat export brings in at most ${MOST_MESSAGES.toLocaleString("en")} messages.`,
				})
				return { items, next: null, left }
			}
			if (said >= all.length) {
				kept.last = undefined
				day += 1
				said = 0
			}
		}
		const all = from.all + items.length
		const next = day < roster.days.length ? `${day}:${said}:${all}` : null
		if (next === null) {
			kept.last = undefined
		}
		return { items, next, left } satisfies SourcePage
	}).pipe(Effect.mapError(uploadError))

/** A source over a chat export the person uploaded; none unless the key is an upload's id. */
export const chatSource = (held: ChatUpload) => {
	const kept: DayKept = { last: undefined }
	return (key: string): TrackerSource | undefined => {
		if (!FILE_ID.test(key)) {
			return undefined
		}
		const read = Effect.gen(function* () {
			const { files } = yield* uploadedFiles(held, key, comesIn)
			const found = yield* Effect.mapError(rosterOf(files), uploadError)
			return (
				found ??
				(yield* new SourceError({
					why: "That zip isn't a chat export: it has no list of its people.",
					unusable: true,
				}))
			)
		})
		return {
			// an email is offered only when it is a member's already: it is used to match, never kept
			people: Effect.map(read, (found) =>
				found.people.map((person) => ({
					id: person.id,
					name: person.name,
					email: person.email !== null && held.isMember(person.email) ? person.email : null,
				})),
			),
			teams: Effect.map(read, (found) =>
				found.conversations.map((each) => ({
					id: each.id,
					name: each.name,
					private: each.private,
					members: each.members,
				})),
			),
			page: (kind: Paged, after: string | null, ticked): Effect.Effect<SourcePage, SourceError> =>
				kind === "channels"
					? Effect.map(read, (found) =>
							pageOf(
								found.conversations.map((each): TrackerChannel => ({
									id: each.id,
									name: each.name,
									description: each.description,
									createdAt: each.createdAt,
									creatorId: each.creatorId,
									teamId: each.id,
								})),
								after,
								found.left,
							),
						)
					: kind === "messages"
						? Effect.flatMap(read, (found) => messagesFrom(found, after, held, key, kept, ticked))
						: Effect.succeed({ items: [], next: null }),
		}
	}
}
