import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { protocolToken, tokenProtocol } from "@kira/wire/Machine"

// A machine's token crosses in a subprotocol and comes out as it went in; whatever else anyone
// sends there is no token, and never an error.

/** The letters a header can carry that are in ASCII. */
const Token = Schema.Array(
	Schema.Int.check(Schema.isBetween({ minimum: 0x21, maximum: 0x7e })),
).check(Schema.isMinLength(1), Schema.isMaxLength(200))

describe("a machine's token in a subprotocol", () => {
	it.prop(
		"comes out as it went in",
		[Token],
		([codes]) => {
			const token = String.fromCharCode(...codes)
			assert.strictEqual(protocolToken(tokenProtocol(token)), token)
		},
		{ arbitrary: { runs: 500, size: 60 } },
	)

	it.prop(
		"is none, and no error, for anything that spells none",
		[Schema.String],
		([said]) => {
			assert.isUndefined(protocolToken(`other.${said}`))
			const token = protocolToken(`token.${said}`)
			assert.isTrue(token === undefined || /^[!-~¡-ÿ]+$/u.test(token), said)
		},
		{ arbitrary: { runs: 500, size: 60 } },
	)
})
