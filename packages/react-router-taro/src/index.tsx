/// <reference path="./virtual.d.ts" />
/**
 * react-router v8 风格 API 适配层（Taro CLI + 微信小程序页面栈 / H5）
 *
 * 主入口只暴露 react-router 官方同名 API，其余实现全部收进内部模块：
 *   createMemoryRouter / RouterProvider / redirect / Link / NavLink
 *   导航与位置：useNavigate / useLocation / useParams / useSearchParams / useMatch / useHref
 *               useLinkClickHandler / useNavigation / useNavigationType / useInRouterContext
 *   数据模式：useLoaderData / useRevalidator / useSubmit / useActionData / useFetcher
 *             useFetchers / useMatches / useRouteError / useRouteLoaderData / useRouterState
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
import { useMatch, useNavigate } from './hooks'
import type { NavLinkRenderProps, To } from './types'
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

/* 仅导出 react-router 官方同名 API；内部实现与私有类型不进入主入口 */
export { createMemoryRouter } from './router'
export { RouterProvider } from './provider'
export type { RouterProviderProps } from './provider'
export { redirect } from './utils'
export {
  useActionData,
  useFetcher,
  useFetchers,
  useHref,
  useInRouterContext,
  useLinkClickHandler,
  useLocation,
  useLoaderData,
  useMatch,
  useMatches,
  useNavigate,
  useNavigation,
  useNavigationType,
  useParams,
  useRevalidator,
  useRouteError,
  useRouteLoaderData,
  useRouterState,
  useSearchParams,
  useSubmit,
} from './hooks'
export type {
  ActionFunction,
  Fetcher,
  Location,
  LoaderFunction,
  MiddlewareFunction,
  NavigateFunction,
  NavigateOptions,
  Navigation,
  NavigationType,
  NavLinkRenderProps,
  PathMatch,
  PathPattern,
  RouteObject,
  To,
} from './types'
