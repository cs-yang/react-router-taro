/// <reference path="./virtual.d.ts" />
/**
 * react-router v8 风格 API 适配层（Taro CLI + 微信小程序页面栈）
 *
 * v8 同名 API：
 *   useNavigate      -> navigateTo / redirectTo / switchTab / navigateBack（支持 delta）
 *   useLocation      -> getCurrentPages() + useRouter()
 *   useParams        -> 小程序页面表无动态路径段，恒为 {}
 *   useSearchParams  -> query-string 解析的 query 对象 + navigateTo / redirectTo
 *   useMatch         -> path-to-regexp 路径模式匹配，返回 PathMatch | null
 *   useLoaderData    -> 路由表里的 clientLoader 数据（跨页面共享缓存）
 *   useRevalidator   -> 手动重新执行 clientLoader
 *   Link / NavLink   -> <View onClick>
 *
 * 小程序侧扩展（react-router 没有、但小程序页面栈需要）：
 *   createRouter     -> 路由表 + loader 缓存 + middleware 链
 *   useAction        -> 提交当前路由的 clientAction
 *   useRouteMatch    -> 当前命中的路由表项与上下文
 *
 * 不映射的能力：
 *   <Routes>/<Route> 页面表、Outlet 嵌套路由、loader/action 的服务端管线、
 *   相对路径解析、navigate(state)、hash、useLocation().state。
 *   这些要么依赖小程序没有的运行时（history state、hash、DOM 滚动/视图过渡、
 *   服务端数据管线），要么依赖运行时路由表与嵌套层级（小程序页面在编译期注册）。
 *   清空页面栈请直接调用 Taro.reLaunch。
 */
import { View } from '@tarojs/components'
import type { ComponentProps } from 'react'
import { getActiveRouter } from './context'
import { useMatch, useNavigate } from './hooks'
import type { NavLinkRenderProps, RouteObject, To } from './types'
import { currentPathname } from './utils'

type ViewProps = ComponentProps<typeof View>

export interface LinkProps extends Omit<ViewProps, 'onClick'> {
  to: To
  replace?: boolean
  onClick?: ViewProps['onClick']
}

/** 对齐 react-router v8 的 Link：用 <View onClick> 承载跳转 */
export function Link({ to, replace, onClick, children, ...rest }: LinkProps) {
  const navigate = useNavigate()
  return (
    <View
      {...rest}
      onClick={e => {
        navigate(to, { replace })
        onClick?.(e)
      }}
    >
      {children}
    </View>
  )
}

export interface NavLinkProps extends Omit<LinkProps, 'className' | 'style'> {
  className?: string | ((state: NavLinkRenderProps) => string | undefined)
  style?: ViewProps['style'] | ((state: NavLinkRenderProps) => ViewProps['style'] | undefined)
}

/** 对齐 react-router v8 的 NavLink */
export function NavLink({ to, className, style, ...rest }: NavLinkProps) {
  const target = typeof to === 'string' ? to.split('?')[0].split('#')[0] : (to.pathname ?? '')
  const match = useMatch(target || currentPathname())
  const state: NavLinkRenderProps = {
    isActive: match !== null,
    isPending: false,
    isTransitioning: false,
  }
  return (
    <Link
      {...rest}
      to={to}
      className={typeof className === 'function' ? className(state) : className}
      style={typeof style === 'function' ? style(state) : style}
    />
  )
}

/**
 * 分包路由表注册入口：由编译期生成的 `virtual:react-router-taro/routes/<root>/register`
 * 在分包页面模块求值时调用，把分包自己的 loader / action / middleware 注册进主包 router。
 */
export function registerSubpackageRoutes(_packageRoot: string, routes: RouteObject[]): void {
  getActiveRouter()?.registerRoutes(routes)
}

export { createRouter } from './router'
export type { Router, RouterOptions } from './router'
export { RouterProvider } from './provider'
export type { RouterProviderProps } from './provider'
export { useRouterInstance, RouterContext } from './context'
export { redirect } from './utils'
export type { RedirectResult } from './utils'
export * from './hooks'
export * from './types'
