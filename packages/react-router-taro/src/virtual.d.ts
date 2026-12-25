/**
 * 编译期由 react-router-taro 插件生成的虚拟模块的类型声明。
 *
 * 这个文件必须是「全局脚本文件」（没有顶层 import/export），
 * 否则里面的 declare module 会被当成模块增强（只对已存在的模块生效）。
 * 类型用 import('./types') 内联写法，避免顶层 import 破坏全局脚本语义；
 * 用相对路径而不是包名，避免解析时绕回 dist 造成「输出覆盖输入」。
 */

/** 路由表：等价 react-router 的 routes */
declare module 'virtual:react-router-taro/routes' {
  const routes: import('./types').RouteObject[]
  export default routes
}

/** 单页路由模块：等价 react-router 的 route module（loader / action / middleware） */
declare module 'virtual:react-router-taro/route-modules/*' {
  const routeModule: {
    path: string
    loader?: import('./types').LoaderFunction
    action?: import('./types').ActionFunction
    middleware?: import('./types').MiddlewareFunction[]
  }
  export default routeModule
}

/** 分包路由表：由分包页面自动注入 register 模块引用 */
declare module 'virtual:react-router-taro/routes/*' {
  const routes: import('./types').RouteObject[]
  export default routes
}
