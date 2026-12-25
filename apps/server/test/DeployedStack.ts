/**
 * The one Worker only a local stage has, with the branch that keeps it out of a deploy
 * (apps/app/test/AsWorker.test.ts says what it does).
 */
const LOCAL_ONLY =
	/!dev \|\| people === ""\s*\? undefined\s*: yield\* Cloudflare\.Worker\("As", \{\s*main: "tools\/As\.worker\.ts",.*?\n\s*\}\)/su

/** The stack as a deploy makes it. That Worker anywhere but in its branch, or a second one, stays. */
export const deployedStack = (stack: string): string => stack.replace(LOCAL_ONLY, "undefined")
