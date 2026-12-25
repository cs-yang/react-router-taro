/**
 * react-router v8 风格的 hooks + 数据模式扩展（clientLoader / clientAction / middleware）。
 * 页面组件通过这些 hook 读取路由数据、提交动作，所有状态放在 router 实例上，
 * 以便在小程序「每页独立 React 根」的场景下跨页面共享。
 */
import Taro, { useRouter } from '@tarojs/taro'
import { match as matchPattern } from 'path-to-regexp'
import { useCallback, useContext, useEffect, useMemo, useReducer, useRef } from 'react'
import { RouterContext, useRouterInstance } from './context'
import type { Router } from './router'
import { getInternalRouter } from './router'
import type {
  Fetcher,
  LoaderStatus,
  Location,
  NavigateFunction,
  NavigateOptions,
  Navigation,
  NavigationType,
  PathMatch,
  PathPattern,
  QueryParams,
  RouteContext,
  RouteObject,
  SetSearchParams,
  To,
} from './types'
import {
  buildRouteContext,
  currentPathname,
  isRedirect,
  loaderKey,
  normalizePath,
  parseQuery,
  readRedirect,
  stringifyQuery,
  toQueryParams,
  toUrl,
} from './utils'

/** 对齐 react-router v8 的 useLocation */
export function useLocation(): Location {
  const taroRouter = useRouter()
  const pathname = currentPathname()
  return useMemo(() => {
    const params = taroRouter.params ?? {}
    const query = toQueryParams(params)
    const search = stringifyQuery(query)
    return {
      pathname,
      search: search ? `?${search}` : '',
      hash: '',
      state: null,
      key: 'default',
    }
  }, [pathname, taroRouter.params])
}

/** 对齐 react-router v8 的 useParams：静态页面表下没有动态路径段 */
export function useParams<T extends Record<string, string> = Record<string, string>>(): T {
  return {} as T
}

/** 对齐 react-router v8 的 useSearchParams */
export function useSearchParams(): [QueryParams, SetSearchParams] {
  const taroRouter = useRouter()
  const navigate = useNavigate()
  const searchParams = useMemo(
    () => toQueryParams(taroRouter.params ?? {}),
    [taroRouter.params],
  )
  const setSearchParams = useCallback<SetSearchParams>(
    (next, options) => {
      const search = typeof next === 'string' ? stringifyQuery(parseQuery(next)) : stringifyQuery(next)
      return navigate({ pathname: currentPathname(), search: search ? `?${search}` : '' }, options)
    },
    [navigate],
  )
  return [searchParams, setSearchParams]
}

/** 对齐 react-router v8 的 useMatch：路径模式由 path-to-regexp 编译 */
export function useMatch(pattern: string | PathPattern): PathMatch | null {
  const location = useLocation()
  const pathname = normalizePath(location.pathname)
  const raw = typeof pattern === 'string' ? pattern : pattern.path
  const path = raw.split('?')[0].split('#')[0]
  const caseSensitive = typeof pattern === 'string' ? false : (pattern.caseSensitive ?? false)
  const end = typeof pattern === 'string' ? true : (pattern.end ?? true)
  return useMemo(
    () => matchPath({ path, caseSensitive, end }, pathname),
    [path, caseSensitive, end, pathname],
  )
}

/** 用 path-to-regexp 编译路径模式并匹配当前 pathname */
function matchPath(
  pattern: { path: string; caseSensitive: boolean; end: boolean },
  pathname: string,
): PathMatch | null {
  let matcher: ReturnType<typeof matchPattern>
  try {
    matcher = matchPattern(pattern.path, {
      sensitive: pattern.caseSensitive,
      end: pattern.end,
    })
  } catch {
    return null
  }
  const result = matcher(pathname)
  if (!result) return null
  const params: Record<string, string | string[]> = {}
  for (const [key, value] of Object.entries(result.params)) {
    if (value !== undefined) params[key] = value
  }
  return {
    params,
    pathname: result.path,
    pathnameBase: result.path.replace(/(.)\/+$/, '$1'),
    pattern: {
      path: pattern.path,
      caseSensitive: pattern.caseSensitive,
      end: pattern.end,
    },
  }
}

/** 对齐 react-router v8 的 useNavigate：导航前会经过 middleware 链 */
export function useNavigate(): NavigateFunction {
  const router = useRouterInstance()
  return useCallback(
    (to: To | number, options: NavigateOptions = {}) => {
      // v8 支持 navigate(delta)：负数后退、正数前进
      if (typeof to === 'number') {
        const delta = Math.abs(to)
        getInternalRouter(router).setHistoryAction('POP')
        // 小程序只有后退栈，没有前进栈，正数 delta 同样按后退处理
        return delta <= 1 ? Taro.navigateBack() : Taro.navigateBack({ delta })
      }
      return router.navigate(to, options)
    },
    [router],
  )
}

export interface RouteMatchResult {
  /** 当前页面对应的路由表项 */
  route?: RouteObject
  /** 路由上下文 */
  ctx: RouteContext
  /** loader 缓存键 */
  key: string
}

/** 当前页面命中的路由表项与上下文 */
export function useRouteMatchInternal(): RouteMatchResult {
  const location = useLocation()
  const pathname = normalizePath(location.pathname)
  const router = useRouterInstance()
  const route = getInternalRouter(router).matchRoute(pathname)
  // context 指向 router.state，middleware 写入的内容 loader / action 能直接读到
  const ctx = useMemo<RouteContext>(
    () => buildRouteContext(pathname, location.search, router.state),
    [pathname, location.search, router],
  )
  return { route, ctx, key: loaderKey(pathname, location.search) }
}

/** 订阅 loader 状态变化（loader 数据存在 router 实例上，跨页面共享） */
function useLoaderSubscription(router: Router): void {
  const [, forceUpdate] = useReducer((count: number) => count + 1, 0)
  useEffect(() => router.subscribe(() => forceUpdate()), [router])
}

/** 对齐 react-router v8 的 useLoaderData：返回当前路由 loader 的数据 */
export function useLoaderData<T = unknown>(): T | undefined {
  const router = useRouterInstance()
  const { route, ctx, key } = useRouteMatchInternal()
  useLoaderSubscription(router)
  useEffect(() => {
    if (!route?.loader) return
    void getInternalRouter(router)
      .load(key, route, ctx)
      .then(result => {
        // loader 返回 / 抛出 redirect：在这里执行跳转（预取阶段拿不到结果，不会重复跳）
        if (!isRedirect(result)) return
        const { to, replace } = readRedirect(result)
        void router.navigate(to, { replace })
      })
      .catch(() => undefined)
  }, [key, route, ctx, router])
  return getInternalRouter(router).getLoaderState(key).data as T | undefined
}

export interface Revalidator {
  state: LoaderStatus
  revalidate: () => void
}

/** 对齐 react-router v8 的 useRevalidator：手动重新执行 loader */
export function useRevalidator(): Revalidator {
  const router = useRouterInstance()
  const { route, ctx, key } = useRouteMatchInternal()
  useLoaderSubscription(router)
  const revalidate = useCallback(() => {
    if (route?.loader) {
      void getInternalRouter(router).load(key, route, ctx, { force: true }).catch(() => undefined)
    }
  }, [key, route, ctx, router])
  return { state: getInternalRouter(router).getLoaderState(key).status, revalidate }
}

/**
 * 提交当前路由的 action（clientAction），对齐官方 useSubmit 命名。
 * 小程序没有 HTML 表单提交，因此以命令式方式调用：submit(json)
 *
 * 提交的数据会以 JSON 对象的形式直接交给 action 的 `json` 字段
 * （对应 v8 里 `request.json()` 的结果）。
 */
export function useSubmit<T = unknown>(): (json?: unknown) => Promise<T | undefined> {
  const router = useRouterInstance()
  const { route, ctx } = useRouteMatchInternal()
  return useCallback(
    async (json?: unknown) => {
      if (!route?.action) return undefined
      const result = await route.action({ ...ctx, json })
      // action 返回 redirect：执行跳转（对齐 v8 的 action 里 return redirect(...)）
      if (isRedirect(result)) {
        const { to, replace } = readRedirect(result)
        await router.navigate(to, { replace })
        return result as T
      }
      getInternalRouter(router).setActionData(route.path, result)
      return result as T
    },
    [route, ctx, router],
  )
}

/* -------------------------------------------------------------------------- */
/* 其余可映射到 Taro 页面栈的官方同名 hooks                                     */
/* -------------------------------------------------------------------------- */

/** 对齐官方 useInRouterContext：判断当前组件是否在 <RouterProvider> 之下 */
export function useInRouterContext(): boolean {
  return useContext(RouterContext) !== null
}

/** 对齐官方 useHref：把 To 解析成小程序 / H5 可用的路径字符串（丢弃 hash） */
export function useHref(to: To): string {
  const raw = toUrl(to)
  const [path, query] = raw.split('?')
  return `${normalizePath(path)}${query ? `?${query}` : ''}`
}

/** 对齐官方 useLinkClickHandler：返回可直接用于 onClick 的导航处理函数 */
export function useLinkClickHandler(to: To | number, options: NavigateOptions = {}) {
  const navigate = useNavigate()
  const replace = options.replace
  return useCallback(
    (_event?: unknown) => {
      void navigate(to, { replace })
    },
    [navigate, to, replace],
  )
}

/** 对齐官方 useActionData：返回当前路由最近一次 action 的结果 */
export function useActionData<T = unknown>(): T | undefined {
  const router = useRouterInstance()
  const { route } = useRouteMatchInternal()
  useLoaderSubscription(router)
  return getInternalRouter(router).getActionData(
    normalizePath(route?.path ?? currentPathname()),
  ) as T | undefined
}

/** 对齐官方 useRouteError：返回当前路由 loader 抛出的错误 */
export function useRouteError(): unknown {
  const router = useRouterInstance()
  const { key } = useRouteMatchInternal()
  useLoaderSubscription(router)
  return getInternalRouter(router).getLoaderState(key).error
}

/** 对齐官方 useRouteLoaderData：按 route id（本适配层为页面 path）读取 loader 数据 */
export function useRouteLoaderData<T = unknown>(routeId: string): T | undefined {
  const router = useRouterInstance()
  useLoaderSubscription(router)
  return getInternalRouter(router).getLoaderDataByPath(routeId) as T | undefined
}

export interface RouteMatchSnapshot {
  id: string
  pathname: string
  params: Record<string, string>
  data: unknown
  handle: undefined
}

/** 对齐官方 useMatches：小程序页面无嵌套，返回当前页面的单层匹配链 */
export function useMatches(): RouteMatchSnapshot[] {
  const router = useRouterInstance()
  const { route, ctx, key } = useRouteMatchInternal()
  useLoaderSubscription(router)
  const pathname = normalizePath(ctx.path)
  return [
    {
      id: route ? normalizePath(route.path) : pathname,
      pathname,
      params: ctx.params,
      data: getInternalRouter(router).getLoaderState(key).data,
      handle: undefined,
    },
  ]
}

/** 对齐官方 useNavigation：返回适配层发起的导航状态 */
export function useNavigation(): Navigation {
  const router = useRouterInstance()
  useLoaderSubscription(router)
  return getInternalRouter(router).getNavigation()
}

/** 对齐官方 useNavigationType：返回最近一次导航方式（POP / PUSH / REPLACE） */
export function useNavigationType(): NavigationType {
  const router = useRouterInstance()
  useLoaderSubscription(router)
  return getInternalRouter(router).getHistoryAction()
}

/** 对齐官方 useFetcher：不触发页面跳转地调用 loader / action */
export function useFetcher<T = unknown>(): Fetcher<T> {
  const router = useRouterInstance()
  const internal = getInternalRouter(router)
  useLoaderSubscription(router)
  const idRef = useRef<number | null>(null)
  if (idRef.current === null) idRef.current = internal.createFetcher()
  const id = idRef.current
  useEffect(() => () => internal.deleteFetcher(id), [id, internal])

  const load = useCallback((href: To) => internal.fetcherLoad(id, href), [id, internal])
  const submit = useCallback(
    (json?: unknown, options?: { to?: To }) =>
      internal.fetcherSubmit(id, json, options?.to),
    [id, internal],
  )
  const snapshot = internal.getFetcher(id)
  return { state: snapshot.state, data: snapshot.data as T | undefined, load, submit }
}

/** 对齐官方 useFetchers：返回所有活跃 fetcher 的状态快照 */
export function useFetchers(): Array<{ state: Navigation['state']; data?: unknown }> {
  const router = useRouterInstance()
  useLoaderSubscription(router)
  return getInternalRouter(router).getFetchers()
}

/** 对齐官方 useRouterState：返回 router 状态快照 */
export function useRouterState(): {
  location: Location
  matches: RouteMatchSnapshot[]
  navigation: Navigation
  fetchers: Array<{ state: Navigation['state']; data?: unknown }>
  historyAction: NavigationType
} {
  return {
    location: useLocation(),
    matches: useMatches(),
    navigation: useNavigation(),
    fetchers: useFetchers(),
    historyAction: useNavigationType(),
  }
}
