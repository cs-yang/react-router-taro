/**
 * RouterProvider：把业务创建的 router 实例通过 Context 下发给所有页面，
 * 相当于 react-router 的 <RouterProvider>。
 */
import type { ReactNode } from 'react'
import { RouterContext, setActiveRouter } from './context'
import type { Router } from './router'

export interface RouterProviderProps {
  router: Router
  children?: ReactNode
}

export function RouterProvider({ router, children }: RouterProviderProps) {
  setActiveRouter(router)
  return <RouterContext.Provider value={router}>{children}</RouterContext.Provider>
}
