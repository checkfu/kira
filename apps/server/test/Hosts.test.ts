import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { assert, describe, it } from "vitest"
import { deployedStack } from "./DeployedStack.ts"

// Only the server hosts the workspace and the machines' objects. A Worker that binds one makes
// Cloudflare give it a namespace of its own, a second empty store beside the real one, so every
// other Worker reaches them through the server. This reads each Worker's code, everything it
// imports for its values, and finds neither in any Worker but the server.

const ROOT = resolve(import.meta.dirname, "../../..")

/** Each Worker's entry, and whether it is the server. */
const WORKERS: ReadonlyArray<readonly [string, boolean]> = [
	["apps/server/src/KiraServer.ts", true],
	["apps/server/src/KiraMail.ts", false],
	["apps/door/src/Door.worker.ts", false],
	["apps/door/src/Preview.worker.ts", false],
	["apps/app/worker.ts", false],
]

const HOSTED = ["apps/server/src/Workspace.ts", "apps/server/src/Machine.ts"]

/** A package's own modules, as they are imported from elsewhere. */
const PACKAGES: ReadonlyArray<readonly [string, string]> = [
	["@kira/server/", "apps/server/src/"],
	["@kira/board/", "packages/board/src/"],
	["@kira/wire/", "packages/wire/src/"],
]

const IMPORTS = /^(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gmu

const fileOf = (from: string, name: string): string | undefined => {
	const packaged = PACKAGES.find(([prefix]) => name.startsWith(prefix))
	const path =
		packaged !== undefined
			? join(packaged[1], name.slice(packaged[0].length))
			: name.startsWith(".")
				? join(dirname(from), name)
				: undefined
	if (path === undefined) {
		return undefined
	}
	return [path, `${path}.ts`].find((each) => each.endsWith(".ts") && existsSync(join(ROOT, each)))
}

/** Every module of ours a Worker runs, from its entry. */
const reached = (entry: string): ReadonlySet<string> => {
	const seen = new Set<string>()
	const next = [entry]
	while (next.length > 0) {
		const file = next.pop()
		if (file === undefined || seen.has(file)) {
			continue
		}
		seen.add(file)
		for (const [, name] of readFileSync(join(ROOT, file), "utf8").matchAll(IMPORTS)) {
			const found = name === undefined ? undefined : fileOf(file, name)
			if (found !== undefined) {
				next.push(found)
			}
		}
	}
	return seen
}

/** Whether the stack serves the door at no preview address: read from the door Worker's own props. */
const doorHasNoPreviews = (stack: string): boolean => {
	const from = stack.indexOf('Cloudflare.Worker("Door", {')
	const to = stack.indexOf("\n\t\t})\n", from)
	return from !== -1 && to !== -1 && stack.slice(from, to).includes("previewsEnabled: false")
}

describe("the Workers", () => {
	it("are all deployed but the one that lets a local stage's people in", () => {
		const local = "tools/As.worker.ts"
		const main = `main: "${local}"`
		const stack = readFileSync(join(ROOT, "alchemy.run.ts"), "utf8")
		assert.include(stack, main)
		assert.notInclude(deployedStack(stack), main)
		// out of its branch it would be deployed, and a second one is not excused by the first
		const branch = '!dev || people === ""'
		assert.include(deployedStack(stack.replace(branch, 'people === ""')), main)
		assert.include(deployedStack(`${stack}\nyield* Cloudflare.Worker("B", { ${main} })`), main)
		for (const hosted of HOSTED) {
			assert.isFalse(reached(local).has(hosted), `${local} binds ${hosted}`)
		}
	})

	it("list every Worker the stack deploys", () => {
		const stack = deployedStack(readFileSync(join(ROOT, "alchemy.run.ts"), "utf8"))
		for (const [, main] of stack.matchAll(/main: "([^"]+)"/gu)) {
			assert.isTrue(
				WORKERS.some(([entry]) => entry === main || entry === `apps/app/${main}`),
				`${main} is a Worker this test doesn't read`,
			)
		}
		for (const [, name] of stack.matchAll(/^import \w+ from "@kira\/server\/(\w+)"/gmu)) {
			assert.isTrue(
				WORKERS.some(([entry]) => entry === `apps/server/src/${name}.ts`),
				`${name} is a Worker this test doesn't read`,
			)
		}
	})

	it("serve the door, which is outside Access, at no preview address", () => {
		const stack = readFileSync(join(ROOT, "alchemy.run.ts"), "utf8")
		assert.isTrue(doorHasNoPreviews(stack), "the door Worker keeps its preview addresses")
		// the same check fails on a stack that leaves it out, or says it of another Worker only
		assert.isFalse(doorHasNoPreviews(stack.replace("previewsEnabled: false", "")))
		assert.isFalse(
			doorHasNoPreviews(`${stack.replace("previewsEnabled: false", "")}\npreviewsEnabled: false`),
		)
	})

	it("leave the workspace and the machines' objects to the server", () => {
		for (const [entry, server] of WORKERS) {
			const runs = reached(entry)
			for (const hosted of HOSTED) {
				assert.strictEqual(
					runs.has(hosted),
					server,
					`${entry} ${server ? "lacks" : "binds"} ${hosted}`,
				)
			}
		}
	})
})
