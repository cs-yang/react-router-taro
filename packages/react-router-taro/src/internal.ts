/**
 * 内部入口（react-router-taro/internal）：仅供编译期生成的分包 register 虚拟模块使用，
 * 不属于业务公开 API，不出现在主入口导出中。
 */
import { registerRoutesInternal } from './router'
import type { RouteObject } from './types'

export function registerSubpackageRoutes(_packageRoot: string, routes: RouteObject[]): void {
  registerRoutesInternal(routes)
}
