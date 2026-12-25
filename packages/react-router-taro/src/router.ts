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
  Fetcher,
  LoaderState,
  Location,
  MiddlewareFunction,
  Navigation,
  NavigationType,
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
  loaderKey,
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

/** fetcher 内部快照（不含 load / submit，供 useFetchers 读取） */
export interface FetcherSnapshot {
  state: Fetcher['state']
  data?: unknown
}

interface InternalFetcher {
  state: Fetcher['state']
  data?: unknown
  /** 创建 fetcher 时的页面实例标识，用于 H5 驻留页面下判定逻辑卸载 */
  ownerPage: string
  /** 每次 load / submit 递增，用于丢弃过期异步结果 */
  seq: number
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

  private loaderStates = new Map<string, InternalLoaderState>()
  private actionData = new Map<string, unknown>()
  private fetchers = new Map<number, InternalFetcher>()
  /** 已离开所属页面、等待回到 idle 后回收的 fetcher（对齐官方 fetchersQueuedForDeletion） */
  private fetchersQueuedForDeletion = new Set<number>()
  private nextFetcherId = 1
  private navigationInfo: Navigation = { state: 'idle' }
  private historyAction: NavigationType = 'POP'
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
    this.setNavigation({ state: 'loading', location: locationFrom(from) })
    try {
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
        void this.load(loaderKey(pathname, search), route, ctx).catch(() => undefined)
      }

      if (isTabBarPage(pathname)) {
        // switchTab 不支持带 query，tabBar 页也不支持 query 传参
        this.historyAction = 'POP'
        await Taro.switchTab({ url: pathname })
        return true
      }
      if (options.replace) {
        this.historyAction = 'REPLACE'
        await Taro.redirectTo({ url })
        return true
      }
      this.historyAction = 'PUSH'
      await Taro.navigateTo({ url })
      return true
    } finally {
      this.setNavigation({ state: 'idle' })
    }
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
    const key = loaderKey(pathname, currentSearch())
    const ctx = buildRouteContext(pathname, currentSearch(), this.state)
    void this.load(key, route, ctx, { force: true }).catch(() => undefined)
  }

  /* ------------------------------------------------------------------------ */
  /* 以下内部方法供 hooks 使用，不属于公开 Router 接口                          */
  /* ------------------------------------------------------------------------ */

  setActionData(path: string, data: unknown): void {
    this.actionData.set(normalizePath(path), data)
    this.notify()
  }

  getActionData(path: string): unknown {
    return this.actionData.get(normalizePath(path))
  }

  getLoaderDataByPath(path: string): unknown {
    const normalized = normalizePath(path)
    const exact = this.loaderStates.get(normalized)
    if (exact?.status === 'ready') return exact.data
    // loader 缓存键为 path+search，取该路径下最近一次 ready 的数据
    for (const [key, value] of [...this.loaderStates.entries()].reverse()) {
      if (value.status === 'ready' && key.startsWith(`${normalized}?`)) return value.data
    }
    return undefined
  }

  getNavigation(): Navigation {
    return this.navigationInfo
  }

  setNavigation(navigation: Navigation): void {
    this.navigationInfo = navigation
    this.notify()
  }

  getHistoryAction(): NavigationType {
    return this.historyAction
  }

  setHistoryAction(action: NavigationType): void {
    this.historyAction = action
    this.notify()
  }

  createFetcher(): number {
    const id = this.nextFetcherId++
    this.fetchers.set(id, { state: 'idle', ownerPage: this.currentPageKey(), seq: 0 })
    return id
  }

  deleteFetcher(id: number): void {
    this.fetchers.delete(id)
    this.fetchersQueuedForDeletion.delete(id)
  }

  getFetcher(id: number): FetcherSnapshot {
    this.syncFetchers()
    const item = this.fetchers.get(id)
    return item ? { state: item.state, data: item.data } : { state: 'idle' }
  }

  getFetchers(): FetcherSnapshot[] {
    this.syncFetchers()
    const current = this.currentPageKey()
    return [...this.fetchers.entries()]
      .filter(([, item]) => item.ownerPage === current)
      .map(([, item]) => ({ state: item.state, data: item.data }))
  }

  /** 不触发页面跳转地调用目标路由的 loader（对齐 fetcher.load） */
  async fetcherLoad(id: number, href: To): Promise<void> {
    const url = toUrl(href)
    const [pathname, rawSearch] = url.split('?')
    const search = rawSearch ? `?${rawSearch}` : ''
    const targetPath = pathname ?? currentPathname()
    const route = this.matchRoute(targetPath)
    const ctx = buildRouteContext(targetPath, search, this.state)
    const seq = this.startFetcher(id, 'loading')
    if (seq === null) return
    if (!route?.loader) {
      this.settleFetcher(id, seq, undefined)
      return
    }
    try {
      const data = await route.loader(ctx)
      if (isRedirect(data)) {
        if (!this.isActiveFetcher(id, seq)) return
        this.patchFetcher(id, { state: 'idle' })
        const { to, replace } = readRedirect(data)
        await this.navigate(to, { replace })
        return
      }
      this.settleFetcher(id, seq, data)
    } catch (error) {
      this.patchFetcher(id, { state: 'idle' })
      if (isRedirect(error) && this.isActiveFetcher(id, seq)) {
        const { to, replace } = readRedirect(error)
        await this.navigate(to, { replace })
        return
      }
      if (this.isActiveFetcher(id, seq)) throw error
    }
  }

  /** 不触发页面跳转地调用目标路由的 action（对齐 fetcher.submit） */
  async fetcherSubmit(id: number, json: unknown, to?: To): Promise<void> {
    const url = to ? toUrl(to) : `${currentPathname()}${currentSearch()}`
    const [pathname, rawSearch] = url.split('?')
    const search = rawSearch ? `?${rawSearch}` : ''
    const targetPath = pathname ?? currentPathname()
    const route = this.matchRoute(targetPath)
    const seq = this.startFetcher(id, 'submitting')
    if (seq === null) return
    if (!route?.action) {
      this.settleFetcher(id, seq, undefined)
      return
    }
    const ctx = buildRouteContext(targetPath, search, this.state)
    try {
      const data = await route.action({ ...ctx, json })
      if (isRedirect(data)) {
        if (!this.isActiveFetcher(id, seq)) return
        this.patchFetcher(id, { state: 'idle' })
        const { to: target, replace: redirectReplace } = readRedirect(data)
        await this.navigate(target, { replace: redirectReplace })
        return
      }
      if (this.isActiveFetcher(id, seq)) {
        this.setActionData(route.path, data)
        // 对齐官方：fetcher action 成功后重新验证当前页 loader（fetcher 本身不导航）
        this.revalidate()
      }
      this.settleFetcher(id, seq, data)
    } catch (error) {
      this.patchFetcher(id, { state: 'idle' })
      if (isRedirect(error) && this.isActiveFetcher(id, seq)) {
        const { to: target, replace: redirectReplace } = readRedirect(error)
        await this.navigate(target, { replace: redirectReplace })
        return
      }
      if (this.isActiveFetcher(id, seq)) throw error
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * 页面实例标识：Taro H5 的 getCurrentPages() 每次返回浅拷贝对象，
   * 不能用对象引用比较，这里用「页面栈深度 + 完整路径」作为稳定 key。
   */
  private currentPageKey(): string {
    const pages = Taro.getCurrentPages() as Array<{ route?: string; path?: string }>
    const last = pages[pages.length - 1]
    return `${pages.length}:${last?.path ?? last?.route ?? currentPathname()}`
  }

  /** 离开所属页面的 fetcher 入队，idle 时回收；回到该页面则取消排队 */
  private syncFetchers(): void {
    const current = this.currentPageKey()
    for (const [id, item] of this.fetchers) {
      if (item.ownerPage !== current) this.fetchersQueuedForDeletion.add(id)
      else this.fetchersQueuedForDeletion.delete(id)
    }
    for (const id of this.fetchersQueuedForDeletion) {
      const item = this.fetchers.get(id)
      if (item && item.state === 'idle') {
        this.fetchers.delete(id)
        this.fetchersQueuedForDeletion.delete(id)
      }
    }
  }

  private startFetcher(id: number, state: Fetcher['state']): number | null {
    const item = this.fetchers.get(id)
    if (!item) return null
    const seq = ++item.seq
    this.patchFetcher(id, { state })
    return seq
  }

  private isActiveFetcher(id: number, seq: number): boolean {
    const item = this.fetchers.get(id)
    return !!item && item.seq === seq && !this.fetchersQueuedForDeletion.has(id)
  }

  private settleFetcher(id: number, seq: number, data?: unknown): void {
    const item = this.fetchers.get(id)
    if (!item || item.seq !== seq) return
    // 已离开页面：按官方语义回到 idle，不写入数据、不跟随 redirect
    const nextData = this.fetchersQueuedForDeletion.has(id) ? undefined : data
    this.patchFetcher(id, { state: 'idle', data: nextData })
  }

  private patchFetcher(id: number, patch: Partial<InternalFetcher>): void {
    const current = this.fetchers.get(id) ?? { state: 'idle', ownerPage: this.currentPageKey(), seq: 0 }
    this.fetchers.set(id, { ...current, ...patch })
    this.notify()
  }

  private patchState(key: string, patch: Partial<InternalLoaderState>): void {
    this.loaderStates.set(key, { ...this.loaderStates.get(key), ...patch } as InternalLoaderState)
    this.notify()
  }

  private notify(): void {
    this.syncFetchers()
    for (const listener of this.listeners) listener()
  }
}

function currentSearch(): string {
  const search = stringifyQuery(currentPageOptions())
  return search ? `?${search}` : ''
}

function locationFrom(from: { path: string; search: string }): Location {
  return {
    pathname: normalizePath(from.path),
    search: from.search,
    hash: '',
    state: null,
    key: 'default',
  }
}

/** 创建 router 实例（对齐官方 createMemoryRouter 命名，参数按小程序适配） */
export function createMemoryRouter(options: RouterOptions = {}): Router {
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
