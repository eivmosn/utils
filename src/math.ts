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

/**
 * 单遍遍历所有有效数值，避免为聚合分配中间数组
 *
 * `first` 是数组时按 `(arr, field?)` 处理；否则按变参 `(n1, n2, ...)` 处理。
 */
function eachNumber(first: unknown, rest: readonly unknown[], visit: (value: number) => void): void {
  if (Array.isArray(first)) {
    const field = rest[0] as string | undefined
    if (field === undefined) {
      for (let i = 0; i < first.length; i++) {
        const value = toFiniteNumber(first[i])
        if (value !== undefined) {
          visit(value)
        }
      }
    } else {
      for (let i = 0; i < first.length; i++) {
        const value = toFiniteNumber((first[i] as any)?.[field])
        if (value !== undefined) {
          visit(value)
        }
      }
    }
    return
  }

  const head = toFiniteNumber(first)
  if (head !== undefined) {
    visit(head)
  }
  for (let i = 0; i < rest.length; i++) {
    const value = toFiniteNumber(rest[i])
    if (value !== undefined) {
      visit(value)
    }
  }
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
  let total = 0
  eachNumber(first, rest, value => {
    total += value
  })
  return total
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
  let total = 0
  let count = 0
  eachNumber(first, rest, value => {
    total += value
    count++
  })
  return count === 0 ? Number.NaN : total / count
}

/**
 * 取最大值
 *
 * 跳过非数值项；没有有效数值时返回 `-Infinity`。
 * 使用循环而不是 `Math.max(...values)`，大数组不会爆调用栈。
 *
 * @example
 * getMaxNumber([{ n: 1 }, { n: 2 }], 'n') // 2
 * getMaxNumber(1, 2, 3)                   // 3
 * getMaxNumber([1, undefined, 3])         // 3
 */
export function getMaxNumber(...numbers: number[]): number
export function getMaxNumber<T>(arr: readonly T[], field?: keyof T): number
export function getMaxNumber(first?: unknown, ...rest: unknown[]): number {
  let max = Number.NEGATIVE_INFINITY
  eachNumber(first, rest, value => {
    if (value > max) {
      max = value
    }
  })
  return max
}

/**
 * 取最小值
 *
 * 跳过非数值项；没有有效数值时返回 `Infinity`。
 * 使用循环而不是 `Math.min(...values)`，大数组不会爆调用栈。
 *
 * @example
 * getMinNumber([{ n: 1 }, { n: 2 }], 'n') // 1
 * getMinNumber(1, 2, 3)                   // 1
 * getMinNumber([1, undefined, 3])         // 1
 */
export function getMinNumber(...numbers: number[]): number
export function getMinNumber<T>(arr: readonly T[], field?: keyof T): number
export function getMinNumber(first?: unknown, ...rest: unknown[]): number {
  let min = Number.POSITIVE_INFINITY
  eachNumber(first, rest, value => {
    if (value < min) {
      min = value
    }
  })
  return min
}
