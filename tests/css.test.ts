import { describe, expect, it } from 'vitest'
import { normalizeUnit } from '../src/css'

describe('normalizeUnit', () => {
  it('数字补默认单位 px', () => {
    expect(normalizeUnit(10)).toBe('10px')
  })

  it('自定义单位', () => {
    expect(normalizeUnit(1.5, 'em')).toBe('1.5em')
    expect(normalizeUnit('1.5', 'rem')).toBe('1.5rem')
  })

  it('已有单位 / 合法 CSS 值原样保留', () => {
    expect(normalizeUnit('1.5rem')).toBe('1.5rem')
    expect(normalizeUnit('100%')).toBe('100%')
    expect(normalizeUnit('calc(100% - 8px)')).toBe('calc(100% - 8px)')
    expect(normalizeUnit('auto')).toBe('auto')
  })

  it('null / undefined / 空字符串 / 非有限数字返回空字符串', () => {
    expect(normalizeUnit(null)).toBe('')
    expect(normalizeUnit(undefined)).toBe('')
    expect(normalizeUnit('')).toBe('')
    expect(normalizeUnit('   ')).toBe('')
    expect(normalizeUnit(Number.NaN)).toBe('')
    expect(normalizeUnit(Number.POSITIVE_INFINITY)).toBe('')
  })
})
