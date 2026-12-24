// Builds the connector as one self-contained bun binary per platform, for the
// release workflow to publish: `bun build --compile` needs nothing on the
// machine it lands on, not even bun. Each binary's checksum is written beside it.
//
//	 bun tools/connector-build.ts            # this platform, to dist/
//	 bun tools/connector-build.ts linux-x64 --tag refs/tags/connector/v0.1.0
//
// Given the tag it is released by, it builds only when the tag names the version the
// binary says of itself (packages/wire/src/ConnectorInstall.ts).
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import process from "node:process"
import { parseArgs } from "node:util"
import { CONNECTOR_VERSION as VERSION } from "../packages/wire/src/ConnectorInstall.ts"

const TARGETS: ReadonlyArray<readonly [string, string]> = [
	["darwin-arm64", "kira-connector-darwin-arm64"],
	["darwin-x64", "kira-connector-darwin-x64"],
	["linux-x64", "kira-connector-linux-x64"],
	["linux-arm64", "kira-connector-linux-arm64"],
]

const stop = (line: string): never => {
	process.stderr.write(`${line}\n`)
	return process.exit(1)
}

const {
	values: { tag },
	positionals: [only],
} = parseArgs({ allowPositionals: true, options: { tag: { type: "string" } } })
const platform = `${process.platform}-${process.arch}`
const chosen = TARGETS.filter(([target]) => target === (only ?? platform))

if (chosen.length === 0) {
	stop(`No target ${only}. Try: ${TARGETS.map(([target]) => target).join(", ")}`)
}
const released = `refs/tags/connector/v${VERSION}`
if (tag !== undefined && tag !== released) {
	stop(
		`This connector is ${VERSION} (packages/wire/src/ConnectorInstall.ts), so it is released by ${released}, not ${tag}.`,
	)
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
	// as `shasum -a 256 -c` reads it, run in the folder that holds both
	const sum = createHash("sha256")
		.update(readFileSync(`dist/${name}`))
		.digest("hex")
	writeFileSync(`dist/${name}.sha256`, `${sum}  ${name}\n`)
}

process.stdout.write(`done: ${chosen.map(([, name]) => `dist/${name}`).join(", ")}\n`)
