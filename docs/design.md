# 设计与二次封装指南

> 面向业务接入方。本文说明本库的**设计取舍**和**必须由业务二次包装的地方**。
> 很多“看起来像不够智能”的行为是刻意设计，不是 bug；业务语义请在自己的封装层实现，不要直接改库。

## 1. 设计原则

1. **纯工具，不做业务判断**：库只做“动作”（读、写、合并、格式化、聚合），不猜业务意图。
2. **失败可预期，不随意抛错**：取值型返回 `null`，数值型返回 `NaN`，字符串型返回 `''`。
   只有**安全违规**（`set` 写入不安全路径段、`storage` 遇到损坏 JSON）会抛异常。
3. **安全优先**：
   - `get`/`set` 只操作自有属性，拒绝 `__proto__` / `prototype` / `constructor`；
   - `highlight` 默认转义 HTML，防止 `v-html` XSS。
4. **可配置而非硬编码**：`merge`、`isEmptyValue` 提供 options，业务按需切换语义。
5. **零隐式副作用**：除 `set`/`merge` 原地修改、`useStorage`/`useSearch` 依赖运行时外，其余都是纯函数。
6. **ESM-only、tree-shakable**：产物为 `dist/*.mjs` + `.d.mts`，目标 `es2015`；`vue` 是可选 peer。

## 2. 通用约定

| 场景 | 约定 |
| --- | --- |
| 失败返回值 | 取值型 `null`（`parseDate`、`getStorage`）、数值型 `NaN`、字符串型 `''` |
| 空值 | `undefined` / `null` 一律当“没传”处理 |
| 入参修改 | `set` / `merge` **原地修改**；其余函数不修改入参 |
| 异常 | 只有安全违规和存储数据损坏会抛；日期、聚合、搜索不会抛 |
| 类型 | 完整 `.d.mts`；`get` 的返回类型是 `any`（路径无法静态推导），业务需自行收窄 |
| 模块格式 | 纯 ESM，不支持 `require()`；老工具链请用打包器 |

## 3. 各模块的设计边界与二次封装

### 3.1 `get` / `set`（路径读写）

**设计行为**

| 行为 | 说明 |
| --- | --- |
| 只读自有属性 | 原型链上的属性一律读不到（安全设计） |
| 危险路径段 | `__proto__` / `prototype` / `constructor` → `get` 返回 `defaultValue`，`set` 抛 `TypeError` |
| 原始类型穿透 | `get({ s: 'abc' }, 's.length')` → `defaultValue`，不会读 `'abc'` 的包装对象 |
| 空路径 | `get(obj, '')` 返回 `obj` 本身 |
| 路径语法 | `a.b`、`a[0].b`、`a[b]`、`a['b.c']` |
| `set` 建数组 | 下一段是数字下标时创建数组，否则创建普通对象 |
| `set` 中间层 | 原始值会被替换成对象/数组；已有的非空对象不会被强转 |
| 返回值 | `set` 返回 `void`；`get` 取到 `undefined` 时返回 `defaultValue` |

**业务可能需要二次封装的地方**

```ts
// 1) 类型收窄：get 的返回值是 any，业务层按 schema 收窄
function getString(obj: unknown, path: string, fallback = ''): string {
  const value = get(obj as object, path)
  return typeof value === 'string' ? value : fallback
}

// 2) 需要读原型链/继承属性（只适用于完全可信的数据，不要用于用户输入）
function inheritedGet(obj: unknown, path: string, fallback?: unknown): unknown {
  const keys = path.split('.').filter(Boolean)
  let current: any = obj
  for (const key of keys) {
    if (current == null) return fallback
    current = current[key]
  }
  return current === undefined ? fallback : current
}

// 3) 需要“路径不存在就报错”而不是返回默认值
function requirePath<T>(obj: object, path: string): T {
  const value = get(obj, path)
  if (value === undefined) throw new Error(`missing path: ${path}`)
  return value as T
}
```

### 3.2 `merge`（浅合并）

**设计行为**

- 默认**忽略 `undefined`**（与 `Object.assign` 相反），避免把已有值冲掉；
- 只做浅合并，不递归；
- 原地修改并返回 `target`；
- 跳过不安全键（防止原型污染）。

**二次封装**

```ts
// 需要 Object.assign 语义
merge(target, source, { overwriteUndefined: true })

// 需要深合并：自己实现，或使用 es-toolkit 的 merge
function deepMerge<T extends Record<string, any>>(target: T, source: Record<string, any>): T {
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      target[key] ??= {}
      deepMerge(target[key], value)
    } else if (value !== undefined) {
      target[key] = value
    }
  }
  return target
}
```

### 3.3 `isEmptyValue` / `toBoolean` / `toArray` / `toTypeString`

| API | 设计行为 | 业务若不符 |
| --- | --- | --- |
| `isEmptyValue(v)` | 默认 `undefined`/`null`/`''`/`[]`/`{}` 为空，函数非空 | `isEmptyValue(v, { emptyObject: false })`：`{}` 不算空 |
| `toBoolean(v)` | 字符串**只有 `'true'`**（忽略大小写）为 `true`；其余走 `!!` | 需要 JS 语义：直接用 `!!` / `Boolean(v)` |
| `toArray(v)` | `null`/`undefined` → `[]`，数组原样，其余包装 | 需要“空字符串也变 `[]`”：自己包一层 |
| `toTypeString(v)` | 返回 `Object.prototype.toString` 的标签 | 无 |

```ts
// 表单/查询参数里“字符串 false 要当 false”的场景
function formBoolean(value: unknown): boolean {
  if (typeof value === 'string') return value.toLowerCase() === 'true'
  return !!value
}
```

### 3.4 `normalizeUnit`（CSS 单位）

**设计行为**

| 输入 | 输出 |
| --- | --- |
| `10` / `'1.5'` | `'10px'` / `'1.5px'`（默认单位可传参） |
| `'10rem'` / `'100%'` / `'auto'` / `'calc(...)'` | **原样返回**（不吞单位，不换算） |
| `null` / `undefined` / `''` / `NaN` / `Infinity` | `''` |

注意：**本库不做单位换算**（`10rem` 不会变成 `160px`），因为换算依赖当前 `font-size` / 视口，属于业务上下文。

**二次封装**

```ts
// 只接受 px，不合法时回退
function toPxOr(value: number | string | null | undefined, fallback = '0px'): string {
  const normalized = normalizeUnit(value)
  return /^-?\d+(?:\.\d+)?px$/.test(normalized) ? normalized : fallback
}

// 需要 rem → px：自己传根字号
function remToPx(value: number, rootFontSize = 16): string {
  return normalizeUnit(value * rootFontSize)
}
```

### 3.5 `sum` / `avg` / `getMaxNumber` / `getMinNumber`

**设计行为**

- 支持两种调用：`sum(1, 2, 3)` 与 `sum(arr, 'field')`；
- **跳过非数值项**（`undefined`、`null`、`''`、`NaN`、`Infinity`），不抛错、不产生 `NaN`；
- `avg` 按**有效数值个数**平均；没有有效值时返回 `NaN`；
- 空数组：`sum` → `0`，`getMaxNumber` → `-Infinity`，`getMinNumber` → `Infinity`；
- 使用 JS 浮点数，不做精度处理。

**二次封装**

```ts
// 金额：按分聚合，避免 0.1 + 0.2
function sumMoney(values: number[]): number {
  return Math.round(sum(values) * 100) / 100
}

// 希望“脏数据就报错”而不是静默跳过
function sumStrict(values: unknown[]): number {
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`invalid number: ${v}`)
  }
  return sum(values as number[])
}
```

### 3.6 `createId`

- 基于 `nanoid`，默认 21 位，字母 + 数字（不含 `-`/`_`）；
- 可传长度、自定义字符集、是否允许特殊字符；
- **唯一性是概率保证**，不是数据库唯一约束的替代品；业务侧仍要加唯一索引/重试。

```ts
const userId = () => `u_${createId(16)}`
const orderNo = () => `O${Date.now()}${createId(8)}`
```

### 3.7 `useStorage`

| 设计行为 | 说明 |
| --- | --- |
| 浏览器专用 | 直接访问 `localStorage`/`sessionStorage`，SSR 下会抛 `ReferenceError` |
| JSON 序列化 | 存 `{ value, timestamp }`；`Date` 变成字符串，`undefined` 会丢失 |
| 未命中 | `getStorage` 返回 `null` |
| 损坏数据 | `JSON.parse` 会抛异常，业务需自己 try/catch |
| 配额 | 写入超限由浏览器抛异常，本库不处理 |

```ts
// SSR 安全包装
const storage = typeof window === 'undefined'
  ? { getStorage: () => null, setStorage: () => {} }
  : useStorage({ prefix: 'app_' })

// 容错读取
function safeGet<T>(key: string, fallback: T): T {
  try {
    return storage.getStorage<T>(key) ?? fallback
  }
  catch {
    return fallback
  }
}
```

### 3.8 `searchList` / `highlight` / `useSearch`

- `searchList`：`fields` 必填；子串匹配，**不做相关度排序**；`limit` 限制条数；`null` 字段跳过。
- `highlight`：返回 HTML 字符串，配合 `v-html`；**默认转义**，`escape: false` 只在你已自行消毒时使用。
- `useSearch`：Vue composable，依赖 `vue` peer；`debounce` 由 `es-toolkit` 实现，组件销毁时自动 abort。

```ts
// 需要相关度/分词/拼音：业务层自己排序，或用全文搜索库
const results = searchList(list, keyword, { fields: ['name'] })
  .sort((a, b) => score(b) - score(a))

// 使用 v-html 时保持默认 escape；不要对用户输入传 escape: false
const html = highlight(item.text, keyword)
```

### 3.9 `date` / `Calendar`

- 日期入参统一为 `DateInput = string | number | Date | Dayjs | null | undefined`；
- 非法输入：取值函数返回 `null`，数值函数返回 `NaN`，字符串函数返回 `''`；
- 基于 `dayjs`，已在内部注册常用插件；**使用本地时区，不做时区转换**；
- `Calendar` 固定 6×7 月视图，含农历/节气/节日；节日数据覆盖有限，业务自定义节日请自己合并。

```ts
// 需要固定时区/UTC：业务层自行转换后再传入
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'
dayjs.extend(utc)
const beijing = dayjs(input).utcOffset(8)
```

### 3.10 `vue` 子路径

- `vue` 是可选 peer，仅 `@eivmosn/utils/vue` 入口使用；
- `useSearch` 必须在 Vue setup 作用域内调用；
- `data` 支持 ref/getter；`results` 是 `shallowRef`，不要直接修改内部对象；
- 高亮结果配合 `v-html` 时保持默认转义。

## 4. 升级与兼容策略

- 遵循 SemVer：**语义变更走 major**，新增 options/新增函数走 minor。
- `1.0.0` 是首个发布版本；发布前发现的语义问题会直接修正，不做兼容层。
- 本库不提供“业务兼容层”；业务方通过**二次封装 + 锁版本**保证稳定。
- 替换/迁移时的行为差异，见 README 的「从其他实现迁移」表。

## 5. FAQ：这些不是 bug

**Q：为什么 `get` 读不到原型链上的属性？**
A：路径函数暴露给业务/脚本，读原型会泄漏 `constructor`、`__proto__` 等，属于安全风险。需要继承属性请用可信数据 + 自己的 `inheritedGet`。

**Q：为什么 `normalizeUnit('10rem')` 不变成 `160px`？**
A：换算依赖根字号/视口，属于业务上下文；库只负责补单位、保留原值。

**Q：为什么 `sum` 遇到脏数据是跳过，不是报错？**
A：聚合函数面向报表/展示，跳过脏数据比整个页面报错更实用。需要严格校验请用 `sumStrict` 包装。

**Q：为什么 `merge` 忽略 `undefined`？**
A：避免“补丁数据把已有值冲成 undefined”。需要 `Object.assign` 语义时传 `{ overwriteUndefined: true }`。

**Q：为什么 `isEmptyValue({})` 是空？**
A：`{}` 在多数业务里等价于“没有数据”。需要区分“未设置”和“空对象”时传 `{ emptyObject: false }`。

**Q：为什么 `toBoolean('false')` 是 `false`？**
A：为了处理表单/URL 里的字符串布尔值；与 `!!'false'` 不同是刻意的。需要 JS 语义直接用 `!!`。

**Q：为什么 `set` 遇到 `__proto__` 直接抛错？**
A：防止原型污染。路径来自用户输入时，抛错比静默写入更安全。

**Q：为什么 `highlight` 返回 HTML 字符串？**
A：为了配合 Vue 的 `v-html` 渲染。它默认转义，但 `v-html` 本身有 XSS 风险，不要对不可信内容关闭 escape。
