// Whether the agents' service at an address is the release kira is tested against (AgentsPin.ts):
// `bun apps/server/tools/agents-pin.ts [address]`, the address being CHECKFU_URL when left out. A
// deploy onto a service of one's own says the same as a warning and goes on (tools/deploy.ts). This says both revisions when they differ, and exits 1; 0 when they are one.
import process from "node:process"
import { AGENTS_SERVICE, pinCheck, pinWords, revisionAt } from "../src/AgentsPin.ts"

const address = process.argv[2] ?? process.env["CHECKFU_URL"] ?? ""
if (address === "" || address === "--help") {
	process.stdout.write(
		"Checks that the agents' service at an address is the release kira is tested against.\n  bun apps/server/tools/agents-pin.ts <address>   (or set CHECKFU_URL)\n",
	)
	process.exit(address === "--help" ? 0 : 2)
}
const reported = await revisionAt(address, (url) => fetch(url))
const unpinned = pinWords(pinCheck(reported))
if (unpinned === undefined) {
	process.stdout.write(
		`The agents' service is at ${AGENTS_SERVICE.revision} (${AGENTS_SERVICE.release}), as kira is tested against.\n`,
	)
	process.exit(0)
}
process.stderr.write(`${unpinned}\n`)
process.exit(1)
