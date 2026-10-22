/**
 * 数值聚合工具
 *
 * 所有函数都支持两种调用方式：
 * - `sum(1, 2, 3)` / `avg(1, 2, 3)`：直接传入数值
 * - `sum(arr, 'field')` / `avg(arr, 'field')`：对数组的某个字段聚合
 *
 * 聚合时会**跳过非数值项**（`undefined`、`null`、`''`、`NaN`、`Infinity` 等），
 * 不会因为脏数据抛错或把结果污染成 `NaN`。
 */

function toFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function collectFromArray<T>(arr: readonly T[], field: keyof T | undefined): number[] {
  const values: number[] = []
  for (const item of arr) {
    const raw = field === undefined ? item : (item as any)?.[field]
    const value = toFiniteNumber(raw)
    if (value !== undefined) {
      values.push(value)
    }
  }
  return values
}

function collectFromArgs(args: readonly unknown[]): number[] {
  const values: number[] = []
  for (const arg of args) {
    const value = toFiniteNumber(arg)
    if (value !== undefined) {
      values.push(value)
    }
  }
  return values
}

function collectNumbers(first: unknown, rest: readonly unknown[]): number[] {
  if (Array.isArray(first)) {
    return collectFromArray(first, rest[0] as string | undefined)
  }
  return collectFromArgs([first, ...rest])
}

/**
 * 求和
 *
 * 跳过非数值项；空数组 / 无参数返回 `0`。
 *
 * @example
 * sum([{ n: 1 }, { n: 2 }], 'n') // 3
 * sum([1, 2, 3])                 // 6
 * sum(1, 2, 3)                   // 6
 * sum([1, undefined, '', 2])     // 3
 */
export function sum(...numbers: number[]): number
export function sum<T>(arr: readonly T[], field?: keyof T): number
export function sum(first?: unknown, ...rest: unknown[]): number {
  return collectNumbers(first, rest).reduce((acc, value) => acc + value, 0)
}

/**
 * 求平均
 *
 * 跳过非数值项；没有有效数值时返回 `NaN`（空数组同样）。
 *
 * @example
 * avg([{ n: 1 }, { n: 2 }], 'n') // 1.5
 * avg([1, 2, 3])                 // 2
 * avg([1, undefined, 3])         // 2
 * avg([])                        // NaN
 */
export function avg(...numbers: number[]): number
export function avg<T>(arr: readonly T[], field?: keyof T): number
export function avg(first?: unknown, ...rest: unknown[]): number {
  const values = collectNumbers(first, rest)
  if (values.length === 0) {
    return Number.NaN
  }
  return values.reduce((acc, value) => acc + value, 0) / values.length
}

/**
 * 取最大值
 *
 * 跳过非数值项；没有有效数值时返回 `-Infinity`。
 *
 * @example
 * getMaxNumber([{ n: 1 }, { n: 2 }], 'n') // 2
 * getMaxNumber(1, 2, 3)                   // 3
 * getMaxNumber([1, undefined, 3])         // 3
 */
export function getMaxNumber(...numbers: number[]): number
export function getMaxNumber<T>(arr: readonly T[], field?: keyof T): number
export function getMaxNumber(first?: unknown, ...rest: unknown[]): number {
  const values = collectNumbers(first, rest)
  return values.length === 0 ? Number.NEGATIVE_INFINITY : Math.max(...values)
}

/**
 * 取最小值
 *
 * 跳过非数值项；没有有效数值时返回 `Infinity`。
 *
 * @example
 * getMinNumber([{ n: 1 }, { n: 2 }], 'n') // 1
 * getMinNumber(1, 2, 3)                   // 1
 * getMinNumber([1, undefined, 3])         // 1
 */
export function getMinNumber(...numbers: number[]): number
export function getMinNumber<T>(arr: readonly T[], field?: keyof T): number
export function getMinNumber(first?: unknown, ...rest: unknown[]): number {
  const values = collectNumbers(first, rest)
  return values.length === 0 ? Number.POSITIVE_INFINITY : Math.min(...values)
}
