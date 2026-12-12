import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type { Paged, TrackerChannel } from "@kira/board/TrackerImport"
import * as Effect from "effect/Effect"
import { SourceError } from "./ImportJob.ts"
import type { SourcePage, TrackerSource } from "./ImportJob.ts"
import type { HeldUpload } from "./WorkspaceExport.ts"
import { readZip } from "./Zip.ts"
import type { ZipEntry } from "./Zip.ts"

// A chat workspace's export, read: its people, its conversations (public channels, private
// ones, direct and group messages), and each conversation's messages, a day to a file. Joins,
// leaves, pins and topic changes stay behind, and so do files, their names left as text. The
// export's own markup becomes Markdown: a mention is @Name, a link a link.

/** The most messages one export brings in; the rest stay behind. */
export const MOST_MESSAGES = 200_000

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
	creator: Schema.optional(Schema.String),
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
	files: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.optional(Schema.String) }))),
})
const readUsers = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(User)))
const readConversations = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Array(Conversation)),
)
const readDay = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.Unknown)))
const readMessage = Schema.decodeUnknownOption(Message)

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
export interface ChatPerson {
	readonly id: string
	readonly name: string
	readonly email: string | null
}

/** A conversation there: a public channel, a private one, or direct messages. */
export interface ChatConversation {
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
}

/** What an export holds. */
export interface ChatExport {
	readonly people: ReadonlyArray<ChatPerson>
	readonly conversations: ReadonlyArray<ChatConversation>
	readonly messages: ReadonlyArray<ChatMessage>
}

/** A message's time there as milliseconds. */
const timeOf = (ts: string) => Math.round(Number(ts) * 1000)

/** A message's id: its conversation and its time, the same on every import. */
export const messageIdOf = (channel: string, ts: string) => `${channel}-${ts.replace(".", "")}`

const text = new TextDecoder("utf-8")

/** The export's markup as Markdown, with names from `names`. */
export const markdownOf = (
	raw: string,
	people: ReadonlyMap<string, string>,
	channels: ReadonlyMap<string, string>,
) =>
	raw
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

/** The export's files, from the folder its users list is in. */
export const chatExportOf = (entries: ReadonlyArray<ZipEntry>): ChatExport | undefined => {
	const users = entries.find((entry) => /(?:^|\/)users\.json$/u.test(entry.path))
	if (users === undefined) {
		return undefined
	}
	const root = users.path.slice(0, users.path.length - "users.json".length)
	const at = (name: string) => entries.find((entry) => entry.path === `${root}${name}`)
	const list = (name: string) => {
		const found = at(name)
		return found === undefined
			? []
			: Option.getOrElse(
					readConversations(text.decode(found.bytes)),
					(): ReadonlyArray<typeof Conversation.Type> => [],
				)
	}
	const people: ReadonlyArray<ChatPerson> = Option.getOrElse(
		readUsers(text.decode(users.bytes)),
		(): ReadonlyArray<typeof User.Type> => [],
	).map((user) => ({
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
	// a conversation's folder: a channel's is its name, direct messages' their id
	const conversations: Array<ChatConversation & { readonly folder: string }> = []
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
			folder: kind === "direct" || named === undefined ? found.id : named,
		})
	}
	const kinds = [
		["channels.json", "public"],
		["groups.json", "private"],
		["mpims.json", "direct"],
		["dms.json", "direct"],
	] as const
	for (const [file, kind] of kinds) {
		for (const found of list(file)) {
			add(found, kind)
		}
	}
	const channelNames = new Map(conversations.map((each) => [each.id, each.name]))
	const messages: Array<ChatMessage> = []
	for (const conversation of conversations) {
		const days = entries
			.filter(
				(entry) =>
					entry.path.startsWith(`${root}${conversation.folder}/`) && entry.path.endsWith(".json"),
			)
			.toSorted((a, b) => a.path.localeCompare(b.path))
		const said: Array<ChatMessage> = []
		for (const day of days) {
			const said_ = Option.getOrElse(
				readDay(text.decode(day.bytes)),
				(): ReadonlyArray<unknown> => [],
			)
			for (const each of said_) {
				const message = Option.getOrUndefined(readMessage(each))
				if (message === undefined || LEFT_BEHIND.has(message.subtype ?? "")) {
					continue
				}
				const files = (message.files ?? []).map((file) => `[${file.name ?? "a file"}]`)
				const body = [markdownOf(message.text ?? "", names, channelNames), ...files]
					.filter((part) => part.trim() !== "")
					.join("\n\n")
				const thread = message.thread_ts
				const authorName =
					message.user === undefined
						? (message.username ?? message.user_profile?.real_name)
						: undefined
				said.push({
					id: messageIdOf(conversation.id, message.ts),
					channelId: conversation.id,
					parentId:
						thread === undefined || thread === message.ts
							? null
							: messageIdOf(conversation.id, thread),
					body,
					authorId: message.user ?? null,
					...(authorName === undefined ? {} : { authorName }),
					createdAt: timeOf(message.ts),
					reactions: (message.reactions ?? []).flatMap((reaction) => {
						const emoji = emojiOf(reaction.name)
						return emoji === undefined ? [] : [{ emoji, personIds: reaction.users ?? [] }]
					}),
				})
			}
		}
		// a thread's first message before its replies: in the order they were said
		messages.push(...said.toSorted((a, b) => a.createdAt - b.createdAt))
	}
	return {
		people,
		conversations: conversations.map(({ folder: _, ...conversation }) => conversation),
		messages: messages.slice(0, MOST_MESSAGES),
	}
}

/** How many records one step brings in. */
const PAGE = 200
/** An upload's id, as the files routes name it. */
const FILE_ID = /^[A-Za-z0-9_-]{1,64}$/u

/** What the source needs: the held upload, as for a docs export, and who is a member here. */
export interface ChatUpload extends HeldUpload {
	readonly isMember: (email: string) => boolean
}

/** The last export read, kept while its import runs, so a step doesn't unpack it again. */
let lastRead: { readonly blob: string; readonly read: ChatExport } | undefined

/** A page of `all` from `after`, and where the next starts. */
const pageOf = <A>(all: ReadonlyArray<A>, after: string | null): SourcePage => {
	const from = Number(after ?? "0")
	const next = from + PAGE
	return { items: all.slice(from, next), next: next < all.length ? String(next) : null }
}

/** An upload the import no longer holds. */
const gone = () => new SourceError({ why: "The upload is gone. Upload it again.", refused: true })

/** A source over a chat export the person uploaded; none unless the key is an upload's id. */
export const chatSource =
	(held: ChatUpload) =>
	(key: string): TrackerSource | undefined => {
		if (!FILE_ID.test(key)) {
			return undefined
		}
		const read = Effect.gen(function* () {
			const blob = held.blobOf(key)
			if (blob === undefined) {
				return yield* gone()
			}
			if (lastRead?.blob === blob) {
				return lastRead.read
			}
			const bytes = yield* Effect.mapError(
				held.read(blob),
				() => new SourceError({ why: "The upload couldn't be read." }),
			)
			if (bytes === null) {
				return yield* gone()
			}
			const entries = yield* Effect.mapError(
				readZip(bytes),
				(error) => new SourceError({ why: error.why, refused: true }),
			)
			const found = chatExportOf(entries)
			if (found === undefined) {
				return yield* new SourceError({
					why: "That zip isn't a chat export: it has no list of its people.",
					refused: true,
				})
			}
			lastRead = { blob, read: found }
			return found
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
			page: (kind: Paged, after: string | null): Effect.Effect<SourcePage, SourceError> =>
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
							),
						)
					: kind === "messages"
						? Effect.map(read, (found) => pageOf(found.messages, after))
						: Effect.succeed({ items: [], next: null }),
		}
	}
