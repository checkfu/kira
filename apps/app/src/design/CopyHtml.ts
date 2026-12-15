import { Effect, Schema } from "effect"
import { Base64 } from "effect/encoding"
import { HttpClient } from "effect/http"
import { AppCommand } from "../AppCommand.ts"
import { CopySettled } from "../Clipboard.ts"

// A layer's HTML, copied to be pasted somewhere else. It must stand alone there: a stored picture
// or font is addressed by a path only this site answers, so each goes inside the HTML as a data
// address while it fits, and by its whole address when it does not. Never by a bare path.

/** The most one file may weigh to go inside the HTML. */
export const CAP_EACH = 1_500_000
/** The most all of them together may. */
export const CAP_ALL = 5_000_000

const STORED = /\/api\/files\/[\w-]+/gu

/** The stored files a piece of HTML shows, each once, in the order met. */
export const storedIn = (html: string): ReadonlyArray<string> => [...new Set(html.match(STORED))]

/** Which of the files go inside the HTML: each within its cap, all within theirs, first come first. */
export const inside = (
	files: ReadonlyArray<{ readonly path: string; readonly size: number | null }>,
): ReadonlyArray<string> => {
	const taken: Array<string> = []
	let room = CAP_ALL
	for (const { path, size } of files) {
		if (size !== null && size <= CAP_EACH && size <= room) {
			taken.push(path)
			room -= size
		}
	}
	return taken
}

/** The HTML with each stored file inside it, or at its whole address under `origin`. */
export const standalone = (
	html: string,
	origin: string,
	held: ReadonlyMap<string, string>,
): string => html.replaceAll(STORED, (path) => held.get(path) ?? `${origin}${path}`)

/** What the toast says once copied, with `left` files not inside the HTML. */
export const copiedTitle = (left: number): string =>
	left === 0
		? "Copied HTML"
		: `Copied HTML. ${left} ${left === 1 ? "file is" : "files are"} linked, not inside it: too large, or not read`

/** How many bytes an answer says its file weighs, before any is read; null when it does not say. */
export const declared = (headers: Readonly<Record<string, string | undefined>>): number | null => {
	const said = headers["content-length"] ?? ""
	return /^\d+$/u.test(said) ? Number(said) : null
}

/**
 * A stored file as the browser holds it: its kind and bytes; null when it could not be read, or
 * when its answer says it weighs more than one file may: its bytes are then not read at all.
 */
const read = (http: HttpClient.HttpClient, path: string) =>
	http.get(path).pipe(
		Effect.flatMap((answer) =>
			answer.status === 200 && (declared(answer.headers) ?? 0) <= CAP_EACH
				? Effect.map(answer.arrayBuffer, (bytes) => ({
						kind: answer.headers["content-type"] ?? "application/octet-stream",
						bytes: new Uint8Array(bytes),
					}))
				: Effect.succeed(null),
		),
		Effect.orElseSucceed(() => null),
	)

/** Copies a layer's HTML so it stands alone where it is pasted, and says how it went. */
export class CopyHtml extends AppCommand.Service<CopyHtml>()("kira/design/CopyHtml", {
	args: { html: Schema.String },
	success: CopySettled,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			return ({ html }) =>
				Effect.gen(function* () {
					const paths = storedIn(html)
					const files = yield* Effect.forEach(paths, (path) => read(http, path), { concurrency: 4 })
					const fits = new Set(
						inside(paths.map((path, at) => ({ path, size: files[at]?.bytes.length ?? null }))),
					)
					const held = new Map(
						paths.flatMap((path, at) => {
							const file = files[at]
							return file === null || file === undefined || !fits.has(path)
								? []
								: [[path, `data:${file.kind};base64,${Base64.encode(file.bytes)}`] as const]
						}),
					)
					const text = standalone(html, location.origin, held)
					return yield* Effect.tryPromise({
						try: () => navigator.clipboard.writeText(text),
						catch: () => "clipboard refused" as const,
					}).pipe(
						Effect.match({
							onSuccess: () =>
								CopySettled.make({ title: copiedTitle(paths.length - held.size), copied: true }),
							onFailure: () =>
								CopySettled.make({ title: "Couldn't copy to the clipboard", copied: false }),
						}),
					)
				})
		}),
	)
}
