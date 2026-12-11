import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"

/**
 * AppsImportOnlyTheCore: an app imports only the core (@kira/core, @kira/kit), its own
 * files, packages outside Kira, and other apps' published contract types.
 *
 * Every folder in packages/ is an app except the core (core, kit) and the model that wires
 * the apps together (domain), which may import every app.
 *
 * An app's published contract is the files it names `*.contract.ts` (for example
 * `@kira/tasks/Task.contract`). Another app may import from them only with `import type`
 * or `export type`: types cross the line, code does not.
 *
 * A relative path that leaves the app's folder counts as an import of whatever it reaches.
 */

const NOT_APPS = new Set(["core", "kit", "domain"])
const CORE = new Set(["core", "kit"])

/**
 * The one exception: a Decision that reads records of two apps may import the other app's
 * record types, once its slice holds both. Slices don't exist yet, so each such Decision is
 * named here by its file (relative to packages/) with the specifiers it may import.
 * Today there are none.
 */
const TWO_APP_DECISIONS: Readonly<Record<string, ReadonlyArray<string>>> = {}

export interface Import {
	readonly specifier: string
	readonly typeOnly: boolean
}

/** The modules a source file imports or re-exports, and whether only types come through. */
export const importsOf = (source: string): ReadonlyArray<Import> => {
	const found: Array<Import> = []
	const statement =
		/(?:^|[\n;])\s*(import|export)\s+(type\s+)?([^"';]*?)\s*from\s*["']([^"']+)["']/g
	for (const match of source.matchAll(statement)) {
		const names = match[3] ?? ""
		const inline = /^\{([^}]*)\}$/.exec(names.trim())
		const allInlineTypes =
			inline !== null &&
			inline[1]!
				.split(",")
				.map((name) => name.trim())
				.filter((name) => name.length > 0)
				.every((name) => name.startsWith("type "))
		found.push({ specifier: match[4]!, typeOnly: match[2] !== undefined || allInlineTypes })
	}
	for (const match of source.matchAll(/(?:^|[\n;])\s*import\s*["']([^"']+)["']/g)) {
		found.push({ specifier: match[1]!, typeOnly: false })
	}
	for (const match of source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) {
		found.push({ specifier: match[1]!, typeOnly: false })
	}
	return found
}

/** The Kira package an import reaches, or undefined for a package outside Kira. */
const packageReached = (
	packages: string,
	file: string,
	specifier: string,
): { readonly pkg: string; readonly path: string } | undefined => {
	if (specifier.startsWith("@kira/")) {
		const [, pkg = "", ...rest] = specifier.split("/")
		return { pkg, path: rest.join("/") }
	}
	if (specifier.startsWith(".")) {
		const target = relative(packages, resolve(dirname(file), specifier))
		const [pkg = "", ...rest] = target.split(sep)
		return target.startsWith("..") ? { pkg: target, path: "" } : { pkg, path: rest.join("/") }
	}
	return undefined
}

const isContract = (path: string) => /\.contract(\.ts)?$/.test(path)

/** Every import in an app that breaks AppsImportOnlyTheCore, as "file: specifier". */
export const appImportViolations = (packages: string): ReadonlyArray<string> => {
	const apps = readdirSync(packages, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && !NOT_APPS.has(entry.name))
		.map((entry) => entry.name)
	return apps.flatMap((app) => {
		const root = join(packages, app)
		const files = readdirSync(root, { recursive: true })
			.map(String)
			.filter((file) => !file.split(sep).includes("node_modules") && /\.tsx?$/.test(file))
		return files.flatMap((name) => {
			const file = join(root, name)
			const at = relative(packages, file).split(sep).join("/")
			const allowed = TWO_APP_DECISIONS[at] ?? []
			return importsOf(readFileSync(file, "utf8"))
				.filter(({ specifier, typeOnly }) => {
					const reached = packageReached(packages, file, specifier)
					const inside = reached === undefined || reached.pkg === app || CORE.has(reached.pkg)
					const contract = reached !== undefined && typeOnly && isContract(reached.path)
					return !inside && !contract && !allowed.includes(specifier)
				})
				.map(({ specifier }) => `${at}: ${specifier}`)
		})
	})
}

const PACKAGES = fileURLToPath(new URL("../../", import.meta.url))

describe("AppsImportOnlyTheCore", () => {
	it("no app imports another app, except its published contract types", () => {
		expect(appImportViolations(PACKAGES)).toEqual([])
	})

	it("every allow-listed Decision is a Decision that exists", () => {
		for (const file of Object.keys(TWO_APP_DECISIONS)) {
			expect(file).toMatch(/\.decision\.ts$/)
			expect(() => readFileSync(join(PACKAGES, file))).not.toThrow()
		}
	})

	it("reads every kind of import", () => {
		expect(
			importsOf(
				[
					`import { A } from "a"`,
					`import type { B } from "b"`,
					`import { type C, type D } from "c"`,
					`export * from "d"`,
					`export type { E } from "e"`,
					`import "f"`,
					`const g = await import("g")`,
					`import {\n\tH,\n\tI,\n} from "h"`,
				].join("\n"),
			),
		).toEqual([
			{ specifier: "a", typeOnly: false },
			{ specifier: "b", typeOnly: true },
			{ specifier: "c", typeOnly: true },
			{ specifier: "d", typeOnly: false },
			{ specifier: "e", typeOnly: true },
			{ specifier: "h", typeOnly: false },
			{ specifier: "f", typeOnly: false },
			{ specifier: "g", typeOnly: false },
		])
	})

	it("finds a planted import of another app", () => {
		const packages = mkdtempSync(join(tmpdir(), "kira-apps-"))
		try {
			const write = (path: string, text: string) => {
				mkdirSync(dirname(join(packages, path)), { recursive: true })
				writeFileSync(join(packages, path), text)
			}
			write("core/src/Email.ts", `export const Email = 1`)
			write("domain/src/Model.ts", `import { Alpha } from "@kira/alpha/Alpha"`)
			write("beta/src/Beta.contract.ts", `export interface BetaCard { readonly id: string }`)
			write("beta/src/Beta.ts", `export const Beta = 1`)
			write(
				"alpha/src/Alpha.ts",
				[
					`import { Email } from "@kira/core/Email"`,
					`import * as Effect from "effect/Effect"`,
					`import { Own } from "./Own.ts"`,
					`import type { BetaCard } from "@kira/beta/Beta.contract"`,
					`import { Beta } from "@kira/beta/Beta"`,
					`import { BetaCard as Card } from "@kira/beta/Beta.contract"`,
					`import { Sneak } from "../../beta/src/Beta.ts"`,
					`import { Server } from "@kira/server/Server"`,
				].join("\n"),
			)
			expect(appImportViolations(packages)).toEqual([
				"alpha/src/Alpha.ts: @kira/beta/Beta",
				"alpha/src/Alpha.ts: @kira/beta/Beta.contract",
				"alpha/src/Alpha.ts: ../../beta/src/Beta.ts",
				"alpha/src/Alpha.ts: @kira/server/Server",
			])
		} finally {
			rmSync(packages, { recursive: true, force: true })
		}
	})
})
