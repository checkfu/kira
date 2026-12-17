// Builds the connector as one self-contained bun binary per platform, for the
// release workflow to publish: `bun build --compile` needs nothing on the
// machine it lands on, not even bun.
//
//	 bun tools/connector-build.ts            # this platform, to dist/
//
import { spawnSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import process from "node:process"

const TARGETS: ReadonlyArray<readonly [string, string]> = [
	["darwin-arm64", "kira-connector-darwin-arm64"],
	["darwin-x64", "kira-connector-darwin-x64"],
	["linux-x64", "kira-connector-linux-x64"],
]

const only = process.argv[2]
const platform = process.platform === "darwin" ? `darwin-${process.arch}` : "linux-x64"
const chosen = only
	? TARGETS.filter(([target]) => target === only)
	: TARGETS.filter(([target]) => target === platform)

if (chosen.length === 0) {
	process.stderr.write(`No target ${only}. Try: ${TARGETS.map(([target]) => target).join(", ")}\n`)
	process.exit(1)
}

mkdirSync("dist", { recursive: true })

for (const [target, name] of chosen) {
	process.stdout.write(`building ${name}\n`)
	const out = spawnSync(
		"bun",
		[
			"build",
			"./apps/connector/src/main.ts",
			"--compile",
			`--target=bun-${target}`,
			`--outfile=dist/${name}`,
		],
		{ encoding: "utf8" },
	)
	if (out.status !== 0) {
		process.stderr.write(out.stderr)
		process.exit(out.status ?? 1)
	}
}

process.stdout.write(`done: ${chosen.map(([, name]) => `dist/${name}`).join(", ")}\n`)
