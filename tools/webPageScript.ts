// The script a page of the server's own browser runs to lay out a page of another site, as text the
// server holds: `bun tools/webPageScript.ts`. It writes apps/server/src/WebPageRun.ts, and is run
// again when what it is made of changes; apps/server/test/CapturePage.test.ts says when.
import { writeFileSync } from "node:fs"
import { webPageRun } from "../apps/server/test/WebPageRunMade.ts"

writeFileSync(new URL("../apps/server/src/WebPageRun.ts", import.meta.url), await webPageRun())
