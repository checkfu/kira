import { Channel, ChannelField } from "@kira/board/Channels"
import { SubjectType } from "@kira/board/Notices"
import { Value } from "@kira/board/Sql"
import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { Command, UiRpc } from "effect/ui"
import { Channels, InboxOf, KiraClient, ProjectChannels, ThreadsMine } from "./Kira.ts"
import { Failure } from "./kira/Client.ts"
import type { Person } from "./Issue.ts"
import { nameOf } from "./kira/Selectors.ts"
import { formatList } from "./ui/uicontext/components/domain/Format.ts"

// Chat's own commands. A channel is a name and a topic; what is said in it is a Thread whose
// home is the channel, read and posted with the same parts an issue's thread uses.

/** Who reads a channel made: everyone in the workspace, or only the people in it. */
export const ChannelAccess = Schema.Literals(["open", "private"])
export type ChannelAccess = typeof ChannelAccess.Type

/** Makes a channel with this name: one everyone reads, or a private one its maker is the first in. */
export class CreateChannel extends Command.Service<CreateChannel>()("kira/CreateChannel", {
	args: { title: Schema.String, access: ChannelAccess },
	success: Channel,
	error: Failure,
	invalidates: () => [Channels],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({ title, access }: { readonly title: string; readonly access: ChannelAccess }) =>
				Effect.gen(function* () {
					const id = `channel_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const key = yield* random.uuidV4()
					// a name is written without its "#"
					const channel = { id, title: title.trim().replace(/^#\s*/u, "") }
					return yield* access === "private"
						? client.PrivateChannelCreate({ channel, key })
						: client.ChannelCreate({ channel, key })
				}).pipe(UiRpc.wrap)
		}),
	)
}

/** Adds a person to a private channel the reader is in. */
export class AddChannelMember extends Command.Service<AddChannelMember>()("kira/AddChannelMember", {
	args: { id: Schema.String, person: Schema.String },
	success: Channel,
	error: Failure,
	invalidates: () => [Channels],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id, person }: { readonly id: string; readonly person: string }) =>
				Effect.gen(function* () {
					const key = yield* random.uuidV4()
					return yield* client.ChannelMemberAdd({ id, person, key })
				}).pipe(UiRpc.wrap)
		}),
	)
}

/** The reader leaves a private channel: they read nothing of it from now on. */
export class LeaveChannel extends Command.Service<LeaveChannel>()("kira/LeaveChannel", {
	args: { id: Schema.String },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [Channels, ThreadsMine, InboxOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id }: { readonly id: string }) =>
				Effect.gen(function* () {
					const key = yield* random.uuidV4()
					return yield* client.ChannelLeave({ id, key })
				}).pipe(UiRpc.wrap)
		}),
	)
}

/**
 * Starts a direct conversation with these people, or opens the one the reader has with just them:
 * one for each set of people.
 */
export class StartDirect extends Command.Service<StartDirect>()("kira/StartDirect", {
	args: { with: Schema.Array(Schema.String) },
	success: Channel,
	error: Failure,
	invalidates: () => [Channels],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return (args: { readonly with: ReadonlyArray<string> }) =>
				Effect.gen(function* () {
					const id = `channel_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const key = yield* random.uuidV4()
					return yield* client.DirectStart({ direct: { id, with: args.with }, key })
				}).pipe(UiRpc.wrap)
		}),
	)
}

/** Renames or describes a channel, or archives or restores it. */
export class EditChannel extends Command.Service<EditChannel>()("kira/EditChannel", {
	args: { id: Schema.String, field: ChannelField, was: Value, to: Value },
	success: Channel,
	error: Failure,
	invalidates: () => [Channels, ProjectChannels],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({
				id,
				field,
				was,
				to,
			}: {
				readonly id: string
				readonly field: ChannelField
				readonly was: Value
				readonly to: Value
			}) =>
				Effect.gen(function* () {
					const key = yield* random.uuidV4()
					return yield* client.ChannelEdit({ id, field, was, to, key })
				}).pipe(UiRpc.wrap)
		}),
	)
}

/** Mutes a channel for the reader, or stops: muted, it tells them only of a mention. */
export class MuteChannel extends Command.Service<MuteChannel>()("kira/MuteChannel", {
	args: { id: Schema.String, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [Channels],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			return ({ id, on }: { readonly id: string; readonly on: boolean }) =>
				client.ChannelMute({ id, on }).pipe(UiRpc.wrap)
		}),
	)
}

/** The reader has seen a channel or thread up to now: its unread count clears. */
export class SeeThread extends Command.Service<SeeThread>()("kira/SeeThread", {
	args: { type: SubjectType, id: Schema.String },
	success: Schema.Void,
	invalidates: () => [Channels, InboxOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			return ({ type, id }: { readonly type: SubjectType; readonly id: string }) =>
				Effect.ignore(client.ThreadSeen({ type, id }))
		}),
	)
}

/** The reader has seen a channel thread's replies up to now: its count clears. */
export class SeeReplies extends Command.Service<SeeReplies>()("kira/SeeReplies", {
	args: { top: Schema.String },
	success: Schema.Void,
	invalidates: () => [ThreadsMine],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			return ({ top }: { readonly top: string }) => Effect.ignore(client.ThreadReplySeen({ top }))
		}),
	)
}

/**
 * A channel's name as words show it: "# general". A private one has no "#": where a mark is drawn
 * it is a lock (ChannelMark.ts), and in words it is its name alone.
 */
export const channelName = (channel: { readonly title: string; readonly private: boolean }) =>
	channel.private ? channel.title : `# ${channel.title}`

/**
 * The others in a direct conversation, by name, as every screen calls it: "Sam", "Sam and Ada".
 * One whose others have all left is the reader's alone.
 */
export const directName = (
	members: ReadonlyArray<string>,
	me: string | null,
	people: ReadonlyArray<Person>,
): string => {
	const others = members.filter((member) => member !== me)
	return others.length === 0
		? "Just you"
		: formatList(others.map((member) => nameOf(people, member)))
}

/**
 * What a channel is called on every screen: "# general", or a direct conversation's others by
 * name. Its stored title is never shown for a direct one: that is only its id.
 */
export const channelLabel = (
	channel: Pick<Channel, "title" | "direct" | "private" | "members">,
	me: string | null,
	people: ReadonlyArray<Person>,
): string => (channel.direct ? directName(channel.members, me, people) : channelName(channel))

/**
 * What a channel's first page says while nobody has written in it: what this is, what it is for
 * when it says, and who reads it. A channel's own name ends its first line, drawn with its mark.
 */
export const openingOf = (
	channel: Pick<Channel, "title" | "direct" | "private" | "members" | "description">,
	me: string | null,
	people: ReadonlyArray<Person>,
): {
	readonly title: string
	readonly channel?: { readonly title: string; readonly private: boolean }
	readonly hint: string
} =>
	channel.direct
		? {
				title: `This is the start of your conversation with ${directName(channel.members, me, people)}`,
				hint: "Only the people in it read it.",
			}
		: channel.private
			? {
					title: "This is the start of",
					channel: { title: channel.title, private: true },
					hint: `${channel.description.trim() === "" ? "" : `${channel.description.trim()} `}It's private: only the people in it can read it. Details lists them, and adds others.`,
				}
			: {
					title: "This is the start of",
					channel: { title: channel.title, private: false },
					hint:
						channel.description.trim() === ""
							? // the header's Details is a gear, named Details: said as a person finds it
								"Everyone in this workspace, people and bots, can read it. Say what it is for in Details, the gear above."
							: `${channel.description.trim()} Everyone in this workspace, people and bots, can read it.`,
				}

/**
 * A channel's title, by its id and stored title, where a screen shows it bare: a direct
 * conversation's others by name, found among the channels the reader has; any other, its title.
 */
export const channelTitle = (
	home: { readonly id: string; readonly title: string },
	channels: ReadonlyArray<Pick<Channel, "id" | "direct" | "members">>,
	me: string | null,
	people: ReadonlyArray<Person>,
): string => {
	const channel = channels.find((each) => each.id === home.id)
	return channel?.direct === true ? directName(channel.members, me, people) : home.title
}

/**
 * Where a message was said, by its home's id and stored title: a direct conversation named by its
 * others, found among the channels the reader has; any other channel by its name.
 */
export const homeLabel = (
	home: { readonly id: string; readonly title: string },
	channels: ReadonlyArray<Pick<Channel, "id" | "title" | "direct" | "private" | "members">>,
	me: string | null,
	people: ReadonlyArray<Person>,
): string => {
	const channel = channels.find((each) => each.id === home.id)
	// one the reader does not have is not one of their private ones: an open channel's "#"
	return channel === undefined
		? channelName({ title: home.title, private: false })
		: channelLabel(channel, me, people)
}
