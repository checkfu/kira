// Who is here. A page says, on the socket it already holds, which record it has open; the
// others with the same record open are told who is there with them. Nothing here is kept: a
// seat lives on its socket and goes with it. It is never a row, a line of history or a part of
// a backup, and it carries who and where only, never a word of what anyone wrote.

/** A page's seat: who the gate said it is, and the record it has open. */
export interface Seat {
	readonly person: string
	readonly here: string | null
}

/** One open page's socket, as the room uses it. */
export interface Sitter {
	readonly seat: Seat
	/** Keeps the seat on the socket itself. */
	readonly sit: (seat: Seat) => void
	readonly send: (text: string) => void
}

/** The longest message a page may send here; a longer one is dropped unread. */
export const SAID_LIMIT = 200
/** A record's id: its kind, then 32 hex digits. The room knows no more of what it names. */
const ID = /^[a-z]+_[0-9a-f]{32}$/u

/** What a page said, when it is where it is now: `{"here": id}` or `{"here": null}`. */
export const saidOf = (
	data: string | ArrayBuffer,
): { readonly here: string | null } | undefined => {
	if (typeof data !== "string" || data.length > SAID_LIMIT) {
		return undefined
	}
	let said: unknown
	try {
		said = JSON.parse(data)
	} catch {
		return undefined
	}
	if (typeof said !== "object" || said === null || !("here" in said)) {
		return undefined
	}
	const here = said.here
	return here === null
		? { here: null }
		: typeof here === "string" && ID.test(here)
			? { here }
			: undefined
}

/** What the pages on a record are told: the record, and each person there once. */
export const toldOf = (here: string, people: ReadonlyArray<string>): string =>
	JSON.stringify({ here, people: [...new Set(people)].toSorted() })

/**
 * The room of one workspace: `sitters` are its open pages' sockets, and `mayRead` says whether
 * a person may open a record (so nobody is seated on, or told of, one they cannot read).
 */
export const makeRoom = (io: {
	readonly sitters: () => ReadonlyArray<Sitter>
	readonly mayRead: (person: string, id: string) => boolean
}) => {
	/** Tells everyone on a record who is on it now, leaving out a socket that is closing. */
	const announce = (here: string, leaving?: Sitter) => {
		const there = io.sitters().filter((each) => each !== leaving && each.seat.here === here)
		const told = toldOf(
			here,
			there.map((each) => each.seat.person),
		)
		for (const each of there) {
			try {
				each.send(told)
			} catch {
				// a page that has gone is told nothing
			}
		}
	}
	return {
		/** A page said something: where it is now, or nothing the room reads. */
		said: (sitter: Sitter, data: string | ArrayBuffer): void => {
			const said = saidOf(data)
			if (said === undefined) {
				return
			}
			const was = sitter.seat.here
			const now = said.here !== null && io.mayRead(sitter.seat.person, said.here) ? said.here : null
			if (now === was) {
				// said again (a page that connected anew): it is told who is there
				if (now !== null) {
					sitter.send(
						toldOf(
							now,
							io
								.sitters()
								.filter((each) => each.seat.here === now)
								.map((each) => each.seat.person),
						),
					)
				}
				return
			}
			sitter.sit({ person: sitter.seat.person, here: now })
			if (was !== null) {
				announce(was)
			}
			if (now !== null) {
				announce(now)
			}
		},
		/** A page's socket closed: the others on its record are told it is gone. */
		left: (sitter: Sitter): void => {
			if (sitter.seat.here !== null) {
				announce(sitter.seat.here, sitter)
			}
		},
	}
}
