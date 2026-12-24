import type { Board } from "@kira/board/Board"
import { limitOf } from "@kira/board/Files"
import type { LeftBehind } from "@kira/board/Imports"
import { isRefused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { SecureRandom } from "effect/crypto"
import type { UploadUnread } from "./WorkspaceExport.ts"
import { MOST_CARRIED } from "./Zip.ts"
import type { ZipError, ZipFile } from "./Zip.ts"

// The pictures and other files an export carries, brought in as a person's own uploads are: room
// made for each on the board, its bytes put in the bucket, and then attached to the doc or message
// that shows it, by the import, in the same go as that record is written. One whose record never
// comes is an upload nobody attached, and goes within the hour as those do.

const KINDS: ReadonlyMap<string, string> = new Map([
	["png", "image/png"],
	["jpg", "image/jpeg"],
	["jpeg", "image/jpeg"],
	["gif", "image/gif"],
	["webp", "image/webp"],
	["avif", "image/avif"],
	["svg", "image/svg+xml"],
	["pdf", "application/pdf"],
	["txt", "text/plain"],
	["json", "application/json"],
	["zip", "application/zip"],
	["mp3", "audio/mpeg"],
	["wav", "audio/wav"],
	["m4a", "audio/mp4"],
	["mp4", "video/mp4"],
	["mov", "video/quicktime"],
	["webm", "video/webm"],
	["doc", "application/msword"],
	["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
	["xls", "application/vnd.ms-excel"],
	["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
	["ppt", "application/vnd.ms-powerpoint"],
	["pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
])

/** A file's kind by its name's ending: an export says no other. */
export const kindOf = (name: string): string =>
	KINDS.get(name.toLowerCase().split(".").at(-1) ?? "") ?? "application/octet-stream"

/** A file an export carries, under the id it has here. */
export interface CarriedFile<E> {
	readonly id: string
	readonly name: string
	readonly file: ZipFile<E>
}

/** Why a file can't come in, by its name and size alone; undefined for one that can. */
export const unfit = (name: string, size: number): string | undefined => {
	const most = Math.min(limitOf(kindOf(name)), MOST_CARRIED)
	return size === 0
		? "It is empty."
		: size > most
			? `It is over ${most / (1024 * 1024)} MB.`
			: undefined
}

/** What an export with files in it needs of the workspace it comes into. */
export interface Carrying {
	/** Brings one file's bytes in for the upload `key`; what it left behind, or null once it is here. */
	readonly carry: <E>(
		key: string,
		carried: CarriedFile<E>,
	) => Effect.Effect<LeftBehind | null, E | ZipError | UploadUnread>
	/** Whether a record of the export is here already, by its id there: its files are not sent again. */
	readonly isHere: (type: "doc" | "channel" | "message", id: string) => boolean
	/** Which files of the export came in with some record, by the endings of their ids here. */
	readonly cameIn: (endings: ReadonlyArray<string>) => ReadonlySet<string>
}

const hex = (bytes: ArrayBuffer) =>
	Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("")

/** How an import from `source` carries files: `put` keeps bytes in the bucket under a key of their own. */
export const carrying = (
	board: Board,
	source: string,
	put: (blob: string, bytes: Uint8Array, kind: string) => Effect.Effect<void, UploadUnread>,
): Carrying => ({
	cameIn: board.files.endingsOf,
	isHere: (type, id) => {
		const here = `${source}:${id}`
		switch (type) {
			case "doc":
				return board.docs.get(here) !== undefined
			case "channel":
				return board.channels.get(here) !== undefined
			case "message":
				return board.messages.get(here) !== undefined
		}
	},
	carry: (key, { id, name, file }) =>
		Effect.gen(function* () {
			const by = board.imports.holderOf(key)
			const here = board.files.get(id)
			// on its record already, from a step that was cut off after it
			if (by === undefined || (here !== undefined && here.home !== null)) {
				return null
			}
			const bytes = new Uint8Array(yield* file.bytes)
			const digest = hex(yield* Effect.promise(() => crypto.subtle.digest("SHA-256", bytes)))
			const at = yield* Clock.currentTimeMillis
			const kind = kindOf(name)
			const random = yield* Effect.provide(SecureRandom.SecureRandom, SecureRandom.layerWebCrypto)
			const blob = `files/${(yield* random.ulid).toLowerCase()}`
			// one whose bytes may not have arrived is begun again
			board.files.abandon(id)
			const refused = yield* Effect.sync(() => {
				try {
					board.files.begin(
						{ id, name, kind, size: bytes.byteLength, digest },
						blob,
						person(by, at),
					)
					return null
				} catch (error) {
					if (isRefused(error)) {
						return { what: name, why: error.message }
					}
					throw error
				}
			})
			if (refused !== null) {
				return refused
			}
			yield* put(blob, bytes, kind).pipe(
				Effect.tapError(() => Effect.sync(() => board.files.abandon(id))),
			)
			return null
		}),
})
