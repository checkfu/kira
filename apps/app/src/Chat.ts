import { Channel, ChannelField } from "@kira/board/Channels"
import { SubjectType } from "@kira/board/Notices"
import { Value } from "@kira/board/Sql"
import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { UiRpc } from "effect/ui"
import { AppCommand } from "./AppCommand.ts"
import { Channels, InboxOf, KiraClient, ProjectChannels, ThreadsMine } from "./Kira.ts"
import { Failure } from "./kira/Client.ts"
import type { Person } from "./Issue.ts"
import { nameOf } from "./kira/Selectors.ts"
import { formatList } from "./ui/uicontext/components/domain/Format.ts"

// Chat's own commands. A channel is a name and a topic; what is said in it is a Thread whose
// home is the channel, read and posted with the same parts an issue's thread uses.

/**
 * Makes a channel with this name, which everyone in the workspace reads: a small team's workspace,
 * every channel open.
 */
export class CreateChannel extends AppCommand.Service<CreateChannel>()("kira/CreateChannel", {
	args: { title: Schema.String },
	success: Channel,
	error: Failure,
	invalidates: () => [Channels],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({ title }: { readonly title: string }) =>
				Effect.gen(function* () {
					const id = `channel_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const key = yield* random.uuidV4()
					// a name is written without its "#"
					const channel = { id, title: title.trim().replace(/^#\s*/u, "") }
					return yield* client.ChannelCreate({ channel, key })
				}).pipe(UiRpc.wrap)
		}),
	)
}

/**
 * Starts a direct conversation with these people, or opens the one the reader has with just them:
 * one for each set of people.
 */
export class StartDirect extends AppCommand.Service<StartDirect>()("kira/StartDirect", {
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
export class EditChannel extends AppCommand.Service<EditChannel>()("kira/EditChannel", {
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
export class MuteChannel extends AppCommand.Service<MuteChannel>()("kira/MuteChannel", {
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

/**
 * One visit to a channel: where the reader had last looked when they opened it (`at`, which the line
 * over what is new stays at), the furthest their mark has been in the visit (`peak`), and whether
 * they moved it back themselves (`held`): then the page leaves it where they put it.
 */
interface Visit {
	readonly channel: string
	readonly at: number | null
	readonly peak: number | null
	readonly held: boolean
}

/** A visit as it is now, and whether what it shows counts as read. */
interface Watched {
	readonly visit: Visit
	readonly mark: boolean
}

/**
 * What a look at a channel does while its page is open: whether to mark it seen now, and the visit
 * after. Something new marks it, as it has, and so does what calls the reader, which may be their own
 * bot's and then is not counted as new; but a mark found moved back below where this visit had
 * taken it was moved by the reader (mark unread from a message), and it is kept there until they
 * leave: the page only standing open does not read what they asked to read again.
 */
export const watched = (
	visit: Visit | null,
	channel: {
		readonly id: string
		readonly seenAt: number | null
		readonly unread: number
		readonly mentions: number
	},
): Watched => {
	const base: Visit =
		visit !== null && visit.channel === channel.id
			? visit
			: { channel: channel.id, at: channel.seenAt, peak: null, held: false }
	const movedBack = base.peak !== null && channel.seenAt !== null && channel.seenAt < base.peak
	const held = base.held || movedBack
	const peak =
		channel.seenAt === null
			? base.peak
			: Math.max(movedBack ? (base.peak ?? 0) : (base.peak ?? channel.seenAt), channel.seenAt)
	return {
		visit: { channel: base.channel, at: movedBack ? channel.seenAt : base.at, peak, held },
		mark: !held && (channel.unread > 0 || channel.mentions > 0),
	}
}

/** The reader has seen a channel or thread up to now: its unread count clears. */
export class SeeThread extends AppCommand.Service<SeeThread>()("kira/SeeThread", {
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

/** Moves the reader's place in a channel back to a message: it and what follows are new again. */
export class MarkUnseen extends AppCommand.Service<MarkUnseen>()("kira/MarkUnseen", {
	args: { channel: Schema.String, message: Schema.String },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [Channels, InboxOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			return ({ channel, message }: { readonly channel: string; readonly message: string }) =>
				Effect.asVoid(UiRpc.wrap(client.ChannelUnseen({ id: channel, message })))
		}),
	)
}

/** The reader has seen a channel thread's replies up to now: its count clears. */
export class SeeReplies extends AppCommand.Service<SeeReplies>()("kira/SeeReplies", {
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

/** A channel's name as words show it: "# general". */
export const channelName = (title: string) => `# ${title}`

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
	channel: Pick<Channel, "title" | "direct" | "members">,
	me: string | null,
	people: ReadonlyArray<Person>,
): string => (channel.direct ? directName(channel.members, me, people) : channelName(channel.title))

/**
 * What a channel's first page says while nobody has written in it: what this is, what it is for
 * when it says, and who reads it. A channel's own name ends its first line, drawn with its mark.
 */
export const openingOf = (
	channel: Pick<Channel, "title" | "direct" | "members" | "description">,
	me: string | null,
	people: ReadonlyArray<Person>,
): {
	readonly title: string
	readonly channel?: { readonly title: string }
	readonly hint: string
} =>
	channel.direct
		? {
				title: `This is the start of your conversation with ${directName(channel.members, me, people)}`,
				hint: "Only the people in it read it.",
			}
		: {
				title: "This is the start of",
				channel: { title: channel.title },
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
	channels: ReadonlyArray<Pick<Channel, "id" | "title" | "direct" | "members">>,
	me: string | null,
	people: ReadonlyArray<Person>,
): string => {
	const channel = channels.find((each) => each.id === home.id)
	return channel === undefined ? channelName(home.title) : channelLabel(channel, me, people)
}
