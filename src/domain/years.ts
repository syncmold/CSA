// 年度選單 (#175, Q193): 自評表發起 chooses the year to launch, the next one, or a launched one to top up; 範本選用 has the
// same menu. The templates' contents and the routes have no 年度 (Q137 (2)): the next launch and top-ups use them as they are.
// Whether a year was launched is all there is to it: nothing stores a 使用年度 and nothing is copied (Q128 (3)).

/** One choice of the 年度 menu. */
export interface YearOption {
  year: number
  /** Launched already: 年度發起 tops it up. Otherwise it is the next year to launch. */
  launched: boolean
}

/** The first year CSA launches (Q192, Q193): what the next launch is for until something is launched. */
export const FIRST_YEAR = 2026

/**
 * The year the next launch is for: the newest launched year + 1, or FIRST_YEAR when none was ever launched, whatever
 * the calendar says (Q193: on 1 January 自評表發起 must not lose the year not launched yet). It only decides what the
 * page shows and offers; whether a launch is accepted is the database's (ADR-0001). The database's
 * tpl_next_launch_year takes the calendar year when none was launched: the 選用 it reads is then the same one, carried
 * over, since no later year can be chosen here.
 */
export function nextLaunchYear(launched: readonly number[]): number {
  return launched.length ? Math.max(...launched) + 1 : FIRST_YEAR
}

/** The next year to launch first, then every launched year, newest first: the menu of 自評表發起 and of 範本選用 (Q193). */
export function yearOptions(launched: readonly number[]): YearOption[] {
  const next = nextLaunchYear(launched)
  return [{ year: next, launched: false }, ...[...launched].sort((a, b) => b - a).map((year) => ({ year, launched: true }))]
}

/**
 * The year 自評表發起 and 範本選用 show: the one in the URL, else the one this tab chose last (自評表發起 only), else the
 * newest launched year (Q193: a year is launched in batches, so the next one is only launched by choosing it), or the
 * next year before the first launch. A year that is not among the options (a mistyped URL, a year that was never launched) falls through.
 */
export function pickYear(options: readonly YearOption[], requested: string | null, remembered: string | null): number | null {
  if (options.length === 0) return null
  const known = (value: string | null) => options.find((o) => String(o.year) === value)?.year
  return known(requested) ?? known(remembered) ?? (options.find((o) => o.launched) ?? options[0]!).year
}
