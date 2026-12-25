import { readdirSync, readFileSync } from "node:fs"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { HttpServerRequest, fromWeb } from "effect/http/HttpServerRequest"
import * as Option from "effect/Option"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { listedRole, ROUTE_ROLES, roleLacking, routeRole } from "../src/RouteRoles.ts"

// The table of roles is held to the routes there are, read from the code that makes them: a route
// added without a row fails here, one that only reads too.

const filesOf = (folder: string) => {
	const root = new URL(folder, import.meta.url)
	return readdirSync(root)
		.filter((name) => name.endsWith(".ts"))
		.map((name) => ({ name, text: readFileSync(new URL(name, root), "utf8") }))
}
const server = filesOf("../src/")
const wire = filesOf("../../../packages/wire/src/")
const board = filesOf("../../../packages/board/src/")

const constantsOf = (text: string) =>
	[...text.matchAll(/const (\w+) = "(\/[^"]*)"/gu)].map(([, name = "", path = ""]) => [name, path])
/** One constant that is another by a second name. */
const secondNames = server.flatMap(({ text }) =>
	[...text.matchAll(/const (\w+_PATH) = (\w+_PATH)$/gmu)].map(
		([, here = "", real = ""]) => [here, real] as const,
	),
)
const shared = new Map(
	[...board, ...wire, ...server].flatMap(({ text }) =>
		constantsOf(text).map(([name = "", path = ""]) => [name, path] as const),
	),
)
/** What `Workspace.ts` calls a constant it imports under another name. */
const imported = new Map(
	[
		...(server.find(({ name }) => name === "Workspace.ts")?.text ?? "").matchAll(
			/(\w+) as (\w+_PATH)/gu,
		),
	].map(([, real = "", here = ""]) => [here, real] as const),
)
for (const [here, real] of [...secondNames, ...imported]) {
	shared.set(here, shared.get(real) ?? real)
}
/** A path as the code writes it, with its constants put in: the file's own before another's. */
const written = (text: string, said: string) => {
	const own = new Map(constantsOf(text).map(([name = "", path = ""]) => [name, path] as const))
	const value = (name: string) => own.get(name) ?? shared.get(name) ?? `unknown constant ${name}`
	return /^["`]/u.test(said)
		? said.slice(1, -1).replaceAll(/\$\{(\w+)\}/gu, (_, name: string) => value(name))
		: value(said)
}

const routed = server.flatMap(({ name, text }) =>
	[...text.matchAll(/HttpRouter\.add\(\s*"([A-Z]+)",\s*("[^"]*"|`[^`]*`|\w+)/gu)].map(
		([, method = "", said = ""]) => ({ name, method, path: written(text, said) }),
	),
)
const declared = wire
	// a machine's own calls, which it signs with its key
	.filter(({ name }) => name !== "MachineApi.ts")
	.flatMap(({ name, text }) =>
		[...text.matchAll(/HttpApiEndpoint\.(\w+)\(\s*"\w+",\s*("[^"]*"|`[^`]*`|\w+)/gu)].map(
			([, method = "", said = ""]) => ({
				name,
				method: method.toUpperCase(),
				path: written(text, said),
			}),
		),
	)

/** The paths a pattern takes, one for each way through its choices, each part a plain word. */
const pathsOf = (pattern: string): ReadonlyArray<string> => {
	const plain = pattern
		.replaceAll(String.raw`\/`, "/")
		.replaceAll(
			/\(?:?(?:code_|chat_|machine_|shell_)?(?:\[[^\]]*\]|\\d)+(?:\{[^}]*\})?(?:\\d\{[^}]*\})?\)?/gu,
			"part",
		)
	const open = (text: string): ReadonlyArray<string> => {
		const found = /\((\?:)?([^()]*)\)(\?)?/u.exec(text)
		if (found === null) {
			return [text]
		}
		const [whole, , choices = "", maybe] = found
		return [...choices.split("|"), ...(maybe === undefined ? [] : [""])].flatMap((choice) =>
			open(text.replace(whole, () => choice)),
		)
	}
	return open(plain)
}
const matched = server.flatMap(({ name, text }) =>
	[...text.matchAll(/\/\^(\\\/api\\\/.*)\$\/u/gu)].flatMap(([, pattern = ""]) =>
		pathsOf(pattern).map((path) => ({ name, path })),
	),
)

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"]
const picked = [
	...(server.find(({ name }) => name === "Workspace.ts")?.text ?? "").matchAll(
		/path(?: === |\.startsWith\()(\w+_PATH|"[^"]*")/gu,
	),
].map(([, said = ""]) => written("", said))

describe("the roles the server's routes need", () => {
	it("lists every route there is, by its method and path", () => {
		assert.isAbove(routed.length, 60)
		assert.isAbove(declared.length, 40)
		assert.deepStrictEqual(
			[...routed, ...declared].flatMap(({ name, method, path }) =>
				listedRole(method, path) === undefined ? [`${name}: ${method} ${path}`] : [],
			),
			[],
		)
	})

	it("lists every path a route picks by a pattern or by name", () => {
		assert.isAbove(matched.length, 30)
		assert.isAbove(picked.length, 10)
		assert.deepStrictEqual(
			[...matched, ...picked.map((path) => ({ name: "Workspace.ts", path }))].flatMap(
				({ name, path }) =>
					METHODS.every(
						(method) =>
							listedRole(method, path) === undefined &&
							listedRole(method, `${path}part`) === undefined,
					)
						? [`${name}: ${path}`]
						: [],
			),
			[],
		)
	})

	// a route picked some way of its own still writes its path: whatever the server names is listed
	it("lists every path the server's code names", () => {
		const rows = Object.keys(ROUTE_ROLES).map((route) => route.split(" ")[1] ?? "")
		const named = server.flatMap(({ name, text }) =>
			name === "RouteRoles.ts"
				? []
				: [...text.matchAll(/["`](\/api\/[^"`$?\s]*)["`$]/gu)].map(([, path = ""]) => ({
						name,
						path: path.replace(/\/$/u, ""),
					})),
		)
		assert.isAbove(named.length, 30)
		assert.deepStrictEqual(
			named.flatMap(({ name, path }) =>
				rows.some((row) => row === path || row.startsWith(`${path}/`)) ? [] : [`${name}: ${path}`],
			),
			[],
		)
	})

	it("refuses a viewer all but a read on a route nobody listed", () => {
		assert.strictEqual(routeRole("GET", "/api/new"), "viewer")
		for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
			assert.strictEqual(routeRole(method, "/api/new"), "member", method)
		}
	})

	it("lets a member end what is theirs alone, which an admin has no way to", () => {
		for (const path of ["/api/bots/b/chat-app", "/api/projects/p/chat-app"]) {
			assert.strictEqual(routeRole("POST", path), "admin", path)
			assert.strictEqual(routeRole("DELETE", path), "member", path)
		}
	})

	it("reaches every row: none is hidden behind an earlier one", () => {
		for (const [route, role] of Object.entries(ROUTE_ROLES)) {
			const [method = "", path = ""] = route.split(" ")
			assert.strictEqual(listedRole(method, path.replace("*", "part")), role, route)
		}
	})

	it.effect("refuses a member what is an admin's, by who they are now, and nobody a hook", () =>
		Effect.gen(function* () {
			const [ADA, BEN] = ["ada@example.com", "ben@example.com"]
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.people.join(BEN, "Ben", person(BEN, 2), true)
			const refused = (who: string | undefined, method: string, path: string) =>
				Effect.provideService(
					Effect.map(
						roleLacking(board, method, path),
						Option.map((answer) => answer.status),
					),
					HttpServerRequest,
					fromWeb(
						new Request(`http://kira${path}`, {
							method,
							headers: who === undefined ? {} : { [ACTOR_HEADER]: who },
						}),
					),
				)
			const admins = Object.entries(ROUTE_ROLES).filter(([, role]) => role === "admin")
			assert.isAbove(admins.length, 10)
			for (const [route] of admins) {
				const [method = "", path = ""] = route.split(" ")
				assert.deepStrictEqual(yield* refused(BEN, method, path), Option.some(403), route)
				assert.isTrue(Option.isNone(yield* refused(ADA, method, path)), route)
			}
			board.people.setRole(BEN, "admin", person(ADA, 3))
			assert.isTrue(Option.isNone(yield* refused(BEN, "POST", "/api/github/begin")))
			board.people.setRole(BEN, "member", person(ADA, 4))
			assert.isTrue(Option.isSome(yield* refused(BEN, "POST", "/api/github/begin")))
			// a call signed another way, and someone who is no member: each route's own to refuse
			assert.isTrue(Option.isNone(yield* refused(undefined, "POST", "/api/code/github")))
			assert.isTrue(Option.isNone(yield* refused("eve@example.com", "POST", "/api/github/begin")))
		}),
	)
})
