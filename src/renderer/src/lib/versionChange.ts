import type { ContentFit, ContentFitness, UpgradeOptions, UpgradeStep } from '../../../shared/types'

/** The versions to pick from; the last one refreshes the version the server is on. */
export function versionChoices(
  { versions, refresh }: UpgradeOptions,
  current: string,
  showUnstable: boolean
): { value: string; label: string }[] {
  const choices = versions
    .filter((v) => v.stable || showUnstable)
    .map((v) => ({ value: v.id, label: v.stable ? v.id : `${v.id} (pre-release)` }))
  if (refresh)
    choices.push({
      value: current,
      label: `${current}, ${refresh.build ? `build ${refresh.build}` : 'newest build'}`
    })
  return choices
}

const FIT_ORDER: Record<ContentFitness, number> = {
  none: 0,
  beta: 1,
  unknown: 2,
  update: 3,
  ready: 4
}

/** What needs attention first. */
export function sortFits(fits: ContentFit[]): ContentFit[] {
  return [...fits].sort(
    (a, b) =>
      FIT_ORDER[a.fit] - FIT_ORDER[b.fit] ||
      a.title.toLowerCase().localeCompare(b.title.toLowerCase())
  )
}

/** Where each step starts and ends on the one progress bar. */
const STEP_RANGE: Record<UpgradeStep, [number, number]> = {
  java: [0, 15],
  download: [15, 45],
  backup: [45, 85],
  files: [85, 88],
  plugins: [88, 100]
}

export function overallPercent(step: UpgradeStep, percent = 0): number {
  const [from, to] = STEP_RANGE[step]
  return Math.round(from + ((to - from) * Math.min(100, Math.max(0, percent))) / 100)
}
