/**
 * 内部入口（react-router-taro/internal）：仅供编译期生成的分包 register 虚拟模块使用，
 * 不属于业务公开 API，不出现在主入口导出中。
 */
import { registerRoutesInternal } from './router'
import type { RouteObject } from './types'

export function registerSubpackageRoutes(_packageRoot: string, routes: RouteObject[]): void {
  registerRoutesInternal(routes)
}

/* 私有类型收口在这里，避免污染主入口的官方同名 API */
export type { FetcherSnapshot, MiddlewareOutcome, Router, RouterOptions } from './router'
export type { RouteMatchResult, RouteMatchSnapshot } from './hooks'
export type {
  LoaderState,
  LoaderStatus,
  MiddlewareContext,
  MiddlewareResult,
  QueryParams,
  QueryValues,
  RouteContext,
  SetSearchParams,
} from './types'
