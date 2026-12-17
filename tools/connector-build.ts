// Builds the connector as one self-contained bun binary per platform, for the
// release workflow to publish: `bun build --compile` needs nothing on the
// machine it lands on, not even bun.
//
//	 bun tools/connector-build.ts            # this platform, to dist/
//
import { $ } from "bun"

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
	console.error(`No target ${only}. Try: ${TARGETS.map(([target]) => target).join(", ")}`)
	process.exit(1)
}

await $`mkdir -p dist`.quiet()

for (const [target, name] of chosen) {
	console.log(`building ${name}`)
	const out = Bun.spawnSync([
		"bun",
		"build",
		"./apps/connector/src/main.ts",
		"--compile",
		`--target=bun-${target}`,
		`--outfile=dist/${name}`,
	])
	if (out.exitCode !== 0) {
		console.error(out.stderr.toString())
		process.exit(out.exitCode)
	}
}

console.log(`done: ${chosen.map(([, name]) => `dist/${name}`).join(", ")}`)
