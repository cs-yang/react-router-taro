import { PropsWithChildren } from 'react'
import { useLaunch } from '@tarojs/taro'
import { createRouter, RouterProvider } from 'react-router-taro'
import { appMiddleware, appRoutes } from './app-routes'
import { TAB_BAR_LIST } from './tab-bar'

import './app.css'

declare const getApp: (() => { globalData?: Record<string, unknown> }) | undefined

// 业务创建自己的 router 实例，适配层不依赖任何业务代码
const router = createRouter({
  routes: appRoutes,
  middleware: appMiddleware,
})

function App({ children }: PropsWithChildren<any>) {
  useLaunch(() => {
    // tabBar 清单写入 globalData，路由层通过 getApp() 读取
    const app = typeof getApp === 'function' ? getApp() : undefined
    if (!app) return
    app.globalData = app.globalData ?? {}
    app.globalData.tabBarList = TAB_BAR_LIST.map(item => `/${item.pagePath}`)
  })

  // children 是将要会渲染的页面，用 RouterProvider 把 router 实例下发下去
  return <RouterProvider router={router}>{children}</RouterProvider>
}



export default App
