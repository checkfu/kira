import { Schema } from "effect"

/**
 * Whether a press that makes a record (a doc, a table) has one on its way. A second press while
 * one is on its way makes nothing: a double click is one doc, not an Untitled left behind.
 */
export const Making = Schema.Literals(["ready", "making"])
export type Making = typeof Making.Type
