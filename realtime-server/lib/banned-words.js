/**
 * Banned-word filter for live chat.
 *
 * Text is normalised before comparison so the usual evasions still match:
 *   NFKC (full-width letters, compatibility jamo such as "ㅅ"), lower case, and
 *   every character that is not a letter removed (digits, symbols, spaces,
 *   zero-width characters). "시1발", "시 발", "씨​발" and "f.u.c.k" all
 *   become the plain word.
 *
 * Because spaces are removed, a word can also match across two words
 * ("push it" contains "shit"). The default list therefore avoids short words
 * that are common inside ordinary text, and ALLOWED_PHRASES removes known
 * harmless words before matching.
 */
'use strict'

const MAX_CUSTOM_WORDS = 100
const MAX_WORD_LENGTH = 30

// Korean profanity and slurs, choseong abbreviations, keyboard-layout spellings
// of Korean swear words, and a few English words.
const DEFAULT_BANNED_WORDS = Object.freeze([
  // 욕설
  '시발', '씨발', '씨빨', '시빨', '씨팔', '시팔', '씌발', '쓰발', '씨바', '시바새끼',
  '개새끼', '개새기', '개색기', '개색끼', '개쉐이', '개세끼', '개같은', '개놈',
  '병신', '븅신', '빙신', '병쉰', '지랄', '좆', '존나', '좃나', '졸라게',
  '씹새', '씹년', '씹놈', '씹할', '썅', '쌍년', '쌍놈', '썅년',
  '염병', '엠창', '니애미', '니어미', '느금마', '느그엄마', '애미뒤', '애비뒤', '니미럴',
  '미친년', '미친놈', '미친새끼', '또라이', '꺼지라고', '뒤져라', '뒈져', '닥쳐라',
  '걸레년', '창녀', '창년',
  // 비하어
  '한남충', '김치녀', '맘충', '틀딱', '급식충', '쪽바리', '짱깨', '깜둥이', '흑형',
  // 초성
  'ㅅㅂ', 'ㅆㅂ', 'ㅂㅅ', 'ㅄ', 'ㅈㄹ', 'ㅈㄴ', 'ㅅㅍ', 'ㄱㅅㄲ', 'ㅁㅊ',
  // 한글 자판으로 친 영문 표기
  'tlqkf', 'tlfqkf', 'qudtls', 'wlfkf', 'whssk', 'ssibal', 'sibal',
  // English
  'fuck', 'shit', 'bitch', 'asshole', 'motherfucker', 'bastard',
  'nigger', 'nigga', 'faggot', 'retard', 'dickhead',
])

// Ordinary words that contain a banned word. Removed before matching.
const ALLOWED_PHRASES = Object.freeze(['시발점', '시발역', '시바견', '시바이누'])

function normalizeForMatch(value) {
  if (typeof value !== 'string' || !value) return ''
  // NFKC twice: once to fold compatibility forms, once more so jamo that
  // became adjacent after stripping are composed the same way as the word list.
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}]/gu, '')
    .normalize('NFKC')
}

const NORMALIZED_ALLOWED = ALLOWED_PHRASES.map(normalizeForMatch).filter(Boolean)

/** Normalised, de-duplicated list of words to look for. */
function compileWords(words) {
  const set = new Set()
  for (const word of words || []) {
    const normalized = normalizeForMatch(word)
    if (normalized) set.add(normalized)
  }
  return [...set]
}

const COMPILED_DEFAULTS = compileWords(DEFAULT_BANNED_WORDS)

/**
 * Cleans a singer-supplied list: strings only, trimmed, at most MAX_WORD_LENGTH
 * characters, duplicates (after normalisation) and words that normalise to
 * nothing removed, at most MAX_CUSTOM_WORDS entries. Returns the display form.
 */
function sanitizeCustomWords(input) {
  if (!Array.isArray(input)) return []
  const seen = new Set()
  const result = []
  for (const item of input) {
    if (typeof item !== 'string') continue
    const word = item.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_WORD_LENGTH)
    const normalized = normalizeForMatch(word)
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    result.push(word)
    if (result.length >= MAX_CUSTOM_WORDS) break
  }
  return result
}

/**
 * Returns true when `message` contains a default banned word or one of
 * `compiledCustom` (already normalised with compileWords).
 */
function containsBannedWord(message, compiledCustom = []) {
  let text = normalizeForMatch(message)
  if (!text) return false
  for (const allowed of NORMALIZED_ALLOWED) {
    if (text.includes(allowed)) text = text.split(allowed).join('')
  }
  for (const word of COMPILED_DEFAULTS) {
    if (text.includes(word)) return true
  }
  for (const word of compiledCustom) {
    if (text.includes(word)) return true
  }
  return false
}

module.exports = {
  DEFAULT_BANNED_WORDS,
  ALLOWED_PHRASES,
  MAX_CUSTOM_WORDS,
  MAX_WORD_LENGTH,
  normalizeForMatch,
  compileWords,
  sanitizeCustomWords,
  containsBannedWord,
}
