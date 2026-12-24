import { assert, describe, it } from "vitest"
import { POINTS_A_SECOND, SAID_LIMIT } from "@kira/board/LiveLine"
import { freeTab, makeRoom, saidOf, toldOf } from "../src/Room.ts"
import type { Seat, Sitter } from "../src/Room.ts"

// Who is here, on the sockets open pages already hold. Nothing of it is kept anywhere.

const DOC = `doc_${"a".repeat(32)}`
const OTHER = `doc_${"b".repeat(32)}`
const SECRET = `doc_${"c".repeat(32)}`
const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"

/** What a page says: where it is. */
const at = (here: string | null) => JSON.stringify({ here })

/** A workspace's sockets, each a seat and what it was sent. */
const workspace = () => {
	const sitters: Array<Sitter> = []
	const clock = { at: 0 }
	/** people who may read nothing any more */
	const barred = new Set<string>()
	/** people removed from the workspace */
	const removed = new Set<string>()
	/** the tabs whose sockets the room closed */
	const closed: Array<number> = []
	const room = makeRoom({
		// as the workspace does it: each reading of the sockets makes its sitters anew, so the room
		// can never tell one from another by being the same object
		sitters: () =>
			sitters.map((each) => ({
				get seat() {
					return each.seat
				},
				sit: each.sit,
				send: each.send,
				close: each.close,
			})),
		// Cy cannot read the secret doc; everyone reads the rest
		mayRead: (person, id) => !(person === CY && id === SECRET) && !barred.has(person),
		removed: (person) => removed.has(person),
		now: () => clock.at,
	})
	const join = (person: string) => {
		let seat: Seat = {
			person,
			here: null,
			tab: freeTab(sitters.map((each) => each.seat.tab)),
		}
		const heard: Array<string> = []
		const sitter = {
			get seat() {
				return seat
			},
			sit: (next: Seat) => {
				seat = next
			},
			send: (text: string) => {
				heard.push(text)
			},
			close: () => {
				closed.push(seat.tab)
			},
			heard,
		}
		sitters.push(sitter)
		return sitter
	}
	const close = (sitter: Sitter) => {
		room.left(sitter)
		sitters.splice(sitters.indexOf(sitter), 1)
	}
	return { room, join, close, sitters, clock, barred, removed, closed }
}

describe("who is here", () => {
	it("reads only where a page is: a record's id or nowhere, in a short message", () => {
		assert.deepStrictEqual(saidOf(JSON.stringify({ here: DOC })), { here: DOC })
		// what a bot makes has an id of the door's: one alone, one of a list, one a person said yes to
		for (const made of [
			"doc_01m9wmngx24e6k5wjszc66092m",
			"doc_01m9wmngx24e6k5wjszc66092m_2",
			"doc_for_approval_01m9wmngx24e6k5wjszc66092m_0",
		]) {
			assert.deepStrictEqual(saidOf(JSON.stringify({ here: made })), { here: made })
		}
		assert.deepStrictEqual(saidOf(JSON.stringify({ here: null })), { here: null })
		for (const stray of [
			"12",
			"not json",
			JSON.stringify({}),
			JSON.stringify({ here: 7 }),
			JSON.stringify({ here: "doc" }),
			JSON.stringify({ here: "doc_" }),
			JSON.stringify({ here: `doc_${"a".repeat(191)}` }),
			JSON.stringify({ here: `${DOC}'; DROP` }),
			JSON.stringify({ here: DOC, pad: "x".repeat(SAID_LIMIT) }),
			JSON.stringify({ at: 1, here: DOC }),
		]) {
			assert.isUndefined(saidOf(stray), stray)
		}
		assert.isUndefined(saidOf(new ArrayBuffer(4)))
	})

	it("tells everyone on a record who is on it, each person once, and nothing else", () => {
		const { room, join } = workspace()
		const ada = join(ADA)
		const ben = join(BEN)
		const adaAgain = join(ADA)
		room.said(ada, at(DOC))
		assert.deepStrictEqual(ada.heard, [toldOf(DOC, [ADA])])
		room.said(ben, at(DOC))
		room.said(adaAgain, at(DOC))
		// two tabs of one person are one person there
		assert.strictEqual(ben.heard.at(-1), JSON.stringify({ here: DOC, people: [ADA, BEN] }))
		// what is sent holds the record and the people: no name, no words, no position
		assert.deepStrictEqual(Object.keys(JSON.parse(ben.heard.at(-1) ?? "{}")), ["here", "people"])
	})

	it("a page that moves or closes is gone for the others, and hears no more of where it was", () => {
		const { room, join, close } = workspace()
		const ada = join(ADA)
		const ben = join(BEN)
		room.said(ada, at(DOC))
		room.said(ben, at(DOC))
		room.said(ben, at(OTHER))
		assert.strictEqual(ada.heard.at(-1), toldOf(DOC, [ADA]))
		assert.strictEqual(ben.heard.at(-1), toldOf(OTHER, [BEN]))
		const heard = ben.heard.length
		close(ada)
		// Ben is elsewhere: Ada's leaving is not his to hear
		assert.strictEqual(ben.heard.length, heard)
		const cy = join(CY)
		room.said(cy, at(OTHER))
		close(ben)
		assert.strictEqual(cy.heard.at(-1), toldOf(OTHER, [CY]))
		// leaving for nowhere tells whoever is left
		const dee = join(ADA)
		room.said(dee, at(OTHER))
		room.said(cy, at(null))
		assert.strictEqual(dee.heard.at(-1), toldOf(OTHER, [ADA]))
		assert.strictEqual(cy.seat.here, null)
	})

	it("seats nobody on a record they cannot read, and tells them nothing of it", () => {
		const { room, join } = workspace()
		const ada = join(ADA)
		const cy = join(CY)
		room.said(ada, at(SECRET))
		room.said(cy, at(SECRET))
		assert.strictEqual(cy.seat.here, null)
		assert.deepStrictEqual(cy.heard, [])
		assert.strictEqual(ada.heard.at(-1), toldOf(SECRET, [ADA]))
	})

	it("knows what a person has in front of them, on their own pages alone, until a page is behind", () => {
		const { room, join } = workspace()
		const ada = join(ADA)
		join(BEN)
		assert.deepStrictEqual(room.inFront(ADA), [])
		room.said(ada, JSON.stringify({ front: "/inbox/approval/appr_1" }))
		room.said(ada, at(DOC))
		assert.deepStrictEqual(room.inFront(ADA), [{ path: "/inbox/approval/appr_1", here: DOC }])
		assert.deepStrictEqual(room.inFront(BEN), [])
		room.said(ada, JSON.stringify({ front: null }))
		assert.deepStrictEqual(room.inFront(ADA), [])
		assert.isUndefined(saidOf(JSON.stringify({ front: `/${"x".repeat(300)}` })))
	})

	it("a page that says where it is again is told who is there; a stray message moves nobody", () => {
		const { room, join } = workspace()
		const ada = join(ADA)
		const ben = join(BEN)
		room.said(ada, at(DOC))
		room.said(ben, at(DOC))
		const before = ben.heard.length
		room.said(ada, at(DOC))
		assert.strictEqual(ada.heard.at(-1), toldOf(DOC, [ADA, BEN]))
		assert.strictEqual(ben.heard.length, before)
		room.said(ada, "12")
		room.said(ada, JSON.stringify({ here: "nonsense" }))
		assert.strictEqual(ada.seat.here, DOC)
	})

	it("one workspace never hears another's, and a seat is nowhere but on its socket", () => {
		const first = workspace()
		const second = workspace()
		const ada = first.join(ADA)
		const ben = second.join(BEN)
		first.room.said(ada, at(DOC))
		second.room.said(ben, at(DOC))
		assert.deepStrictEqual(ada.heard, [toldOf(DOC, [ADA])])
		assert.deepStrictEqual(ben.heard, [toldOf(DOC, [BEN])])
		// the room holds nothing of its own: with its sockets gone, nobody is anywhere
		first.close(ada)
		assert.deepStrictEqual(first.sitters, [])
		const later = first.join(CY)
		first.room.said(later, at(DOC))
		assert.deepStrictEqual(later.heard, [toldOf(DOC, [CY])])
	})

	it("passes a point to the others on the record as it came, with who and which tab, and keeps nothing", () => {
		const { room, join, close } = workspace()
		const ada = join(ADA)
		const adaToo = join(ADA)
		const ben = join(BEN)
		const cy = join(CY)
		for (const each of [ada, adaToo, ben]) {
			room.said(each, at(DOC))
		}
		room.said(cy, at(OTHER))
		const before = [ada, adaToo, ben, cy].map((each) => each.heard.length)
		const value = { item: "i1", offset: 4, any: ["shape", { the: "page" }, null] }
		room.said(ada, JSON.stringify({ at: value }))
		// not to the one who sent it, not to another record; her other tab is another cursor
		assert.deepStrictEqual(
			[ada, adaToo, ben, cy].map((each, i) => each.heard.length - (before[i] ?? 0)),
			[0, 1, 1, 0],
		)
		assert.deepStrictEqual(JSON.parse(ben.heard.at(-1) ?? ""), {
			here: DOC,
			from: ADA,
			tab: ada.seat.tab,
			at: value,
		})
		assert.notStrictEqual(ada.seat.tab, adaToo.seat.tab)
		// a page can put nothing beside its point: who it is from is the room's word
		const heard = ben.heard.length
		room.said(ada, JSON.stringify({ at: 1, from: BEN }))
		room.said(ada, `{"at":1,"from":"${BEN}"}`)
		assert.strictEqual(ben.heard.length, heard)
		// someone seated nowhere points at nothing
		const dee = join(BEN)
		room.said(dee, JSON.stringify({ at: 1 }))
		assert.strictEqual(ada.heard.length, before[0])
		// a later joiner hears no point until the next one: none was kept
		room.said(dee, at(DOC))
		assert.isFalse(dee.heard.some((text) => text.includes('"at"')))
		// leaving, or closing, takes the point away for the others
		room.said(ada, at(null))
		assert.isTrue(
			ben.heard.includes(`{"here":"${DOC}","from":"${ADA}","tab":${ada.seat.tab},"at":null}`),
		)
		close(adaToo)
		assert.isTrue(
			ben.heard.includes(`{"here":"${DOC}","from":"${ADA}","tab":${adaToo.seat.tab},"at":null}`),
		)
	})

	it("takes thirty points a second from a socket and drops the rest; a long one is dropped unread", () => {
		const { room, join, clock } = workspace()
		const ada = join(ADA)
		const ben = join(BEN)
		room.said(ada, at(DOC))
		room.said(ben, at(DOC))
		const before = ben.heard.length
		for (let i = 0; i < POINTS_A_SECOND + 20; i++) {
			room.said(ada, JSON.stringify({ at: i }))
		}
		assert.strictEqual(ben.heard.length - before, POINTS_A_SECOND)
		clock.at += 1000
		room.said(ada, JSON.stringify({ at: "again" }))
		assert.strictEqual(ben.heard.length - before, POINTS_A_SECOND + 1)
		room.said(ada, JSON.stringify({ at: "x".repeat(SAID_LIMIT) }))
		assert.strictEqual(ben.heard.length - before, POINTS_A_SECOND + 1)
		// Ben's own budget is his own
		const mine = ada.heard.length
		room.said(ben, JSON.stringify({ at: 1 }))
		assert.strictEqual(ada.heard.length - mine, 1)
	})

	it("unseats someone who may no longer read the record when the board changes, and tells both sides", () => {
		const { room, join, barred } = workspace()
		const ada = join(ADA)
		const ben = join(BEN)
		room.said(ada, at(DOC))
		room.said(ben, at(DOC))
		room.said(ben, JSON.stringify({ at: 1 }))
		// nothing changed for anyone: nobody is told again
		const before = [ada.heard.length, ben.heard.length]
		room.checked()
		assert.deepStrictEqual([ada.heard.length, ben.heard.length], before)
		barred.add(BEN)
		room.checked()
		assert.strictEqual(ben.seat.here, null)
		assert.strictEqual(ben.heard.at(-1), toldOf(DOC, []))
		// those left lose his caret and hear who is there now
		assert.deepStrictEqual(ada.heard.slice(-2), [
			`{"here":"${DOC}","from":"${BEN}","tab":${ben.seat.tab},"at":null}`,
			toldOf(DOC, [ADA]),
		])
		// and he hears nothing more of the record
		const heard = ben.heard.length
		room.said(ada, JSON.stringify({ at: 2 }))
		room.said(ben, at(DOC))
		assert.strictEqual(ben.heard.length, heard)
	})

	it("leaves a page that closed out of who is told and who is listed", () => {
		const { room, join, close } = workspace()
		const ada = join(ADA)
		const ben = join(BEN)
		room.said(ada, at(DOC))
		room.said(ben, at(DOC))
		const heard = ben.heard.length
		close(ben)
		assert.strictEqual(ada.heard.at(-1), toldOf(DOC, [ADA]))
		assert.strictEqual(ben.heard.length, heard)
	})

	it("closes every page of someone removed, and tells those left on the record", () => {
		const { room, join, removed, closed } = workspace()
		const ada = join(ADA)
		const ben = join(BEN)
		const benElsewhere = join(BEN)
		room.said(ada, at(DOC))
		room.said(ben, at(DOC))
		ada.heard.length = 0
		removed.add(BEN)
		room.checked()
		assert.deepStrictEqual(closed, [ben.seat.tab, benElsewhere.seat.tab])
		assert.deepStrictEqual(ada.heard.at(-1), toldOf(DOC, [ADA]))
	})
})

describe("a message saved in a thread", () => {
	it("nudges every page seated on its home at once, with no words of it, and no page anywhere else", () => {
		const { room, join } = workspace()
		const ada = join(ADA)
		const ben = join(BEN)
		const cy = join(CY)
		const nowhere = join(BEN)
		room.said(ada, at(DOC))
		room.said(ben, at(DOC))
		room.said(cy, at(OTHER))
		const before = {
			ada: ada.heard.length,
			ben: ben.heard.length,
			cy: cy.heard.length,
			nowhere: nowhere.heard.length,
		}
		room.nudge(DOC)
		assert.deepStrictEqual(ada.heard.slice(before.ada), [
			JSON.stringify({ here: DOC, thread: DOC }),
		])
		assert.deepStrictEqual(ben.heard.slice(before.ben), [
			JSON.stringify({ here: DOC, thread: DOC }),
		])
		assert.strictEqual(cy.heard.length, before.cy)
		assert.strictEqual(nowhere.heard.length, before.nowhere)
		assert.deepStrictEqual(JSON.parse(ada.heard.at(-1) ?? ""), { here: DOC, thread: DOC })
	})

	it("nudges nobody who may no longer read the home, though still seated", () => {
		const { room, join, barred } = workspace()
		const ada = join(ADA)
		room.said(ada, at(DOC))
		const before = ada.heard.length
		barred.add(ADA)
		room.nudge(DOC)
		assert.strictEqual(ada.heard.length, before)
	})

	it("what a bot does to a record is said to the pages on it that may read it, and no others", () => {
		const { room, join } = workspace()
		const [ada, cy, ben] = [join(ADA), join(CY), join(BEN)]
		for (const [page, here] of [
			[ada, SECRET],
			[cy, SECRET],
			[ben, OTHER],
		] as const) {
			room.said(page, at(here))
		}
		room.tell(SECRET, "worked")
		assert.deepStrictEqual(
			[ada, cy, ben].map((page) => page.heard.includes("worked")),
			[true, false, false],
		)
	})
})
