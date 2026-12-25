import { Schema } from "effect"

/** Why a chat app's link rests: its bot is paused, or at its monthly limit. What is written by it reaches nobody. */
export const ChatRest = Schema.Literals(["paused", "limit"])
export type ChatRest = typeof ChatRest.Type
