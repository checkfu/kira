import type { Board } from "@kira/board/Board"
import {
	archiveOf,
	filesWrong,
	foldersIn,
	IMPORT_MOST,
	SKILL_IMPORT_PATH,
	SkillImportAsked,
	wordsOfFile,
} from "@kira/board/SkillImport"
import type { SkillFolder, SkillsImported } from "@kira/board/SkillImport"
import { SKILL_TEXT_MOST } from "@kira/board/Skills"
import type { SkillOrigin } from "@kira/board/Skills"
import type { Actor } from "@kira/board/Values"
import { asking } from "@kira/board/Refused"
import { SecureRandom } from "effect/crypto"
import { Base64 } from "effect/encoding"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import { sentBytes } from "./BodyCap.ts"
import { memberCalling } from "./Callers.ts"
import { bytesAt } from "./FromWeb.ts"
import { answeringFault } from "./Recover.ts"
import type { Calls } from "./RouteCalls.ts"
import { orNotOurs } from "./RouteCalls.ts"
import { inHand, listZip } from "./Zip.ts"
import type { ZipError, ZipFile } from "./Zip.ts"

/**
 * Brings skills in from outside: the archive of a public repository, read as any address given to
 * the server is (https, the public web only, each redirect checked: FromWeb.ts), or a zip a member
 * sends. Each folder with a SKILL.md becomes a draft of theirs, and what can't be one says why.
 */

const ARCHIVE_BYTES = 20 * 1024 * 1024
const TOO_BIG =
	"That is more than 20 MB: import a smaller repository, or a zip of the skills alone."

type Bytes = ReadonlyMap<string, ZipFile<ZipError>>

const sha256 = (bytes: Uint8Array) =>
	Effect.promise(async () =>
		[...new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)))]
			.map((byte) => byte.toString(16).padStart(2, "0"))
			.join(""),
	)

/** A file's text, or undefined where its bytes are not text. */
const textOf = (bytes: Uint8Array): string | undefined => {
	try {
		const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
		return text.includes("\0") ? undefined : text
	} catch {
		return undefined
	}
}

/** The commit an archive was made of, which the tool that makes one writes at its very end. */
const commitOf = (bytes: Uint8Array): string | null => {
	const said = new TextDecoder().decode(bytes.subarray(-40))
	return /^[0-9a-f]{40}$/u.test(said) ? said : null
}

export const makeSkillImportRoutes = Effect.fnUntraced(
	function* (board: Pick<Board, "bots" | "skills">) {
		const random = yield* SecureRandom.SecureRandom
		/** One folder, made a draft: its id and name, or why it is none. */
		const draft = (
			{ folder, about, files }: SkillFolder,
			bytes: Bytes,
			from: { readonly source: string; readonly origin: SkillOrigin | null },
			actor: Actor,
		): Effect.Effect<SkillsImported["skills"][number]> =>
			Effect.gen(function* () {
				const held = files.flatMap(({ path, at }) => {
					const file = bytes.get(at)
					return file === undefined ? [] : [{ path, file }]
				})
				const wrong = filesWrong(held.map(({ file }) => file))
				if (wrong !== undefined) {
					return yield* Effect.fail(wrong)
				}
				const main = bytes.get(about)
				// four bytes is the most one character takes
				if (main === undefined || main.size > SKILL_TEXT_MOST * 4) {
					return yield* Effect.fail("Its SKILL.md is too long.")
				}
				const text = textOf(yield* Effect.mapError(main.bytes, ({ why }) => why))
				const read = text === undefined ? { why: "Its SKILL.md is not text." } : wordsOfFile(text)
				if ("why" in read) {
					return yield* Effect.fail(read.why)
				}
				const kept = yield* Effect.forEach(held, ({ path, file }) =>
					Effect.gen(function* () {
						const whole = yield* Effect.mapError(file.bytes, ({ why }) => why)
						const words = textOf(whole)
						return {
							path,
							size: whole.length,
							digest: yield* sha256(whole),
							...(words === undefined
								? { encoding: "base64" as const, content: Base64.encode(whole) }
								: { encoding: "utf8" as const, content: words }),
						}
					}),
				)
				const id = `skill_${(yield* random.ulid).toLowerCase()}`
				const made = yield* Effect.mapError(
					asking(() =>
						board.skills.bring(
							{ id, ...read.words },
							{
								source: folder === "" ? from.source : `${from.source}, folder ${folder}`,
								origin: from.origin === null ? null : { ...from.origin, folder },
								files: kept,
							},
							actor,
							id,
						),
					),
					({ message }) => message,
				)
				return { _tag: "Drafted" as const, folder, id: made.id, name: made.name }
			}).pipe(
				Effect.catch((error) => Effect.succeed({ _tag: "Refused" as const, folder, why: error })),
			)

		/** Every skill in an archive, or the one asked for. */
		const drafts = (
			archive: Uint8Array,
			from: { readonly source: string; readonly address: string | null },
			where: { readonly within: string; readonly only?: string | undefined },
			actor: Actor,
		) =>
			Effect.gen(function* () {
				const bytes: Bytes = new Map(
					(yield* listZip(inHand(archive), () => true, undefined, false)).map(
						(file) => [file.path.replaceAll("\\", "/"), file] as const,
					),
				)
				const found = foldersIn([...bytes.keys()], where.within).filter(
					({ folder }) => where.only === undefined || folder === where.only,
				)
				if (found.length === 0) {
					return yield* new Answered({
						status: 400,
						message: "No folder there has a SKILL.md, the file that makes one a skill.",
					})
				}
				const commit = commitOf(archive)
				const origin = from.address === null ? null : { address: from.address, commit, folder: "" }
				const skills = yield* Effect.forEach(found.slice(0, IMPORT_MOST), (folder) =>
					draft(folder, bytes, { source: from.source, origin }, actor),
				)
				return { skills, more: found.length > IMPORT_MOST } satisfies SkillsImported
			}).pipe(Effect.catchTag("ZipError", ({ why }) => new Answered({ status: 400, message: why })))

		const asked = Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const actor = yield* memberCalling(board)
			if (
				Option.getOrElse(Headers.get(request.headers, "content-type"), () => "") ===
				"application/zip"
			) {
				const sent = yield* sentBytes(request, ARCHIVE_BYTES, {
					tooBig: TOO_BIG,
					unread: "That zip couldn't be read.",
				})
				return yield* drafts(sent, { source: "a zip", address: null }, { within: "" }, actor)
			}
			const { address, folder } = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(SkillImportAsked)),
				() => new Answered({ status: 400, message: "That isn't an address." }),
			)
			const archive = archiveOf(address)
			if (archive === undefined) {
				return yield* new Answered({
					status: 400,
					message: "Give the https address of a public repository, or of a zip.",
				})
			}
			const { bytes } = yield* Effect.mapError(
				bytesAt(archive.url, ARCHIVE_BYTES, "30 seconds"),
				({ why }) =>
					new Answered({
						status: 400,
						message: `That repository couldn't be read: ${why}. A private one can be sent as a zip.`,
					}),
			)
			return yield* drafts(
				bytes,
				{ source: address.trim(), address: address.trim() },
				{ within: archive.folder, only: folder },
				actor,
			)
		})

		return HttpRouter.add(
			"POST",
			SKILL_IMPORT_PATH,
			asked.pipe(
				Effect.map((found) => HttpServerResponse.jsonUnsafe(found)),
				Effect.catchTag("Answered", (refused) =>
					Effect.succeed(
						HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
					),
				),
				answeringFault("skills: an import failed", "kira couldn't read that."),
			),
		)
	},
	/** Answers the import's route, or None when the path is not it. */
	Effect.flatMap((routes) =>
		Effect.map(HttpRouter.toHttpEffect(routes), (router): Calls => orNotOurs(router)),
	),
)
