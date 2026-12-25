import { PropsWithChildren } from 'react'
import { createRouter, RouterProvider } from 'react-router-taro'
import type { MiddlewareFunction } from 'react-router-taro'
import { TAB_BAR_LIST } from './tab-bar'

import './app.css'

// 全局中间件：对所有导航生效，在目标路由自己的中间件之前执行
const logNavigation: MiddlewareFunction = ({ to, next, state }) => {
  const path = typeof to === 'string' ? to.split('?')[0] : (to.pathname ?? '')
  state.navCount = ((state.navCount as number) ?? 0) + 1
  console.log(`[middleware:global] → ${path}（第 ${state.navCount} 次导航）`)
  next()
}

// 路由表默认来自编译期生成的 react-router-taro/routes，tabBar 清单与 app.config.ts 共用
const router = createRouter({
  middleware: [logNavigation],
  tabBarPages: TAB_BAR_LIST.map(item => `/${item.pagePath}`),
})

function App({ children }: PropsWithChildren<any>) {
  // children 是将要会渲染的页面，用 RouterProvider 把 router 实例下发下去
  return <RouterProvider router={router}>{children}</RouterProvider>
}



export default App
