// What changed in one sentence between two versions of a 範本 (使用者 2026-12-08, 樣式 C): the new text with what was
// added marked, and the old text with what was taken out marked. Character by character in Chinese, word by word in a
// translation (越南文, 泰文), where half a word marked reads as a typo.

const HAS_CHINESE = /[㐀-䶿一-鿿]/

export type Piece = { kind: 'same' | 'added' | 'removed'; text: string }

/** Past this many characters on either side the sentence is compared whole: a 控制要點 is never that long. */
const MAX_CHARS = 2000

/**
 * `before` turned into `after` as pieces in order (a longest common subsequence). A lone character kept between two
 * changes is counted as changed on both sides, so 「一年一次」→「一年兩次」 reads as two words swapped, not a scatter.
 */
export function textDiff(before: string, after: string): Piece[] {
  const split = HAS_CHINESE.test(before + after) ? (s: string) => [...s] : words
  const a = split(before)
  const b = split(after)
  if (before.length > MAX_CHARS || after.length > MAX_CHARS) return merge([{ kind: 'removed', text: before }, { kind: 'added', text: after }])
  // lcs[i][j]: the longest common subsequence of a[i..] and b[j..].
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
  const pieces: Piece[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      pieces.push({ kind: 'same', text: a[i++]! })
      j++
    } else if (j < b.length && (i === a.length || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) pieces.push({ kind: 'added', text: b[j++]! })
    else pieces.push({ kind: 'removed', text: a[i++]! })
  }
  return merge(absorbLoneSame(merge(pieces)))
}

/** A sentence's words, its spaces and punctuation each on their own; 泰文 has no spaces to go by. */
const words = (s: string) => [...new Intl.Segmenter('th', { granularity: 'word' }).segment(s)].map((x) => x.segment)

/** Each run of changes as one removed piece then one added piece; kept text joined. */
function merge(pieces: Piece[]): Piece[] {
  const out: Piece[] = []
  let removed = ''
  let added = ''
  const flush = () => {
    if (removed) out.push({ kind: 'removed', text: removed })
    if (added) out.push({ kind: 'added', text: added })
    removed = added = ''
  }
  for (const p of pieces) {
    if (p.kind === 'removed') removed += p.text
    else if (p.kind === 'added') added += p.text
    else if (p.text) {
      flush()
      const last = out[out.length - 1]
      if (last?.kind === 'same') last.text += p.text
      else out.push({ ...p })
    }
  }
  flush()
  return out
}

function absorbLoneSame(pieces: Piece[]): Piece[] {
  const changed = (p: Piece | undefined) => p !== undefined && p.kind !== 'same'
  return pieces.flatMap((p, k) =>
    p.kind === 'same' && [...p.text].length === 1 && changed(pieces[k - 1]) && changed(pieces[k + 1])
      ? [{ kind: 'removed' as const, text: p.text }, { kind: 'added' as const, text: p.text }]
      : [p],
  )
}

/** The pieces the old text is drawn from: what stayed and what was taken out. */
export const beforePieces = (pieces: readonly Piece[]) => pieces.filter((p) => p.kind !== 'added')

/** The pieces the new text is drawn from: what stayed and what was added. */
export const afterPieces = (pieces: readonly Piece[]) => pieces.filter((p) => p.kind !== 'removed')
