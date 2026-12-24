import type { Board } from "@kira/board/Board"
import type { NewFile } from "@kira/board/Files"
import * as Clock from "effect/Clock"
import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { askBoard } from "./Answered.ts"
import type { Answered } from "./Answered.ts"
import { recovering } from "./Recover.ts"
import { onScreen } from "./Callers.ts"

// What the workspace decides of a file's bytes: whether an upload is allowed and under which key
// it is kept, who may read one, and which bytes nothing points at any more. It never holds the
// bytes themselves. Its answers are plain values, so the server's Worker can ask it and carry the
// bytes to and from the bucket itself: a long transfer then holds up nothing else here.

/** An answer as it crosses to the Worker: what was asked for, or why not. */
export type Decided<A> =
	| { readonly ok: true; readonly value: A }
	| { readonly ok: false; readonly status: number; readonly message: string }

export const decided = <A, R>(
	work: Effect.Effect<A, Answered, R>,
): Effect.Effect<Decided<A>, never, R> =>
	Effect.match(work, {
		onSuccess: (value) => ({ ok: true, value }),
		onFailure: ({ status, message }) => ({ ok: false, status, message }),
	})

/** The workspace did not answer, or is from before it could be asked this. */
export class GateUnanswered extends Schema.TaggedError<
	GateUnanswered,
	{ readonly brand: unique symbol }
>()("GateUnanswered", { cause: Schema.Unknown }) {}

/** A file as the board shows it. */
type Shown = NonNullable<ReturnType<Board["files"]["get"]>>

/** What the file routes ask, each for the member calling. */
export interface FileGate<R> {
	/** A file this member may read, and its bytes' key. */
	readonly reading: (
		id: string,
		caller: string,
	) => Effect.Effect<Decided<{ readonly file: Shown; readonly blob: string }>, GateUnanswered, R>
	/** Takes a file that is about to be sent, with the key to keep its bytes under. */
	readonly writing: (
		file: typeof NewFile.Encoded,
		blob: string,
		caller: string,
	) => Effect.Effect<Decided<{ readonly key: string }>, GateUnanswered, R>
	/** Its bytes arrived whole, or they did not and it is forgotten. */
	readonly arrived: (id: string, whole: boolean) => Effect.Effect<Shown | null, GateUnanswered, R>
}

export const makeFileGate = <E, R>(
	board: Board,
	/** deletes the bytes under these keys */
	erase: (keys: Array<string>) => Effect.Effect<void, E, R>,
) => {
	/** The member calling: the gate named them, and the board knows them. */
	const admitted = (caller: string) =>
		Effect.flatMap(Clock.currentTimeMillis, (at) => askBoard(() => onScreen(board, caller, at)))

	/** Deletes the bytes nothing points at any more. Runs behind an upload and after a purge. */
	const sweep = Effect.gen(function* () {
		const gone = board.files.sweep(yield* Clock.currentTimeMillis)
		if (gone.length > 0) {
			yield* erase([...gone])
			// forgotten only now: a delete that failed leaves the keys for the next sweep
			board.files.swept(gone)
		}
	}).pipe(recovering("files: bytes nothing points at could not be deleted", undefined, "Warn"))

	return {
		sweep,
		reading: (id: string, caller: string) =>
			decided(
				Effect.flatMap(admitted(caller), (actor) => askBoard(() => board.files.bytesOf(id, actor))),
			),
		writing: (file: typeof NewFile.Encoded, blob: string, caller: string) =>
			decided(
				Effect.flatMap(admitted(caller), (actor) =>
					askBoard(() => {
						board.people.needs("member", actor)
						return { key: board.files.begin(file, `files/${blob}`, actor) }
					}),
				),
			),
		arrived: (id: string, whole: boolean) =>
			Effect.gen(function* () {
				if (!whole) {
					board.files.abandon(id)
				}
				yield* sweep
				return board.files.get(id) ?? null
			}),
	}
}
