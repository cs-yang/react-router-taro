/**
 * 小程序侧的 router 核心：对齐 react-router 数据模式里可映射的部分。
 *
 *   路由表        path → loader / action / middleware
 *   loader 缓存   按 path+search 缓存，跨页面共享（小程序每页是独立 React 根，
 *                 状态必须放在 React 之外）
 *   middleware    导航前顺序执行，可拦截（返回 false）或改写目标（next(to)）
 *
 * 与 react-router 的差异：这里没有 <Routes> 渲染页面，页面由 app.config.ts
 * 在编译期注册、平台负责创建；loader / action 由页面组件通过 hook 触发。
 */
import Taro from '@tarojs/taro'
import type {
  LoaderState,
  MiddlewareFunction,
  RouteContext,
  RouteObject,
  To,
} from './types'
import {
  buildRouteContext,
  currentPageOptions,
  currentPathname,
  isRedirect,
  isTabBarPage,
  readRedirect,
  normalizePath,
  stringifyQuery,
  toUrl,
} from './utils'

import virtualRoutes from 'react-router-taro/routes'
import { getActiveRouter } from './context'

export interface RouterOptions {
  /** 按 path 覆盖编译期生成的路由表（同 path 浅合并字段，未命中的追加） */
  routes?: RouteObject[]
  /** 全局导航中间件，在目标路由自身的中间件之前执行 */
  middleware?: MiddlewareFunction[]
  /** tabBar 页面路径清单（如 ['/pages/index/index']），命中时走 Taro.switchTab；小程序与 H5 共用 */
  tabBarPages?: string[]
}

export interface MiddlewareOutcome {
  allowed: boolean
  to: To
}

interface InternalLoaderState extends LoaderState {
  promise?: Promise<unknown>
  /** loader 返回的跳转目标（redirect 不是数据，单独记在这里） */
  redirect?: { to: To; replace: boolean }
}

/** 公开 Router 接口：只保留对齐 react-router 数据模式的成员 */
export interface Router {
  /** 路由树（默认编译期生成，可传 routes 按 path 覆盖） */
  routes: RouteObject[]
  /** 路由级共享状态，中间件可写入（如登录态、权限信息） */
  state: Record<string, unknown>
  /** 导航：先过中间件，再走 Taro 页面栈 */
  navigate(to: To, options?: { replace?: boolean }): Promise<boolean>
  /** 重新执行当前页面 loader（对齐 v8 的 router.revalidate） */
  revalidate(): void
  /** 订阅状态变化 */
  subscribe(listener: () => void): () => void
}

class RouterImpl implements Router {
  routes: RouteObject[]
  middleware: MiddlewareFunction[]
  state: Record<string, unknown> = {}

  private tabBarPages: string[]
  private loaderStates = new Map<string, InternalLoaderState>()
  private listeners = new Set<() => void>()

  constructor(options: RouterOptions = {}) {
    this.routes = [...virtualRoutes]
    for (const override of options.routes ?? []) {
      const normalized = normalizePath(override.path)
      const idx = this.routes.findIndex(item => normalizePath(item.path) === normalized)
      if (idx >= 0) this.routes[idx] = { ...this.routes[idx], ...override }
      else this.routes.push(override)
    }
    this.middleware = options.middleware ?? []
    this.tabBarPages = (options.tabBarPages ?? []).map(normalizePath)
  }

  matchRoute(pathname: string): RouteObject | undefined {
    const normalized = normalizePath(pathname)
    return this.routes.find(route => normalizePath(route.path) === normalized)
  }

  registerRoutes(routes: RouteObject[]): void {
    for (const route of routes) {
      const normalized = normalizePath(route.path)
      const idx = this.routes.findIndex(item => normalizePath(item.path) === normalized)
      if (idx >= 0) this.routes[idx] = route
      else this.routes.push(route)
    }
  }

  async runMiddleware(
    to: To,
    from: { path: string; search: string },
  ): Promise<MiddlewareOutcome> {
    let target = to
    const targetPath = normalizePath(
      typeof target === 'string'
        ? target.split('?')[0]
        : (target.pathname ?? currentPathname()),
    )
    const routeMiddleware = this.matchRoute(targetPath)?.middleware ?? []
    for (const middleware of [...this.middleware, ...routeMiddleware]) {
      let nextTo: To | undefined
      const result = await middleware({
        to: target,
        from,
        state: this.state,
        next: (next?: To) => {
          if (next !== undefined) nextTo = next
        },
      })
      // 返回 false 表示阻止导航
      if (result === false) return { allowed: false, to: target }
      // next(to) 或返回字符串 / 对象表示改写目标
      if (nextTo !== undefined) {
        target = nextTo
        continue
      }
      if (typeof result === 'string' || (result && typeof result === 'object')) {
        target = result
      }
    }
    return { allowed: true, to: target }
  }

  async navigate(to: To, options: { replace?: boolean } = {}): Promise<boolean> {
    const from = { path: currentPathname(), search: currentSearch() }
    const outcome = await this.runMiddleware(to, from)
    if (!outcome.allowed) return false

    const url = toUrl(outcome.to)
    const pathname = url.split('?')[0]
    const rawSearch = url.split('?')[1]
    const search = rawSearch ? `?${rawSearch}` : ''

    // 目标页有 loader 时先预取，失败不阻塞跳转
    const route = this.matchRoute(pathname)
    if (route?.loader) {
      const ctx = buildRouteContext(pathname, search, this.state)
      void this.load(`${pathname}${search}`, route, ctx).catch(() => undefined)
    }

    if (isTabBarPage(pathname, this.tabBarPages)) {
      // switchTab 不支持带 query，tabBar 页也不支持 query 传参
      await Taro.switchTab({ url: pathname })
      return true
    }
    if (options.replace) {
      await Taro.redirectTo({ url })
      return true
    }
    await Taro.navigateTo({ url })
    return true
  }

  load(
    key: string,
    route: RouteObject,
    ctx: RouteContext,
    options: { force?: boolean } = {},
  ): Promise<unknown> {
    const loader = route.loader
    if (!loader) return Promise.resolve(undefined)
    const existing = this.loaderStates.get(key)
    if (!options.force) {
      // 命中缓存时要把 redirect 一起带出去，否则页面挂载时拿不到跳转目标
      if (existing?.status === 'ready') return Promise.resolve(existing.redirect ?? existing.data)
      if (existing?.status === 'loading' && existing.promise) return existing.promise
    }
    const promise = Promise.resolve()
      .then(() => loader(ctx))
      .then(
        data => {
          // redirect 不是数据：不作为 data 缓存，但要把跳转目标记下来，
          // 否则预取阶段的结果会让页面挂载时拿不到 redirect（也就不会跳）
          if (isRedirect(data)) {
            this.patchState(key, { status: 'ready', data: undefined, redirect: readRedirect(data) })
            return data
          }
          this.patchState(key, { status: 'ready', data })
          return data
        },
        error => {
          // loader 里 throw redirect(...) 同样要能识别
          if (isRedirect(error)) {
            this.patchState(key, { status: 'ready', data: undefined, redirect: readRedirect(error) })
            return error
          }
          this.patchState(key, { status: 'error', error })
          throw error
        },
      )
    this.patchState(key, { status: 'loading', promise })
    return promise
  }

  getLoaderState(key: string): LoaderState {
    const state = this.loaderStates.get(key)
    return state
      ? { status: state.status, data: state.data, error: state.error, redirect: state.redirect }
      : { status: 'idle' }
  }

  revalidate(): void {
    const pathname = currentPathname()
    const route = this.matchRoute(pathname)
    if (!route?.loader) return
    const key = `${pathname}${currentSearch()}`
    const ctx = buildRouteContext(pathname, currentSearch(), this.state)
    void this.load(key, route, ctx, { force: true }).catch(() => undefined)
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private patchState(key: string, patch: Partial<InternalLoaderState>): void {
    this.loaderStates.set(key, { ...this.loaderStates.get(key), ...patch } as InternalLoaderState)
    for (const listener of this.listeners) listener()
  }
}

function currentSearch(): string {
  const search = stringifyQuery(currentPageOptions())
  return search ? `?${search}` : ''
}

/** 创建 router 实例 */
export function createRouter(options: RouterOptions = {}): Router {
  return new RouterImpl(options)
}

/** 内部：仅供适配层 hooks 与编译期注册模块使用，不属于公开 Router 接口 */
export function getInternalRouter(router: Router): RouterImpl {
  return router as RouterImpl
}

/** 内部：分包页面加载时注入自身路由表 */
export function registerRoutesInternal(routes: RouteObject[]): void {
  const active = getActiveRouter()
  if (active) getInternalRouter(active).registerRoutes(routes)
}
