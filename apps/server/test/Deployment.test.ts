import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { assert, describe, it } from "vitest"
import { deployedStack } from "./DeployedStack.ts"

// What a deploy rests on and nothing else would notice moving: the date each Worker's runtime
// behaves as of, the code of the actions that hold the deploy's keys, and which stages the
// destroy workflow can reach.

const ROOT = resolve(import.meta.dirname, "../../..")
const read = (path: string) => readFileSync(join(ROOT, path), "utf8")

/** Where a Worker is declared: its library's call, or this repo's one tag for the server. */
const WORKER =
	/Cloudflare\.(?:Worker(?:<\w+>\(\))?\(\s*"|Website\.\w+\(\s*"|Worker<\w+>\(\)\()|KiraServer\.make\(/gu

const sources = [
	"alchemy.run.ts",
	...["apps/app", "apps/app/src", "apps/server/src", "apps/door/src"].flatMap((dir) =>
		readdirSync(join(ROOT, dir))
			.filter((name) => name.endsWith(".ts"))
			.map((name) => `${dir}/${name}`),
	),
]

describe("the date the Workers' runtime behaves as of", () => {
	const declared = sources.flatMap((path) => {
		const text = deployedStack(read(path))
		const workers = text.match(WORKER)?.length ?? 0
		const dated = text.match(/compatibility: \{\s*date: COMPATIBILITY_DATE\b/gu)?.length ?? 0
		return workers + dated > 0 ? [{ path, workers, dated }] : []
	})

	it("is named by each Worker, so the deploy library's own default moves none", () => {
		assert.deepStrictEqual(
			declared.filter(({ workers, dated }) => workers !== dated),
			[],
		)
	})

	it("is read from all five", () => {
		assert.strictEqual(
			declared.reduce((sum, { workers }) => sum + workers, 0),
			5,
		)
	})

	it("stands beside what Cloudflare may keep of each Worker's calls: no address, whose secret it would hold", () => {
		assert.deepStrictEqual(
			declared.filter(
				({ path, workers }) =>
					deployedStack(read(path)).match(/\bobservability: WORKER_LOGS\b/gu)?.length !== workers,
			),
			[],
		)
	})
})

describe("the sign-in in front of the screens", () => {
	it("is told to the worker whole: which application a token is for, and which team signs it", () => {
		const env = /EffectUI\("App", \{.*?\benv: \{(.*?)\n\t\t\t\},/su.exec(
			read("alchemy.run.ts"),
		)?.[1]
		assert.include(env, "ACCESS_AUD: signIn.application.aud, ACCESS_TEAM: signIn.team")
	})
})

describe("the workflows' actions", () => {
	it("are each a commit, with its version beside it: a tag can be moved to other code", () => {
		const used = readdirSync(join(ROOT, ".github/workflows")).flatMap((name) =>
			[...read(`.github/workflows/${name}`).matchAll(/^\s*(?:- )?uses: (.+)$/gmu)].map(
				([, action = ""]) => `${name}: ${action}`,
			),
		)
		assert.isAbove(used.length, 0)
		assert.deepStrictEqual(
			used.filter(
				(line) =>
					line !== "deploy.yml: ./.github/workflows/check.yml" &&
					line !== "deploy.yml: ./.github/workflows/rehearsal-preflight.yml" &&
					!/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/u.test(line),
			),
			[],
		)
	})
})

describe("the workflows' dependencies", () => {
	it("are installed as the lockfile has them, by the bun the repository names", () => {
		const loose = readdirSync(join(ROOT, ".github/workflows")).filter((name) => {
			const text = read(`.github/workflows/${name}`)
			return (
				/bun install(?! --frozen-lockfile)/u.test(text) ||
				(text.includes("oven-sh/setup-bun") && !text.includes("bun-version-file: package.json"))
			)
		})
		assert.deepStrictEqual(loose, [])
	})
})

describe("the stage a rehearsal's name stands for", () => {
	const stageOf = (name: string, live = "live_you") => {
		const { status, stdout } = spawnSync(
			"sh",
			[join(ROOT, ".github/rehearsal-stage.sh"), name, live],
			{
				encoding: "utf8",
			},
		)
		return status === 0 ? stdout.trim() : null
	}

	it("always starts with rehearsal_, so no name reaches the live board", () => {
		assert.strictEqual(stageOf("try1"), "rehearsal_try1")
		assert.strictEqual(stageOf("live"), "rehearsal_live")
		assert.isNull(stageOf("try1", "rehearsal_try1"))
		for (const refused of ["", "live_you", "rehearsal_try1", "a b", "try1\nlive", "../x", "Try"]) {
			assert.isNull(stageOf(refused), refused)
		}
	})
})

describe("the deploy workflow", () => {
	const deploy = read(".github/workflows/deploy.yml")
	const check = read(".github/workflows/check.yml")

	it("keeps the live integrations out of the rehearsal deploy", () => {
		const steps = deploy.split("\n      - ").filter((step) => step.includes("bun run deploy "))
		const rehearsal = steps.find((step) => step.includes("if: inputs.rehearsal != ''")) ?? ""
		const live = steps.find((step) => step.includes("if: inputs.rehearsal == ''")) ?? ""
		assert.lengthOf(steps, 2)
		assert.include(rehearsal, "CLOUDFLARE_API_TOKEN")
		for (const name of [
			"CHECKFU_URL",
			"CHECKFU_API_KEY",
			"TRACKER_API_URL",
			"KIRA_EMAIL_ADDRESS",
			"KIRA_PREVIEW_DOMAIN",
			"KIRA_DESIGN_BROWSER",
			"GITHUB_WEBHOOK_SECRET",
		]) {
			assert.notInclude(rehearsal, name)
			assert.include(live, name)
		}
	})

	it("requires the live account reads from main before the full check", () => {
		const preflight = read(".github/workflows/rehearsal-preflight.yml")
		assert.include(preflight, "workflow_call:")
		assert.include(preflight, "if: github.ref == 'refs/heads/main'")
		assert.include(preflight, "environment: live")
		assert.include(
			deploy,
			"preflight:\n    needs: resolve\n    if: github.ref == 'refs/heads/main'",
		)
		assert.include(deploy, "uses: ./.github/workflows/rehearsal-preflight.yml")
		assert.include(deploy, "check:\n    needs: [resolve, preflight]")
	})

	it("requires the full parallel check before the live job", () => {
		assert.include(deploy, "uses: ./.github/workflows/check.yml")
		assert.include(deploy, "deploy:\n    needs: [resolve, check]")
		assert.notInclude(deploy, "run: bun run check")
	})

	it("checks and deploys the same resolved commit even when the latest release moves", () => {
		assert.include(deploy, "revision: ${{ needs.resolve.outputs.revision }}")
		assert.include(check, "ref: ${{ inputs.revision }}")
		assert.include(deploy, "ref: ${{ needs.resolve.outputs.revision }}")
		assert.include(deploy, "bun run deploy --from-checkout")
	})
})
