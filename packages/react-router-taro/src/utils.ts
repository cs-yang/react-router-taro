/**
 * 适配层内部工具：路径、query 与 tabBar 判定。
 * 单独成文件，避免 hooks / router / 组件之间形成循环依赖。
 */
import Taro from '@tarojs/taro'
import queryString from 'query-string'
import type { QueryParams, QueryValues, RouteContext, To } from './types'

/** 小程序与 H5 页面栈的 route 都不带前导斜杠，这里统一补上 '/' */
export function currentPathname(): string {
  const pages = Taro.getCurrentPages()
  const route = pages[pages.length - 1]?.route
  return route ? `/${route.replace(/^\/+/, '')}` : '/'
}

/** 当前页面的路由参数（小程序 Page 实例 / H5 路由实例上的 options） */
export function currentPageOptions(): Record<string, string> {
  const pages = Taro.getCurrentPages()
  const options = pages[pages.length - 1]?.options ?? {}
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(options)) {
    if (value === undefined || value === null) continue
    out[key] = String(value)
  }
  return out
}

export function normalizePath(path: string): string {
  const withSlash = path.startsWith('/') ? path : `/${path}`
  return withSlash === '/' ? '/' : withSlash.replace(/\/+$/, '')
}

/** 小程序 URL 没有 hash 概念，拼接时丢弃 */
export function toUrl(to: To): string {
  if (typeof to === 'string') return to.split('#')[0]
  const pathname = normalizePath(to.pathname ?? currentPathname())
  const search = to.search ? (to.search.startsWith('?') ? to.search : `?${to.search}`) : ''
  return `${pathname}${search.split('#')[0]}`
}

/** 解析查询串，重复键收敛为数组 */
export function parseQuery(search: string): QueryParams {
  const parsed = queryString.parse(search, { sort: false })
  const out: QueryParams = {}
  for (const [key, value] of Object.entries(parsed)) {
    out[key] = Array.isArray(value) ? value.map(item => item ?? '') : (value ?? '')
  }
  return out
}

/** 小程序 query 对象已是解码后的键值对，只需滤掉 undefined */
export function toQueryParams(params: Partial<Record<string, string>> | undefined): QueryParams {
  const out: QueryParams = {}
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined) out[key] = value
  }
  return out
}

/** 序列化查询参数，保留参数顺序 */
export function stringifyQuery(params: QueryValues): string {
  return queryString.stringify(params, { sort: false })
}

/**
 * loader 缓存键：过滤 Taro 注入的 stamp / $taroTimestamp，并按参数名排序，
 * 保证当前页 useLocation 与 router.revalidate 算出同一个 key。
 */
export function loaderKey(pathname: string, search: string): string {
  const query = parseQuery(search.replace(/^\?/, ''))
  delete query.stamp
  delete query.$taroTimestamp
  const sorted: QueryValues = {}
  for (const key of Object.keys(query).sort()) sorted[key] = query[key]
  const qs = stringifyQuery(sorted)
  return `${normalizePath(pathname)}${qs ? `?${qs}` : ''}`
}

/** tabBar 页面清单由 app.tsx 在 onLaunch 时写入 globalData，小程序与 H5 均通过 Taro.getApp() 读取 */
export function isTabBarPage(pathname: string): boolean {
  const app = Taro.getApp?.()
  const list = app?.globalData?.tabBarList
  return Array.isArray(list) && list.includes(pathname)
}

/**
 * 组装 loader / action 的参数。
 *
 * router.load 与 useRouteMatchInternal 都走这里，保证同一个路由在两处拿到的 ctx 一致
 * （context 指向同一个 router.state 对象，middleware 写入后 loader 立即能读到）。
 */
export function buildRouteContext(
  pathname: string,
  search: string,
  context: Record<string, unknown> = {},
): RouteContext {
  return {
    path: pathname,
    search,
    url: `${pathname}${search}`,
    query: parseQuery(search.replace(/^\?/, '')),
    params: {},
    context,
  }
}

/* -------------------------------------------------------------------------- */
/* redirect：在 loader / action 里触发跳转（对齐 react-router v8 的 redirect）   */
/* -------------------------------------------------------------------------- */

/** 标记 redirect 结果的内部 key，用 Symbol 避免与业务数据冲突 */
export const REDIRECT: unique symbol = Symbol.for('react-router-taro.redirect')

/** loader / action 返回的跳转标记 */
export interface RedirectResult {
  [REDIRECT]: { to: To; replace: boolean }
}

/**
 * 在 loader / action 里返回它即触发跳转，等价于 react-router v8 的 `redirect()`。
 *
 * ```ts
 * export const loader: LoaderFunction = async ({ query }) => {
 *   if (!logged) return redirect('/pages/index/index')
 *   return { ok: true }
 * }
 * ```
 *
 * 与 v8 的差异：v8 的 redirect 返回一个 `Response`（依赖 fetch / Headers），
 * 小程序运行时没有这些，所以这里返回的是一个内部标记对象；
 * 识别后由消费方（useLoaderData / useSubmit）执行导航，不会写入 loader 数据缓存。
 */
export function redirect(to: To, options?: { replace?: boolean }): RedirectResult {
  return {
    [REDIRECT]: {
      to,
      replace: options?.replace ?? false,
    },
  } as RedirectResult
}

/** 判断一个值是不是 redirect 结果 */
export function isRedirect(value: unknown): value is RedirectResult {
  return typeof value === 'object' && value !== null && REDIRECT in value
}

/** 取出 redirect 的目标与选项 */
export function readRedirect(value: RedirectResult): { to: To; replace: boolean } {
  return value[REDIRECT]
}
