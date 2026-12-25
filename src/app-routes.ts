/**
 * 应用路由表（业务侧）：从编译期生成的虚拟模块读取。
 *
 * 路由表由 packages/react-router-taro/plugin 在编译期生成：
 * 插件扫描 src/pages 下所有页面入口，把页面 `index.tsx` 里导出的
 * loader / action / middleware 提取成虚拟模块
 * `virtual:react-router-taro/route-modules/**`，
 * 并用 `virtual:react-router-taro/routes` 汇总成路由表。
 *
 * 因此：
 *   - 页面只需在 index.tsx 里 `export const loader = ...`，不必在这里手写路径
 *   - 这里也不需要 require.context，页面组件代码不会被打进 app chunk
 *
 * 与适配层（packages/react-router-taro）分离：适配层只提供能力，这里是业务内容。
 */
import virtualRoutes from 'virtual:react-router-taro/routes'
import type { MiddlewareFunction, RouteObject } from 'react-router-taro'

/**
 * 全局中间件：对所有导航生效，在目标路由自己的中间件之前执行。
 *
 * 适合做全局性的事务（埋点、日志、统一预取），**不要**在这里按路径前缀做鉴权 ——
 * 那会让新增受保护页面时还得回来改这个文件。鉴权请挂到页面自己身上
 * （见 src/auth.ts 与 src/pages/detail/index.tsx 的 export const middleware）。
 */
export const logNavigation: MiddlewareFunction = ({ to, next, state }) => {
  const path = typeof to === 'string' ? to.split('?')[0] : (to.pathname ?? '')
  state.navCount = ((state.navCount as number) ?? 0) + 1
  console.log(`[middleware:global] → ${path}（第 ${state.navCount} 次导航）`)
  next()
}

/** 路由表：来自 virtual:react-router-taro/routes，页面与路径的对应关系由编译期保证 */
export const appRoutes: RouteObject[] = virtualRoutes

/** 全局中间件，对所有导航生效 */
export const appMiddleware: MiddlewareFunction[] = [logNavigation]
