const UNSAFE_PATH_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor'])
const ARRAY_INDEX_PATTERN = /^(?:0|[1-9]\d*)$/

function isObjectLike(value: unknown): value is Record<PropertyKey, any> {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

function hasOwn(target: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(target, key)
}

function normalizeBracketKey(raw: string): string {
  const trimmed = raw.trim()
  const quote = trimmed[0]
  if ((quote === "'" || quote === '"') && trimmed.endsWith(quote)) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function toPathKeys(path: string): string[] {
  const keys: string[] = []
  let current = ''
  const pushCurrent = () => {
    if (current !== '') {
      keys.push(current)
      current = ''
    }
  }
  for (let i = 0; i < path.length; i++) {
    const char = path[i]
    if (char === '.') {
      pushCurrent()
      continue
    }
    if (char === '[') {
      const end = path.indexOf(']', i + 1)
      if (end !== -1) {
        pushCurrent()
        keys.push(normalizeBracketKey(path.slice(i + 1, end)))
        i = end
        continue
      }
    }
    current += char
  }
  pushCurrent()
  return keys
}

function isArrayIndex(key: string): boolean {
  return ARRAY_INDEX_PATTERN.test(key) && Number(key) < 4294967295
}

interface PathMeta {
  keys: string[]
  unsafe: boolean
  indexFlags: boolean[]
}

// 路径解析结果缓存：get/set 在热循环里反复解析同一个 path 时避免重复扫描字符串
const PATH_CACHE_LIMIT = 1000
const pathMetaCache = new Map<string, PathMeta>()

function getPathMeta(path: string): PathMeta {
  const cached = pathMetaCache.get(path)
  if (cached !== undefined) {
    return cached
  }
  const keys = toPathKeys(path)
  const meta: PathMeta = {
    keys,
    unsafe: keys.some(key => UNSAFE_PATH_SEGMENTS.has(key)),
    indexFlags: keys.map(key => isArrayIndex(key)),
  }
  if (pathMetaCache.size >= PATH_CACHE_LIMIT) {
    // 淘汰最旧的一条，而不是清空整个缓存：低代码场景可能有上千个不同 path
    const oldest = pathMetaCache.keys().next().value
    if (oldest !== undefined) {
      pathMetaCache.delete(oldest)
    }
  }
  pathMetaCache.set(path, meta)
  return meta
}

/**
 * 按路径读取对象属性，只读取**自有属性**
 *
 * 路径支持 `a.b`、`a[0].b`、`a['b.c']` 形式。
 * `__proto__` / `prototype` / `constructor` 段、以及原始类型的属性穿透一律返回 `defaultValue`；
 * 路径为空时返回 `source` 本身。
 *
 * @param source 源对象
 * @param path 属性路径，数组下标用 `[]`，如 `'list[0].name'`
 * @param defaultValue 取不到时的返回值，默认 `undefined`
 * @example
 * get({ a: { b: 1 } }, 'a.b')          // 1
 * get({ a: [{ b: 1 }] }, 'a[0].b')     // 1
 * get({}, 'a.b', 0)                    // 0
 * get({}, '__proto__')                 // undefined（不会泄漏原型）
 */
export function get<T extends object>(source: T, path: string, defaultValue: any = undefined) {
  const { keys, unsafe } = getPathMeta(path)
  if (keys.length === 0) {
    return source
  }
  let current: unknown = source
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]
    // 常规路径跳过每段的 unsafe 检查；含危险段的路径走慢速分支，保持原有语义
    if (unsafe) {
      if (UNSAFE_PATH_SEGMENTS.has(key) || !isObjectLike(current) || !hasOwn(current, key)) {
        return defaultValue
      }
    } else if (!isObjectLike(current) || !hasOwn(current, key)) {
      return defaultValue
    }
    current = current[key]
  }
  return current === undefined ? defaultValue : current
}

/**
 * 按路径写入对象属性
 *
 * 中间层级不存在时自动创建：下一段是数字下标时创建数组，否则创建普通对象。
 * 已存在的中间层如果类型不匹配（原始值 / 空对象但需要数组）会被替换。
 * 路径包含 `__proto__` / `prototype` / `constructor` 时抛出 `TypeError`。
 *
 * @param source 源对象（原地修改）
 * @param path 属性路径，规则同 {@link get}
 * @param value 要写入的值
 * @example
 * const obj: any = {}
 * set(obj, 'a.b', 1)     // obj => { a: { b: 1 } }
 * set(obj, 'list[0]', 2) // obj => { list: [2] }
 */
export function set<T extends object>(source: T, path: string, value: any): void {
  const { keys, unsafe, indexFlags } = getPathMeta(path)
  if (keys.length === 0) {
    return
  }
  if (unsafe) {
    for (const key of keys) {
      if (UNSAFE_PATH_SEGMENTS.has(key)) {
        throw new TypeError(`set: unsafe path segment "${key}"`)
      }
    }
  }
  const lastIndex = keys.length - 1
  const lastKey = keys[lastIndex]
  const lastIsIndex = indexFlags[lastIndex]
  let target: any = source
  for (let i = 0; i < lastIndex; i++) {
    const key = keys[i]
    const nextIsIndex = indexFlags[i + 1]
    let next = target[key]
    if (!isObjectLike(next)) {
      next = nextIsIndex ? [] : {}
      target[key] = next
    } else if (nextIsIndex && !Array.isArray(next) && Object.keys(next).length === 0) {
      next = []
      target[key] = next
    }
    target = next
  }
  if (Array.isArray(target) && lastIsIndex) {
    target[Number(lastKey)] = value
  } else {
    target[lastKey] = value
  }
}

/**
 * 浅合并：把 `source` 的自有属性写入 `target`
 *
 * 默认忽略 `undefined`；传 `{ overwriteUndefined: true }` 时按 `Object.assign` 语义
 * 用 `undefined` 覆盖目标值。`__proto__` / `prototype` / `constructor` 会被跳过，
 * 避免原型污染。原地修改 `target` 并返回它，值不做递归合并。
 *
 * @param target 目标对象
 * @param source 来源对象
 * @param options 合并选项
 * @example
 * merge({ a: 1 }, { a: undefined, b: 2 })                          // { a: 1, b: 2 }
 * merge({ a: 1 }, { a: undefined }, { overwriteUndefined: true })  // { a: undefined }
 */
export function merge<T extends object>(target: T, source: Partial<T>, options: MergeOptions = {}): T {
  const overwriteUndefined = options.overwriteUndefined ?? false
  for (const key of Object.keys(source)) {
    if (UNSAFE_PATH_SEGMENTS.has(key)) {
      continue
    }
    const value = (source as Record<string, unknown>)[key]
    if (value !== undefined || overwriteUndefined) {
      ;(target as Record<string, unknown>)[key] = value
    }
  }
  return target
}

export interface MergeOptions {
  /** 是否用 `undefined` 覆盖目标对象的已有值，默认 `false`（忽略） */
  overwriteUndefined?: boolean
}

/**
 * 按对象的某个字段去重，保留首次出现的元素
 *
 * 数字/字符串 key 用无原型对象做哈希（比 Set 快 2~3 倍），
 * 其它类型（symbol / 对象 / bigint / boolean / null / undefined）退回 Set，语义与 Set 一致。
 *
 * @param arr 源数组
 * @param key 用于判重的字段
 * @example
 * uniq([{ id: 1 }, { id: 1 }, { id: 2 }], 'id')  // [{ id: 1 }, { id: 2 }]
 */
export function uniq<T>(arr: T[], key: keyof T) {
  const result: T[] = []
  const numbers = Object.create(null) as Record<number, 1>
  const strings = Object.create(null) as Record<string, 1>
  let others: Set<unknown> | undefined

  for (let i = 0; i < arr.length; i++) {
    const item = arr[i]
    const value = item[key]
    if (typeof value === 'number') {
      if (numbers[value] === 1) {
        continue
      }
      numbers[value] = 1
    } else if (typeof value === 'string') {
      if (strings[value] === 1) {
        continue
      }
      strings[value] = 1
    } else {
      if (others === undefined) {
        others = new Set()
      }
      if (others.has(value)) {
        continue
      }
      others.add(value)
    }
    result.push(item)
  }

  return result
}

/**
 * 把单个值包装成数组
 *
 * `null`/`undefined` 返回 `[]`，数组原样返回，其余包成单元素数组。
 *
 * @example
 * toArray(null)     // []
 * toArray(1)        // [1]
 * toArray([1, 2])   // [1, 2]
 */
export function toArray<T>(val: T) {
  if (val === undefined || val === null) {
    return []
  }
  if (Array.isArray(val)) return val
  return [val]
}

/**
 * 转布尔值
 *
 * 字符串仅 `'true'`（忽略大小写）为 `true`，其余一律走 `!!` 转换。
 *
 * @example
 * toBoolean('TRUE')  // true
 * toBoolean('no')    // false（非 'true' 字符串）
 * toBoolean(0)       // false
 */
export function toBoolean(value?: unknown) {
  if (typeof value === 'string') {
    return value.toLowerCase() === 'true'
  }
  return !!value
}

/**
 * 返回值的内部类型字符串，等价于 `Object.prototype.toString` 的标签
 *
 * @example
 * toTypeString([])     // 'Array'
 * toTypeString({})     // 'Object'
 * toTypeString(null)   // 'Null'
 */
export function toTypeString(val: unknown): string {
  return Object.prototype.toString.call(val).slice(8, -1)
}

/**
 * 判断是否为空值
 *
 * 默认 `undefined`、`null`、`''`、`[]`、`{}` 视为空，函数一律视为非空。
 * 传 `{ emptyObject: false }` 时 `{}` 不再视为空（用于需要区分“未设置”和“空对象”的场景）。
 *
 * @param val 待判断的值
 * @param options 判定选项
 * @example
 * isEmptyValue([])                            // true
 * isEmptyValue({})                            // true
 * isEmptyValue({}, { emptyObject: false })    // false
 * isEmptyValue('')                            // true
 * isEmptyValue(() => {})                      // false
 */
export function isEmptyValue<T>(val: T, options: IsEmptyValueOptions = {}) {
  const emptyObject = options.emptyObject ?? true
  if (Array.isArray(val)) {
    return val.length === 0
  }
  if (toTypeString(val) === 'Object') {
    return emptyObject && Object.keys(val as object).length === 0
  }
  if (typeof val === 'function') {
    return false
  }
  return val === undefined || val === null || val === ''
}

export interface IsEmptyValueOptions {
  /** `{}` 是否视为空，默认 `true` */
  emptyObject?: boolean
}

interface TreeNode<T> {
  [key: string]: any
  children?: TreeNode<T>[]
}

/**
 * 扁平数组转树（单遍循环）
 *
 * 通过 `key`/`parent` 建立父子关系，无父节点或父节点不存在的元素作为根节点。
 * 只遍历一次：父节点尚未出现时先建占位节点，遇到本体再补字段，因此子节点先于父节点也支持。
 *
 * @param arr 扁平数组
 * @param options 关系配置
 * @param options.key 主键字段
 * @param options.parent 父级字段
 * @param options.children 子节点字段名
 * @example
 * toTree(
 *   [{ id: 1, pid: null }, { id: 2, pid: 1 }],
 *   { key: 'id', parent: 'pid', children: 'children' },
 * )
 * // [{ id: 1, pid: null, children: [{ id: 2, pid: 1, children: [] }] }]
 */
export function toTree<T>(
  arr: T[],
  options: {
    key: string
    parent: string
    children: string
  },
): TreeNode<T>[] {
  const { key, parent, children } = options
  const nodes = new Map<any, TreeNode<T>>()
  const tree: TreeNode<T>[] = []

  for (let i = 0; i < arr.length; i++) {
    const item = arr[i]
    const id = item[key as keyof T]
    let node = nodes.get(id)
    if (node === undefined) {
      node = { ...item, [children]: [] } as TreeNode<T>
      nodes.set(id, node)
    } else {
      // 作为父节点被提前引用的占位节点：补齐字段，但保留已挂载的子节点
      const mounted = node[children]
      Object.assign(node, item)
      node[children] = mounted
    }

    const parentKey = item[parent as keyof T]
    if (parentKey === undefined || parentKey === null || parentKey === '') {
      tree.push(node)
    } else {
      let parentNode = nodes.get(parentKey)
      if (parentNode === undefined) {
        parentNode = { [key]: parentKey, [children]: [] } as TreeNode<T>
        nodes.set(parentKey, parentNode)
      }
      ;(parentNode[children] as TreeNode<T>[]).push(node)
    }
  }

  return tree
}

/**
 * 递归展开树为扁平数组，节点自身会被保留（迭代实现，避免深树爆栈）
 *
 * @param tree 树节点数组
 * @param children 子节点字段名，默认 `'children'`
 */
export function flattenList<T>(tree: TreeNode<T>[], children = 'children'): T[] {
  const result: T[] = []
  const stack: TreeNode<T>[] = tree.slice().reverse()
  while (stack.length) {
    const node = stack.pop() as TreeNode<T>
    result.push(node as T)
    const kids = node[children] as TreeNode<T>[] | undefined
    if (kids) {
      // 逆序入栈，保证出栈顺序仍是先序遍历
      for (let i = kids.length - 1; i >= 0; i--) {
        stack.push(kids[i])
      }
    }
  }
  return result
}

/** {@link flattenList} 的别名 */
export const treeToList = flattenList

/**
 * 深度优先查找第一个满足条件的节点
 *
 * @param arr 树节点数组
 * @param callbackfn 判定函数
 * @param children 子节点字段名，默认 `'children'`
 * @example
 * findNode(tree, node => node.id === 2)
 */
export function findNode<T>(
  arr: T[],
  callbackfn: (item: T) => boolean,
  children: keyof T = 'children' as keyof T,
): T | undefined {
  const stack: T[] = []
  for (let i = arr.length - 1; i >= 0; i--) {
    stack.push(arr[i])
  }
  while (stack.length > 0) {
    const item = stack.pop() as T
    if (callbackfn(item)) {
      return item
    }
    const kids = item[children]
    if (Array.isArray(kids)) {
      for (let i = kids.length - 1; i >= 0; i--) {
        stack.push(kids[i] as T)
      }
    }
  }
  return undefined
}

// 解码：`+` 视为空格，`%xx` 解码；非法编码原样返回，不抛错
function decodeParam(value: string): string {
  if (!value) return ''
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}

// 可选：把 'true'/'false'（忽略大小写）转成布尔，其余保持字符串
function toParamValue(value: string, useBoolean: boolean): string | boolean {
  if (useBoolean) {
    const lower = value.toLowerCase()
    if (lower === 'true') return true
    if (lower === 'false') return false
  }
  return value
}

/**
 * 解析 URL 查询参数为普通对象（纯字符串切分，不依赖 `URL` 构造器）
 *
 * 取 `?` 与 `#` 之间的部分，按 `&`、`=` 切分；`%xx` 会解码、`+` 视为空格；
 * 同名参数保留最后一个；无 `=` 的参数值为 `''`；无查询串返回 `{}`。
 *
 * @param url URL 或带查询串的路径
 * @param options 可选配置
 * @param options.boolean 为 `true` 时把 `'true'`/`'false'`（忽略大小写）转成布尔，默认 `false`
 * @example
 * getUrlParams('https://a.com?x=1&y=2')                 // { x: '1', y: '2' }
 * getUrlParams('/api/list?page=2')                      // { page: '2' }
 * getUrlParams('?a=1&a=2')                               // { a: '2' }
 * getUrlParams('?on=true&off=false', { boolean: true }) // { on: true, off: false }
 */
export function getUrlParams(url: string, options?: { boolean?: false }): Record<string, string>
export function getUrlParams(url: string, options: { boolean: true }): Record<string, string | boolean>
export function getUrlParams(url: string, options: { boolean?: boolean }): Record<string, string | boolean>
export function getUrlParams(url: string, options: { boolean?: boolean } = {}): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {}
  if (!url) {
    return result
  }

  // 先截掉 hash，避免 `#` 里的 `?` 被误当成查询串
  const hashIndex = url.indexOf('#')
  const withoutHash = hashIndex === -1 ? url : url.slice(0, hashIndex)
  const queryIndex = withoutHash.indexOf('?')
  if (queryIndex === -1) {
    return result
  }

  const query = withoutHash.slice(queryIndex + 1)
  if (!query) {
    return result
  }

  const useBoolean = options.boolean === true
  for (const pair of query.split('&')) {
    if (!pair) {
      continue
    }
    const eqIndex = pair.indexOf('=')
    const key = eqIndex === -1 ? pair : pair.slice(0, eqIndex)
    const value = eqIndex === -1 ? '' : pair.slice(eqIndex + 1)
    result[decodeParam(key)] = toParamValue(decodeParam(value), useBoolean)
  }

  return result
}
