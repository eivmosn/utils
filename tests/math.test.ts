import { describe, expect, it } from 'vitest'
import { avg, getMaxNumber, getMinNumber, sum } from '../src/math'

const list = [{ n: 1 }, { n: 2 }, { n: 3 }]
const empty: { n: number }[] = []

describe('math', () => {
  it('sum 求和（数组 + 字段）', () => {
    expect(sum(list, 'n')).toBe(6)
  })

  it('sum 支持数组根值与变参', () => {
    expect(sum([1, 2, 3])).toBe(6)
    expect(sum(1, 2, 3)).toBe(6)
    expect(sum()).toBe(0)
  })

  it('sum 跳过非数值项', () => {
    expect(sum([1, undefined, '', 2] as any[])).toBe(3)
    expect(sum([{ n: 1 }, undefined, { n: 2 }] as any[], 'n')).toBe(3)
  })

  it('avg 求平均（忽略非数值项）', () => {
    expect(avg(list, 'n')).toBe(2)
    expect(avg([1, 2, 3])).toBe(2)
    expect(avg([1, undefined, 3] as any[])).toBe(2)
    expect(avg([])).toBeNaN()
  })

  it('getMaxNumber / getMinNumber', () => {
    expect(getMaxNumber(list, 'n')).toBe(3)
    expect(getMinNumber(list, 'n')).toBe(1)
    expect(getMaxNumber(1, 2, 3)).toBe(3)
    expect(getMinNumber(1, 2, 3)).toBe(1)
    expect(getMaxNumber([1, undefined, 3] as any[])).toBe(3)
  })

  it('大数组最值不爆调用栈', () => {
    const large = Array.from({ length: 200_000 }, (_, i) => i % 1000)
    expect(getMaxNumber(large)).toBe(999)
    expect(getMinNumber(large)).toBe(0)
  })

  it('空数组边界', () => {
    expect(sum(empty, 'n')).toBe(0)
    expect(avg(empty, 'n')).toBeNaN()
    expect(getMaxNumber(empty, 'n')).toBe(Number.NEGATIVE_INFINITY)
    expect(getMinNumber(empty, 'n')).toBe(Number.POSITIVE_INFINITY)
  })
})
