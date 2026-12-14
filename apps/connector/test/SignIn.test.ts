import { describe, expect, it } from "@effect/vitest"

import { doorOf, onDoor } from "../src/SignIn.ts"

describe("the door an address names", () => {
	it("is the origin of an https address", () => {
		expect(doorOf("https://kira-door-x.example.workers.dev/mcp")).toBe(
			"https://kira-door-x.example.workers.dev",
		)
	})

	it("is nothing over plain http, where a token would be sent unhidden", () => {
		for (const address of [
			"http://kira-door-x.example.workers.dev",
			"http://192.168.1.20:8787",
			"http://localhost.example.com:8787",
			"http://127.0.0.1.example.com",
		]) {
			expect(doorOf(address), address).toBeUndefined()
		}
	})

	it("is this machine itself over http, for local development", () => {
		expect(doorOf("http://localhost:8787")).toBe("http://localhost:8787")
		expect(doorOf("http://127.0.0.1:8787/x")).toBe("http://127.0.0.1:8787")
		expect(doorOf("http://[::1]:8787/mcp")).toBe("http://[::1]:8787")
	})

	it("is nothing for another kind of address, or for words that are not one", () => {
		expect(doorOf("ftp://example.com")).toBeUndefined()
		expect(doorOf("ws://localhost:8787")).toBeUndefined()
		expect(doorOf("not an address")).toBeUndefined()
	})
})

describe("an address the door's metadata names", () => {
	it("is the door's own when it is on the door's origin", () => {
		expect(onDoor("https://door.example", "https://door.example/token")).toBe(true)
		expect(onDoor("http://localhost:8787", "http://localhost:8787/token")).toBe(true)
	})

	it("is not the door's on another host", () => {
		expect(onDoor("https://door.example", "https://evil.example/token")).toBe(false)
	})

	it("is not the door's over another scheme or port", () => {
		expect(onDoor("https://door.example", "http://door.example/token")).toBe(false)
		expect(onDoor("http://localhost:8787", "http://localhost:9999/token")).toBe(false)
	})

	it("is not the door's when it is not a full address", () => {
		expect(onDoor("https://door.example", "/token")).toBe(false)
	})
})
