import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"

/**
 * The tests that use it run against herdr-core itself, so they need it on this machine. Without it
 * they are skipped for a person at work, and fail in CI, where a skipped test would go unseen.
 */
export const installed = (() => {
	try {
		execFileSync("herdr-core", ["--version"], { stdio: "ignore" })
		return true
	} catch (error) {
		if (process.env["CI"] !== undefined) {
			throw new Error("herdr-core is not installed, and CI must run the tests that need it", {
				cause: error,
			})
		}
		return false
	}
})()

/**
 * Points this process at a herdr-core of its own, with its own settings and state, so a test
 * never lists, reads or ends a terminal of whoever runs it. Call it before the first connection;
 * what it answers stops that core and removes what it kept.
 */
export const ownCore = () => {
	// short: the path of its socket may be no longer than about a hundred letters
	const home = mkdtempSync("/tmp/kira-core-")
	process.env["HC_SESSION"] = `kira${process.pid}`
	process.env["XDG_STATE_HOME"] = join(home, "state")
	process.env["XDG_CONFIG_HOME"] = join(home, "config")
	process.env["XDG_RUNTIME_DIR"] = join(home, "run")
	// an address set by hand would win over the session's name
	delete process.env["HC_SOCKET"]
	return () => {
		try {
			execFileSync("herdr-core", ["server", "stop"], { stdio: "ignore" })
		} finally {
			rmSync(home, { recursive: true, force: true })
		}
	}
}
