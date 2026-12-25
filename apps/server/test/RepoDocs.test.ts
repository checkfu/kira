import { assert, describe, it } from "@effect/vitest"
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { AGENTS_SERVICE } from "../src/AgentsPin.ts"

// The README says nothing the code does not already say: the release is the pinned one, nothing is
// set before a deploy, and each setting a deployment may add is one the code reads and the README
// explains.

/** What a deployment may add, each for one feature. Nothing else is read from the environment. */
const OPTIONAL_SETTINGS = [
	"KIRA_OWNER_EMAIL",
	"KIRA_DESIGN_BROWSER",
	"KIRA_EMAIL_ADDRESS",
	"KIRA_PREVIEW_DOMAIN",
	"TRACKER_API_URL",
	"CHECKFU_URL",
	"CHECKFU_API_KEY",
	"KIRA_DOOR_URL",
	"GITHUB_WEBHOOK_SECRET",
] as const

const inRepo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))
const read = (path: string) => readFileSync(inRepo(path), "utf8")

const membersIn = (root: string) =>
	readdirSync(root, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "package.json")))
		.map((entry) => entry.name)

it("scans workspace packages and skips files and leftover dependency folders", () => {
	const root = mkdtempSync(join(tmpdir(), "kira-repo-docs-"))
	try {
		mkdirSync(join(root, "member"))
		writeFileSync(join(root, "member", "package.json"), "{}")
		mkdirSync(join(root, "retired", "node_modules"), { recursive: true })
		writeFileSync(join(root, "notes.txt"), "")
		assert.deepStrictEqual(membersIn(root), ["member"])
	} finally {
		rmSync(root, { recursive: true })
	}
})

const sourceFiles = ["apps", "packages"].flatMap((group) =>
	membersIn(inRepo(group)).flatMap((member) =>
		readdirSync(inRepo(`${group}/${member}/src`), { recursive: true, encoding: "utf8" })
			.filter((file) => file.endsWith(".ts"))
			.map((file) => `${group}/${member}/src/${file}`),
	),
)

describe("the README", () => {
	it("name the release of the agents' service the code is pinned to", () => {
		const said = /\[Checkfu\]\([^)]*\) `(\d+\.\d+\.\d+)`/u.exec(read("README.md"))?.[1]
		assert.strictEqual(said, AGENTS_SERVICE.release.replace(/^v/u, ""))
	})

	it("leave no setting to make before a deploy: there is no .env.example", () => {
		assert.isFalse(existsSync(inRepo(".env.example")))
		assert.isFalse(read("README.md").includes(".env"), "the README sends someone to a .env")
	})

	it("explain each optional setting, and each is one the code reads", () => {
		assert.isNotEmpty(sourceFiles, "No workspace TypeScript sources found")
		const code = ["alchemy.run.ts", ...sourceFiles.filter((file) => !file.includes("/test/"))].map(
			read,
		)
		const readme = read("README.md")
		for (const key of OPTIONAL_SETTINGS) {
			assert.isTrue(
				code.some((text) => text.includes(`"${key}"`)),
				`${key} is read by no source file`,
			)
			assert.isTrue(readme.includes(`\`${key}\``), `${key} is not in the README`)
		}
	})

	it("say how to roll back an upgrade: the older release first, then the rewind", () => {
		const section = /### Roll back an upgrade\n(.*?)\n## /su.exec(read("README.md"))?.[1] ?? ""
		const deploy = section.indexOf("bun run deploy --version")
		const rewind = section.indexOf("apps/server/tools/rewind.ts")
		assert.isAbove(deploy, 0)
		assert.isAbove(rewind, deploy)
	})

	it("name no setting that was removed", () => {
		const text = [read("README.md"), read(".github/workflows/deploy.yml")].join("\n")
		for (const key of ["KIRA_ALLOW", "KIRA_ACCESS_TEAM"]) {
			assert.isFalse(text.includes(key), `${key} is gone`)
		}
	})
})
