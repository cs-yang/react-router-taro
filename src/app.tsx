import { PropsWithChildren } from 'react'
import { useLaunch } from '@tarojs/taro'
import { createRouter, RouterProvider } from 'react-router-taro'
import type { MiddlewareFunction } from 'react-router-taro'
import { TAB_BAR_LIST } from './tab-bar'

import './app.css'

declare const getApp: (() => { globalData?: Record<string, unknown> }) | undefined

// 全局中间件：对所有导航生效，在目标路由自己的中间件之前执行
const logNavigation: MiddlewareFunction = ({ to, next, state }) => {
  const path = typeof to === 'string' ? to.split('?')[0] : (to.pathname ?? '')
  state.navCount = ((state.navCount as number) ?? 0) + 1
  console.log(`[middleware:global] → ${path}（第 ${state.navCount} 次导航）`)
  next()
}

// 路由表默认来自编译期生成的 react-router-taro/routes，无需手动组装
const router = createRouter({ middleware: [logNavigation] })

function App({ children }: PropsWithChildren<any>) {
  useLaunch(() => {
    // tabBar 清单写入 globalData，路由层通过 getApp() 读取（小程序与 H5 一致）
    const app = typeof getApp === 'function' ? getApp() : undefined
    if (!app) return
    app.globalData = app.globalData ?? {}
    app.globalData.tabBarList = TAB_BAR_LIST.map(item => `/${item.pagePath}`)
  })

  // children 是将要会渲染的页面，用 RouterProvider 把 router 实例下发下去
  return <RouterProvider router={router}>{children}</RouterProvider>
}



export default App
