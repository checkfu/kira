import { assert, describe, it } from "vitest"
import { fromHtml, readStyles } from "../src/CanvasHtml.ts"
import {
	DESIGN_GUIDE,
	GUIDE_HTML,
	GUIDE_WORK,
	SHORTHANDS,
	SKILL_VERSION,
} from "../src/DesignGuide.ts"
import { designSkill } from "../src/DesignSkill.ts"
import { TOKEN_NAME } from "../src/Canvas.ts"
import { Acts, COMMANDS } from "../src/DoorSchemas.ts"
import { TOKEN_KINDS } from "../src/TokenKinds.ts"

describe("the design guide as an agent's skill", () => {
	const skill = designSkill()

	it("is a skill file: its name and when to use it, then its words", () => {
		const [, heading = "", words = ""] = skill.split("---\n")
		assert.match(heading, /^name: kira-design\ndescription: ".+"\n$/u)
		assert.include(words, 'describe with guide: "design"')
	})

	it("holds the guide's own steps and none of its limits, and the guide says which version is new", () => {
		assert.include(skill, GUIDE_WORK)
		assert.include(DESIGN_GUIDE, GUIDE_WORK)
		assert.notInclude(skill, "## Limits")
		assert.include(skill, `Version ${SKILL_VERSION}.`)
		assert.include(DESIGN_GUIDE, `its version is ${SKILL_VERSION}`)
	})
})

describe("the design guide for bots", () => {
	it("its example is drawn whole, with nothing left out", () => {
		const read = fromHtml(GUIDE_HTML)
		assert.isNotString(read)
		if (typeof read !== "string") {
			assert.deepStrictEqual(read.left, [])
			assert.deepStrictEqual(
				read.layers.map((layer) => [layer.kind, layer.name, layer.inside.length]),
				[["frame", "Sign in", 1]],
			)
		}
	})

	it("every shorthand it names is read", () => {
		for (const shorthand of SHORTHANDS) {
			assert.deepStrictEqual(readStyles(shorthand).left, [], shorthand)
		}
		assert.lengthOf(readStyles("font: 14px Inter").left, 1)
	})

	it("every command it names is one", () => {
		const named = new Set(DESIGN_GUIDE.match(/\bDesign[A-Z][A-Za-z]+/gu))
		assert.isAbove(named.size, 4)
		for (const command of named) {
			assert.include(COMMANDS, command)
		}
	})

	// KIR-1010: the example named tokens (surface, ink) that DesignSetToken's own words would not have
	// an agent set: a token's name begins with its kind
	it("every token its examples use is a name DesignSetToken takes, its kind first", () => {
		const examples = `${DESIGN_GUIDE}\n${Acts.DesignSetToken.does}`
		const used = new Set(
			[...examples.matchAll(/var\(--([a-z][a-z0-9-]*)\)/gu)].map((one) => one[1] ?? ""),
		)
		// "var(--name)" in the guide's rules stands for any token
		used.delete("name")
		assert.isAbove(used.size, 3)
		for (const token of used) {
			assert.isTrue(TOKEN_NAME.test(token), token)
			assert.isTrue(
				TOKEN_KINDS.some(({ prefix }) => token.startsWith(`${prefix}-`)),
				`${token} does not begin with a kind`,
			)
		}
	})
})
