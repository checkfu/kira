import type * as Cloudflare from "@alchemy.run/cloudflare"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { UploadUnread } from "./WorkspaceExport.ts"
import type { KeptBytes } from "./Zip.ts"

// An upload an import reads, from the bucket: whole, or a stretch at a time.

const unread = () => new UploadUnread()

/** What an import reads uploads with, by where each is kept. */
export const uploadBytes = (
	bucket: Pick<Cloudflare.R2.ReadBucketClient, "get" | "head">,
	runtime: Context.Context<RuntimeContext>,
) => ({
	/** All of an upload at once. */
	read: (blob: string) =>
		Effect.flatMap(bucket.get(blob), (found) =>
			found === null ? Effect.succeed(null) : Stream.mkUint8Array(found.body),
		).pipe(Effect.mapError(unread), Effect.provideContext(runtime)),
	/** Its size, and any stretch of it, each read from the bucket when it is asked for. */
	open: (blob: string) =>
		Effect.map(
			bucket.head(blob),
			(found): KeptBytes<UploadUnread> | null =>
				found && {
					size: found.size,
					read: (at, length) =>
						length === 0
							? Effect.succeed(new Uint8Array())
							: Effect.flatMap(bucket.get(blob, { range: { offset: at, length } }), (part) =>
									part === null ? unread() : Stream.mkUint8Array(part.body),
								).pipe(Effect.mapError(unread), Effect.provideContext(runtime)),
				},
		).pipe(Effect.mapError(unread), Effect.provideContext(runtime)),
})
export type Uploads = ReturnType<typeof uploadBytes>
