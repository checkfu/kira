import { Channel, ChannelField } from "@kira/board/Channels"
import { SubjectType } from "@kira/board/Notices"
import { Value } from "@kira/board/Sql"
import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { Command } from "effect/ui"
import { Channels, InboxOf, KiraClient } from "./Kira.ts"

// Chat's own commands. A channel is a name and a topic; what is said in it is a Thread whose
// home is the channel, read and posted with the same parts a task's thread uses.

/** How a command ended: the channel it made or changed, or the board's words for why not. */
export const ChannelDone = Schema.TaggedStruct("ChannelDone", {
	channel: Schema.NullOr(Channel),
	error: Schema.NullOr(Schema.String),
})

const wordsOf = (error: { readonly _tag: string; readonly message?: string }) =>
	error._tag === "Refused" && typeof error.message === "string"
		? error.message
		: "Couldn't reach the server."

/** Makes a channel with this name. */
export class CreateChannel extends Command.Service<CreateChannel>()("kira/CreateChannel", {
	args: { title: Schema.String },
	success: ChannelDone,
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
					const channel = yield* client.ChannelCreate({ channel: { id, title: name }, key })
					return ChannelDone.make({ channel, error: null })
				}).pipe(
					Effect.catch((error) =>
						Effect.succeed(ChannelDone.make({ channel: null, error: wordsOf(error) })),
					),
				)
		}),
	)
}

/** Renames or describes a channel, or archives or restores it. */
export class EditChannel extends Command.Service<EditChannel>()("kira/EditChannel", {
	args: { id: Schema.String, field: ChannelField, was: Value, to: Value },
	success: ChannelDone,
	invalidates: () => [Channels],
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
					const channel = yield* client.ChannelEdit({ id, field, was, to, key })
					return ChannelDone.make({ channel, error: null })
				}).pipe(
					Effect.catch((error) =>
						Effect.succeed(ChannelDone.make({ channel: null, error: wordsOf(error) })),
					),
				)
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

/** A channel's name as it is shown. */
export const channelName = (title: string) => `# ${title}`
