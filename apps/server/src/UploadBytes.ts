import type * as Cloudflare from "@alchemy.run/cloudflare"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { UploadUnread } from "./WorkspaceExport.ts"
import type { KeptBytes } from "./Zip.ts"

// An upload an import reads, from the bucket: whole, or a stretch at a time.

const unread = () => new UploadUnread({})

/** What an import reads uploads with, by where each is kept. */
export const uploadBytes = (
	bucket: Pick<Cloudflare.R2.ReadBucketClient, "get" | "head">,
	runtime: Context.Context<RuntimeContext>,
) => {
	/** One stretch of an upload: gone by now is a failure, since it was there when it was opened. */
	const stretch = (blob: string, offset: number, length: number) =>
		Effect.gen(function* () {
			const part = yield* bucket.get(blob, { range: { offset, length } })
			return part === null ? yield* unread() : yield* Stream.mkUint8Array(part.body)
		}).pipe(Effect.mapError(unread), Effect.provideContext(runtime))
	return {
		/** All of an upload at once. */
		read: (blob: string) =>
			Effect.gen(function* () {
				const found = yield* bucket.get(blob)
				return found === null ? null : yield* Stream.mkUint8Array(found.body)
			}).pipe(Effect.mapError(unread), Effect.provideContext(runtime)),
		/** Its size, and any stretch of it, each read from the bucket when it is asked for. */
		open: (blob: string) =>
			Effect.gen(function* () {
				const found = yield* bucket.head(blob)
				const kept: KeptBytes<UploadUnread> | null = found && {
					size: found.size,
					read: (at, length) =>
						// the bucket takes no empty stretch
						length === 0 ? Effect.succeed(new Uint8Array()) : stretch(blob, at, length),
				}
				return kept
			}).pipe(Effect.mapError(unread), Effect.provideContext(runtime)),
	}
}
export type Uploads = ReturnType<typeof uploadBytes>
