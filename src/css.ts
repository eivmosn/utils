const NUMERIC_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i

/**
 * 给数值或数值字符串补上单位
 *
 * - 数字 / 纯数字字符串：追加 `unit`（默认 `'px'`）
 * - 已带单位或任意 CSS 值（`'10rem'`、`'100%'`、`'calc(...)'`、`'auto'`）：原样返回
 * - `null` / `undefined` / 空字符串 / `NaN` / `Infinity`：返回 `''`
 *
 * @param value 数值或 CSS 值字符串
 * @param unit 需要补的单位，默认 `'px'`
 * @example
 * normalizeUnit(10)           // '10px'
 * normalizeUnit('1.5', 'em')  // '1.5em'
 * normalizeUnit('1.5rem')     // '1.5rem'（保留原单位）
 * normalizeUnit('100%')       // '100%'
 * normalizeUnit('auto')       // 'auto'
 * normalizeUnit(null)         // ''
 */
export function normalizeUnit(value: string | number | null | undefined, unit = 'px'): string {
  if (value === null || value === undefined) {
    return ''
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? `${value}${unit}` : ''
  }
  const text = value.trim()
  if (text === '') {
    return ''
  }
  if (NUMERIC_PATTERN.test(text)) {
    return `${text}${unit}`
  }
  return text
}
