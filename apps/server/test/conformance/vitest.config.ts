import { defineConfig } from "vitest/config"

// The MCP conformance suite against the door: its own run (`bun run conformance`), not part of
// the server's tests, since it starts a server and the suite's own client.
export default defineConfig({
	test: { include: ["test/conformance/Conformance.run.ts"], testTimeout: 240_000 },
})
