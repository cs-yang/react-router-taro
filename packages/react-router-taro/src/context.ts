/**
 * router 实例通过 React Context 下发（对应 react-router 的 RouterProvider）。
 *
 * Taro 小程序端只创建一个 React 根（AppWrapper），App 组件的 children 就是当前页面，
 * 因此在 App 里用 <RouterProvider router={router}> 包裹即可让页面读到同一个实例。
 */
import { createContext, useContext } from 'react'
import type { Router } from './router'

export const RouterContext = createContext<Router | null>(null)

/**
 * 模块级 router 引用：分包页面模块在求值时（早于 React 渲染）需要把自身的
 * loader / action / middleware 注册进主包创建的 router，不能依赖 Context hook。
 */
let activeRouter: Router | null = null

export function setActiveRouter(router: Router | null): void {
  activeRouter = router
}

export function getActiveRouter(): Router | null {
  return activeRouter
}

/** 在页面 / 组件中取出 router 实例 */
export function useRouterInstance(): Router {
  const router = useContext(RouterContext)
  if (!router) {
    throw new Error(
      '[react-router-taro] 未找到 router 实例，请在 App 组件中用 <RouterProvider router={router}> 包裹页面',
    )
  }
  return router
}
