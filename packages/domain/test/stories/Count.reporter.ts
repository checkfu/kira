import type { Reporter, TestModule, Vitest } from "vitest/node"
import { TOTAL } from "./Stories.ts"

// Prints how many of the end-to-end stories pass, after `bun run stories`.
export default class StoriesCount implements Reporter {
	private vitest: Vitest | undefined

	onInit(vitest: Vitest): void {
		this.vitest = vitest
	}

	onTestRunEnd(modules: ReadonlyArray<TestModule>): void {
		const passed = modules
			.flatMap((module) => [...module.children.allTests()])
			.filter((test) => /^story \d+:/u.test(test.name) && test.result().state === "passed")
		this.vitest?.logger.log(`Stories: ${passed.length} of ${TOTAL} pass`)
	}
}
