import { packView, readToMachine, readToPage, unpackView } from "@kira/wire/Machine"
import type { Size } from "@kira/wire/Machine"
import { assert, describe, it } from "@effect/vitest"
import { makeRelay } from "../src/Relay.ts"
import type { PageLine } from "../src/Relay.ts"

const KEYS = new TextEncoder().encode("ls\r")
const SIZE = JSON.stringify({ _tag: "size", cols: 80, rows: 24 })

const said = (line: { readonly heard: Array<string | Uint8Array> }) =>
	line.heard.flatMap((message) => (typeof message === "string" ? [readToPage(message)] : []))

/** The last bytes sent down the machine's line, with the view they name. */
const lastBytes = (sent: ReadonlyArray<string | Uint8Array>) => {
	const last = sent.at(-1)
	return typeof last === "string" || last === undefined ? undefined : unpackView(last)
}

/** A relay over lines that keep what they were sent. */
const setUp = (options: { readonly online: boolean } = { online: true }) => {
	const sent: Array<string | Uint8Array> = []
	let online = options.online
	let dropped: string | undefined
	const pages: Array<
		PageLine & { readonly heard: Array<string | Uint8Array>; closed: string | undefined }
	> = []
	const relay = makeRelay({
		machine: () =>
			online
				? {
						send: (message) => void sent.push(message),
						close: (reason) => {
							dropped = reason
						},
					}
				: undefined,
		pages: () => pages,
	})
	const page = (view: number, steer: boolean) => {
		let size: Size | null = null
		const heard: Array<string | Uint8Array> = []
		const line = {
			view,
			terminal: `t${view}`,
			steer,
			get size() {
				return size
			},
			heard,
			send: (message: string | Uint8Array) => void heard.push(message),
			resized: (next: Size) => {
				size = next
			},
			close: (reason: string) => {
				line.closed = reason
			},
			closed: undefined as string | undefined,
		}
		pages.push(line)
		relay.pageJoined(line)
		return line
	}
	const words = () =>
		sent.flatMap((message) => (typeof message === "string" ? [readToMachine(message)] : []))
	return {
		relay,
		page,
		sent,
		words,
		said,
		dropped: () => dropped,
		setOnline: (now: boolean) => {
			online = now
		},
	}
}

describe("the relay between a machine and its pages", () => {
	it("opens a view when its page says its size, and tells the page whether it may type", () => {
		const { relay, page, words, said } = setUp()
		const owner = page(1, true)
		assert.deepStrictEqual(said(owner), [{ _tag: "state", online: true, steer: true }])
		assert.deepStrictEqual(words(), [])
		relay.pageSaid(owner, SIZE)
		assert.deepStrictEqual(words(), [
			{ _tag: "open", view: 1, terminal: "t1", steer: true, cols: 80, rows: 24 },
		])
	})

	it("passes the owner's keys and resizes on", () => {
		const { relay, page, sent, words } = setUp()
		const owner = page(1, true)
		relay.pageSaid(owner, SIZE)
		relay.pageSaid(owner, KEYS)
		assert.deepStrictEqual(lastBytes(sent), { view: 1, bytes: KEYS })
		relay.pageSaid(owner, JSON.stringify({ _tag: "size", cols: 100, rows: 30 }))
		assert.deepStrictEqual(words().at(-1), { _tag: "resize", view: 1, cols: 100, rows: 30 })
	})

	it("never hears a page that only watches", () => {
		const { relay, page, sent, words, said } = setUp()
		const watcher = page(2, false)
		assert.deepStrictEqual(said(watcher), [{ _tag: "state", online: true, steer: false }])
		relay.pageSaid(watcher, SIZE)
		assert.deepStrictEqual(words(), [
			{ _tag: "open", view: 2, terminal: "t2", steer: false, cols: 80, rows: 24 },
		])
		const before = sent.length
		relay.pageSaid(watcher, KEYS)
		relay.pageSaid(watcher, JSON.stringify({ _tag: "size", cols: 100, rows: 30 }))
		assert.strictEqual(sent.length, before)
	})

	it("drops keys before the view is open, keys that are too long, and words it cannot read", () => {
		const { relay, page, sent } = setUp()
		const owner = page(1, true)
		relay.pageSaid(owner, KEYS)
		relay.pageSaid(owner, "not json")
		relay.pageSaid(owner, JSON.stringify({ _tag: "size", cols: 0, rows: 24 }))
		assert.strictEqual(sent.length, 0)
		relay.pageSaid(owner, SIZE)
		relay.pageSaid(owner, new Uint8Array(64 * 1024 + 1))
		assert.strictEqual(sent.length, 1)
	})

	it("sends a terminal's bytes to the one page whose view they name", () => {
		const { relay, page } = setUp()
		const one = page(1, true)
		const two = page(2, false)
		relay.machineSaid(packView(2, KEYS))
		assert.deepStrictEqual(
			one.heard.filter((message) => typeof message !== "string"),
			[],
		)
		assert.deepStrictEqual(
			two.heard.filter((message) => typeof message !== "string"),
			[KEYS],
		)
		// a view nobody holds, and a message too short to name one
		relay.machineSaid(packView(9, KEYS))
		relay.machineSaid(new Uint8Array([1, 2]))
	})

	it("tells a page its terminal's size, and ends its view when the machine says so", () => {
		const { relay, page, said } = setUp()
		const watcher = page(2, false)
		relay.machineSaid(JSON.stringify({ _tag: "sized", view: 2, cols: 120, rows: 40 }))
		relay.machineSaid(JSON.stringify({ _tag: "closed", view: 2, reason: "The terminal ended" }))
		assert.deepStrictEqual(said(watcher).slice(1), [
			{ _tag: "sized", cols: 120, rows: 40 },
			{ _tag: "ended", reason: "The terminal ended" },
		])
		assert.strictEqual(watcher.closed, "The terminal ended")
	})

	it("keeps pages while the machine is away, and opens their views again when it is back", () => {
		const { relay, page, words, said, setOnline } = setUp({ online: false })
		const owner = page(1, true)
		const idle = page(3, false)
		assert.deepStrictEqual(said(owner), [{ _tag: "state", online: false, steer: true }])
		relay.pageSaid(owner, SIZE)
		assert.deepStrictEqual(words(), [])
		setOnline(true)
		relay.machineJoined()
		assert.deepStrictEqual(words(), [
			{ _tag: "open", view: 1, terminal: "t1", steer: true, cols: 80, rows: 24 },
		])
		assert.deepStrictEqual(said(idle).at(-1), { _tag: "state", online: true, steer: false })
		setOnline(false)
		relay.machineLeft()
		assert.deepStrictEqual(said(owner).at(-1), { _tag: "state", online: false, steer: true })
	})

	it("closes a view when its page leaves, and pokes the machine when asked", () => {
		const { relay, page, words } = setUp()
		const owner = page(1, true)
		const unopened = page(2, true)
		relay.pageSaid(owner, SIZE)
		relay.pageLeft(owner)
		relay.pageLeft(unopened)
		relay.poke()
		assert.deepStrictEqual(words().slice(1), [{ _tag: "close", view: 1 }, { _tag: "poke" }])
	})

	it("drops every line when what let them open may no longer hold", () => {
		const { relay, page, dropped } = setUp()
		const owner = page(1, true)
		const watcher = page(2, false)
		relay.drop("Access changed")
		assert.deepStrictEqual(
			[owner.closed, watcher.closed, dropped()],
			["Access changed", "Access changed", "Access changed"],
		)
	})
})
