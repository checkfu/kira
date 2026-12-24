import type { InFront } from "@kira/board/Push"
import { POINTS_A_SECOND, SAID_LIMIT } from "@kira/board/LiveLine"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
// Who is here. A page says, on the socket it already holds, which record it has open; the
// others with the same record open are told who is there with them. Nothing here is kept: a
// seat lives on its socket and goes with it. It is never a row, a line of history or a part of
// a backup, and it carries who and where only, never a word of what anyone wrote.
//
// A page may also say where on the record it points (a caret, a pointer). The room does not
// read that: it is a small value passed on to the others there as it came, and forgotten.

/** A page's seat: who the gate said it is, and the record it has open. */
export const Seat = Schema.Struct({
	person: Schema.String,
	here: Schema.NullOr(Schema.String),
	/** A small number that tells this socket from the person's other tabs. */
	tab: Schema.Finite,
	/** the path its page has in front of its person; none while it is behind another, or hidden */
	front: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type Seat = typeof Seat.Type
/** A seat as a socket kept it, if what it kept is one. */
export const decodeSeat = Schema.decodeUnknownOption(Seat)

/** One open page's socket, as the room uses it. */
export interface Sitter {
	readonly seat: Seat
	/** Keeps the seat on the socket itself. */
	readonly sit: (seat: Seat) => void
	readonly send: (text: string) => void
	/** Ends the socket: its page is no longer let in. */
	readonly close: () => void
}

/**
 * A record's id: its kind, then its own letters and digits. A page makes 32 hex digits; what a bot
 * makes has an id of the door's (26 letters and digits, and after them which of a list it was).
 * The room knows no more of what it names: `mayRead` says whether there is one to open.
 *
 * SEEN: with the page's kind alone taken, nobody was ever here on a doc or a design a bot had made,
 * so it showed no one's pointer, and a bot could not be shown a picture of its own drawing.
 */
const ID = /^[a-z]+_[0-9a-z_]{1,190}$/u

/** A number no seat here has: the smallest free one, from 1. */
export const freeTab = (taken: ReadonlyArray<number>): number => {
	const held = new Set(taken)
	let tab = 1
	while (held.has(tab)) {
		tab += 1
	}
	return tab
}

/** One thing at a time, and nothing beside it: where a page is now (an id, or nowhere), where it points, or what it has in front. */
const Said = Schema.Union([
	Schema.Struct({ here: Schema.NullOr(Schema.String.check(Schema.isPattern(ID))) }),
	Schema.Struct({ at: Schema.Unknown }),
	Schema.Struct({ front: Schema.NullOr(Schema.String.check(Schema.isMaxLength(300))) }),
])
/** Compiled once: this reads every word every page says. */
const decodeSaid = Schema.decodeUnknownOption(Schema.fromJsonString(Said), {
	onExcessProperty: "error",
})

/**
 * What a page said: where it is now (`{"here": id}` or `{"here": null}`), or where it points
 * (`{"at": value}`, the value its own business), or the path its person has in front of them
 * (`{"front": path}`, or null once it is behind another). Anything else is nothing.
 */
export const saidOf = (
	data: string | ArrayBuffer,
):
	| { readonly here: string | null }
	| { readonly at: string }
	| { readonly front: string | null }
	| undefined => {
	if (typeof data !== "string" || data.length > SAID_LIMIT) {
		return undefined
	}
	const said = decodeSaid(data)
	if (Option.isNone(said)) {
		return undefined
	}
	// written out again from what was read: the room passes on a value, never a page's own text
	return "at" in said.value ? { at: JSON.stringify(said.value.at) } : said.value
}

/**
 * What the pages on a thread's home are sent when a message there is saved: the home, and that
 * its thread changed. No words of the message: the pages read their thread again at once.
 */
const nudgeOf = (here: string): string => JSON.stringify({ here, thread: here })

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
	/** Whether this person was removed from the workspace: their pages are let in no longer. */
	readonly removed: (person: string) => boolean
	/** The time now, in milliseconds: what a socket's points are counted against. */
	readonly now: () => number
}) => {
	/** Each socket's points this second, by tab: memory only, and nothing if it is lost. */
	const counts = new Map<number, { readonly since: number; readonly sent: number }>()
	/** Passes a sitter's point (or its going, `null`) to the others on its record. */
	const point = (from: Sitter, here: string, at: string) => {
		const told = `{"here":${JSON.stringify(here)},"from":${JSON.stringify(from.seat.person)},"tab":${from.seat.tab},"at":${at}}`
		for (const each of io.sitters()) {
			if (each.seat.here === here && each.seat.tab !== from.seat.tab) {
				try {
					each.send(told)
				} catch {
					// a page that has gone is told nothing
				}
			}
		}
	}
	/** Tells everyone on a record who is on it now, leaving out a socket that is closing. */
	const announce = (here: string, leaving?: Sitter) => {
		// by its tab: a sitter is made anew each time the sockets are read, so it is never the same object
		const there = io
			.sitters()
			.filter((each) => each.seat.tab !== leaving?.seat.tab && each.seat.here === here)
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
	/** A socket is going: the others on its record are told it is gone. */
	const leave = (sitter: Sitter) => {
		counts.delete(sitter.seat.tab)
		if (sitter.seat.here !== null) {
			point(sitter, sitter.seat.here, "null")
			announce(sitter.seat.here, sitter)
		}
	}
	return {
		/** What a person has in front of them now, on each of their pages. */
		inFront: (person: string): ReadonlyArray<InFront> =>
			io
				.sitters()
				.flatMap(({ seat }) =>
					seat.person === person && typeof seat.front === "string"
						? [{ path: seat.front, here: seat.here }]
						: [],
				),
		/**
		 * The board changed, or someone was let go: a removed person's pages are closed.
		 * Otherwise: anyone seated on a record they may no longer read (removed from the
		 * workspace, or the record put away) loses the seat. Their own page is told nobody is
		 * there, and those left are told who is.
		 */
		checked: (): void => {
			for (const sitter of io.sitters()) {
				if (io.removed(sitter.seat.person)) {
					// removed: every page of theirs goes, and those left on its record are told
					leave(sitter)
					try {
						sitter.close()
					} catch {
						// already closed
					}
					continue
				}
				const here = sitter.seat.here
				if (here === null || io.mayRead(sitter.seat.person, here)) {
					continue
				}
				sitter.sit({ ...sitter.seat, here: null })
				try {
					sitter.send(toldOf(here, []))
				} catch {
					// a page that has gone is told nothing
				}
				point(sitter, here, "null")
				announce(here)
			}
		},
		/** A page said something: where it is now, or nothing the room reads. */
		said: (sitter: Sitter, data: string | ArrayBuffer): void => {
			const said = saidOf(data)
			if (said === undefined) {
				return
			}
			if ("front" in said) {
				sitter.sit({ ...sitter.seat, front: said.front })
				return
			}
			if ("at" in said) {
				const here = sitter.seat.here
				if (here === null) {
					return
				}
				const now = io.now()
				const count = counts.get(sitter.seat.tab)
				if (count !== undefined && now - count.since < 1000) {
					if (count.sent >= POINTS_A_SECOND) {
						return
					}
					counts.set(sitter.seat.tab, { since: count.since, sent: count.sent + 1 })
				} else {
					counts.set(sitter.seat.tab, { since: now, sent: 1 })
				}
				point(sitter, here, said.at)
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
			sitter.sit({ ...sitter.seat, here: now })
			if (was !== null) {
				// where it pointed there is gone with it
				point(sitter, was, "null")
				announce(was)
			}
			if (now !== null) {
				announce(now)
			}
		},
		/** Whether anyone has the record open. */
		isOpen: (here: string): boolean => io.sitters().some((each) => each.seat.here === here),
		/**
		 * Asks one page on a record for something only a page can do: sends it `said`, and answers
		 * its seat. A page in `passed` was asked already. None there to ask answers undefined.
		 */
		ask: (here: string, said: string, passed: ReadonlySet<number>): Seat | undefined => {
			for (const each of io.sitters()) {
				if (
					each.seat.here !== here ||
					passed.has(each.seat.tab) ||
					!io.mayRead(each.seat.person, here)
				) {
					continue
				}
				try {
					each.send(said)
					return each.seat
				} catch {
					// a page that has gone is not asked: the next one is
				}
			}
			return undefined
		},
		/** Says something to every page on a record that may read it. */
		tell: (here: string, said: string): void => {
			for (const each of io.sitters()) {
				if (each.seat.here === here && io.mayRead(each.seat.person, here)) {
					try {
						each.send(said)
					} catch {
						// a page that has gone is told nothing
					}
				}
			}
		},
		/** A page's socket closed: the others on its record are told it is gone. */
		left: (sitter: Sitter): void => leave(sitter),
		/**
		 * A message in a home's thread was saved (posted, edited, retracted or restored): each page
		 * seated there that may still read it is nudged now, before the pulse's paced reading.
		 */
		nudge: (here: string): void => {
			const told = nudgeOf(here)
			for (const each of io.sitters()) {
				if (each.seat.here === here && io.mayRead(each.seat.person, here)) {
					try {
						each.send(told)
					} catch {
						// a page that has gone is told nothing
					}
				}
			}
		},
	}
}
