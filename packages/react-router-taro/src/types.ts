/** react-router v8 风格 API 的公共类型（适配层内部与对外共用） */

export type To = string | { pathname?: string; search?: string; hash?: string }

export interface NavigateOptions {
  /** 对应 Taro.redirectTo：关闭当前页再打开 */
  replace?: boolean
}

export type NavigateFunction = (
  to: To | number,
  options?: NavigateOptions,
) => Promise<unknown> | void

/** 对齐官方 Location（hash/state 在小程序下恒为空/null） */
export interface Location {
  pathname: string
  search: string
  hash: string
  state: unknown
  key: string
}

/** 对齐官方 NavigationType：POP=后退/switchTab、PUSH=navigateTo、REPLACE=redirectTo */
export type NavigationType = 'POP' | 'PUSH' | 'REPLACE'

/** 对齐官方 Navigation：适配层发起的导航状态（loader 执行态由 useRevalidator 反映） */
export interface Navigation {
  state: 'idle' | 'submitting' | 'loading'
  location?: Location
}

/** 对齐官方 Fetcher：不触发页面跳转地调用 loader / action（小程序无 HTML Form，故不含 Form） */
export interface Fetcher<T = unknown> {
  state: 'idle' | 'submitting' | 'loading'
  data?: T
  load(href: To): Promise<void>
  submit(json?: unknown, options?: { to?: To }): Promise<void>
}

export interface PathPattern {
  path: string
  caseSensitive?: boolean
  end?: boolean
}

export interface PathMatch {
  params: Record<string, string | string[]>
  pathname: string
  pathnameBase: string
  pattern: { path: string; caseSensitive: boolean; end: boolean }
}

export interface NavLinkRenderProps {
  isActive: boolean
  isPending: boolean
  isTransitioning: boolean
}

export type QueryValues = Partial<Record<string, string | number | string[]>>
/** query-string 的 parse 结果：重复键为数组 */
export type QueryParams = Record<string, string | string[]>
export type SetSearchParams = (
  next: QueryValues | string,
  options?: NavigateOptions,
) => Promise<unknown> | void

/* -------------------------------------------------------------------------- */
/* 数据模式：clientLoader / clientAction / middleware                          */
/* -------------------------------------------------------------------------- */

/**
 * 路由上下文：loader / action 的参数。
 *
 * 字段对齐 react-router v8 的 DataFunctionArgs（request / params / context / pattern / url），
 * 差异在于小程序运行时没有 Request / URL 实例：
 *   v8 的 request → 小程序用 path / search / query 表达
 *   v8 的 url    → 小程序给字符串（path + search）
 *   v8 的 context→ 保留同名：路由级共享状态，middleware 写入、loader / action 读
 *
 * 关于 query：v8 的 DataFunctionArgs 里**没有**顶层 query 字段，
 * v8 是在 loader / action 里自己从 `request.url` 解析的。
 * 小程序真机没有 URL / URLSearchParams 全局对象（开发者工具能跑、真机 undefined），
 * 所以这里直接给一个解析好的普通对象，等价于 v8 的 `url.searchParams`。
 *
 * 关于 params：v8 的 params 是**动态路径段**（`/teams/:teamId` → `params.teamId`），
 * 与 query 不是一回事；小程序页面在编译期注册、路径恒为静态，所以这里通常为空。
 */
export interface RouteContext {
  /** 页面路径，如 '/pages/detail/index' */
  path: string
  /** 查询串，带前导 '?' */
  search: string
  /** 完整位置（path + search）；v8 里是 URL 实例，小程序用字符串 */
  url: string
  /** 解析后的 query；等价 v8 的 url.searchParams（v8 自己从 request.url 解析） */
  query: QueryParams
  /** 动态路径段参数（对应 v8 的 params）；小程序静态页面表下通常为空 */
  params: Record<string, string>
  /** 路由级共享状态：middleware 写入，loader / action 可读（对应 v8 的 context） */
  context: Record<string, unknown>
}

/** clientLoader：页面数据加载，等价 react-router 的 client loader */
export type LoaderFunction = (ctx: RouteContext) => unknown | Promise<unknown>

/** clientAction：页面内动作提交，数据直接以 JSON 对象给出（对应 v8 的 request.json()） */
export type ActionFunction = (ctx: RouteContext & { json: unknown }) => unknown | Promise<unknown>

export interface RouteObject {
  /** 小程序页面路径，如 '/pages/detail/index' */
  path: string
  loader?: LoaderFunction
  action?: ActionFunction
  /** 仅作用于该页面的导航中间件 */
  middleware?: MiddlewareFunction[]
}

export interface MiddlewareContext {
  /** 导航目标，可被中间件改写 */
  to: To
  /** 导航来源 */
  from: { path: string; search: string }
  /** 路由级共享状态，中间件可写入（如登录态、权限信息） */
  state: Record<string, unknown>
  /** 放行并可选改写目标 */
  next: (to?: To) => void
}

/**
 * 中间件返回值：
 *   undefined / true  放行
 *   false             阻止导航
 *   字符串 / 对象     等价 next(返回值)，改写导航目标
 */
export type MiddlewareResult = void | boolean | To | Promise<void | boolean | To>

export type MiddlewareFunction = (ctx: MiddlewareContext) => MiddlewareResult

export type LoaderStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface LoaderState {
  status: LoaderStatus
  data?: unknown
  error?: unknown
  /** loader 返回的跳转目标（redirect() 的结果） */
  redirect?: { to: To; replace: boolean }
}
