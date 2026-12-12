import { Channel, ChannelField } from "@kira/board/Channels"
import { SubjectType } from "@kira/board/Notices"
import { Value } from "@kira/board/Sql"
import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { Command, UiRpc } from "effect/ui"
import { Channels, InboxOf, KiraClient, ProjectChannels, ThreadsMine } from "./Kira.ts"
import { Failure } from "./kira/Client.ts"

// Chat's own commands. A channel is a name and a topic; what is said in it is a Thread whose
// home is the channel, read and posted with the same parts an issue's thread uses.

/** Makes a channel with this name. */
export class CreateChannel extends Command.Service<CreateChannel>()("kira/CreateChannel", {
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
					const name = title.trim().replace(/^#\s*/u, "")
					return yield* client.ChannelCreate({ channel: { id, title: name }, key })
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

/** A channel's name as it is shown. */
export const channelName = (title: string) => `# ${title}`
