/**
 * react-router v8 风格的 hooks + 数据模式扩展（clientLoader / clientAction / middleware）。
 * 页面组件通过这些 hook 读取路由数据、提交动作，所有状态放在 router 实例上，
 * 以便在小程序「每页独立 React 根」的场景下跨页面共享。
 */
import Taro, { useRouter } from '@tarojs/taro'
import { match as matchPattern } from 'path-to-regexp'
import { useCallback, useEffect, useMemo, useReducer } from 'react'
import { useRouterInstance } from './context'
import type { Router } from './router'
import { getInternalRouter } from './router'
import type {
  LoaderStatus,
  NavigateFunction,
  NavigateOptions,
  PathMatch,
  PathPattern,
  Location,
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
  normalizePath,
  parseQuery,
  readRedirect,
  stringifyQuery,
  toQueryParams,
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
  return { route, ctx, key: `${pathname}${location.search}` }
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
      }
      return result as T
    },
    [route, ctx, router],
  )
}
