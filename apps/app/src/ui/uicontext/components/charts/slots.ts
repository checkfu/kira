import * as stylex from "@stylexjs/stylex"
import { chart, series } from "./chart.stylex.ts"

// One theme per palette slot: put it on a series' group and its marks take that color.

const slot1 = stylex.createTheme(series, { color: chart.s1 })
const slot2 = stylex.createTheme(series, { color: chart.s2 })
const slot3 = stylex.createTheme(series, { color: chart.s3 })
const slot4 = stylex.createTheme(series, { color: chart.s4 })
const slot5 = stylex.createTheme(series, { color: chart.s5 })
const slot6 = stylex.createTheme(series, { color: chart.s6 })
const slot7 = stylex.createTheme(series, { color: chart.s7 })
const slot8 = stylex.createTheme(series, { color: chart.s8 })

export const slotThemes = [slot1, slot2, slot3, slot4, slot5, slot6, slot7, slot8] as const

export const quietTheme = stylex.createTheme(series, { color: chart.quiet })
