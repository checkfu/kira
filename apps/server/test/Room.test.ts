import { assert, describe, it } from "vitest"
import { makeRoom, SAID_LIMIT, saidOf, toldOf } from "../src/Room.ts"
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
	const room = makeRoom({
		sitters: () => sitters,
		// Cy cannot read the secret doc; everyone reads the rest
		mayRead: (person, id) => !(person === CY && id === SECRET),
	})
	const join = (person: string) => {
		let seat: Seat = { person, here: null }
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
			heard,
		}
		sitters.push(sitter)
		return sitter
	}
	const close = (sitter: Sitter) => {
		room.left(sitter)
		sitters.splice(sitters.indexOf(sitter), 1)
	}
	return { room, join, close, sitters }
}

describe("who is here", () => {
	it("reads only where a page is: a record's id or nowhere, in a short message", () => {
		assert.deepStrictEqual(saidOf(JSON.stringify({ here: DOC })), { here: DOC })
		assert.deepStrictEqual(saidOf(JSON.stringify({ here: null })), { here: null })
		for (const stray of [
			"12",
			"not json",
			JSON.stringify({}),
			JSON.stringify({ here: 7 }),
			JSON.stringify({ here: "doc_short" }),
			JSON.stringify({ here: `${DOC}'; DROP` }),
			JSON.stringify({ here: DOC, pad: "x".repeat(SAID_LIMIT) }),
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
})
