import { Schema } from "effect"

/** A choice's color, as a database shows its pills. Semantic, so every theme and scheme has one. */
export const OptionTone = /* @__PURE__ */ Schema.Literals([
	"gray",
	"red",
	"orange",
	"yellow",
	"green",
	"blue",
	"indigo",
	"purple",
])
export type OptionTone = typeof OptionTone.Type
