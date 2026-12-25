# react-router-taro

react-router **v8** 风格的 Taro 路由适配层，同时支持**微信小程序与 H5**：业务代码用 `useNavigate` / `useLocation` / `useParams` / `useSearchParams` / `useMatch` / `useLoaderData` / `useRevalidator` / `useSubmit` / `Link` / `NavLink` 操作 Taro 页面栈，并补齐 **clientLoader / clientAction / middleware**。

不依赖也不引入官方 `react-router`（Taro 自带按小程序规范实现的路由系统，两套 history 会冲突）；主入口**只导出 react-router 官方同名 API 与同名类型**，内部实现与私有类型收进 `react-router-taro/internal`，另提供编译期虚拟注册插件 `react-router-taro/plugin`。

## 安装

```bash
pnpm add react-router-taro
```

## 接入（三步）

**1. 挂载编译期插件**（`config/index.ts`，两端注册同一个插件）

```ts
import { VirtualRoutesPlugin } from 'react-router-taro/plugin'

export default defineConfig<'webpack5'>(async merge => {
  return merge({}, {
    mini: {
      webpackChain(chain) {
        // 分包目录：subPackages 声明 src/<name>/**；src/sub-packages-* 自动识别
        chain.plugin('virtual-routes').use(VirtualRoutesPlugin, [
          { subPackages: ['a'] },
        ])
      },
    },
    h5: {
      webpackChain(chain) {
        chain.plugin('virtual-routes').use(VirtualRoutesPlugin, [
          { subPackages: ['a'] },
        ])
      },
    },
  })
})
```

插件按 `process.env.TARO_ENV` 自动切换：
- **小程序**：主包 `react-router-taro/routes` 只汇总主包页面，分包页面由 `react-router-taro/routes/<root>/register` 在分包页面求值时注册；生产构建输出主包与各分包大小。
- **H5**：没有物理分包，`react-router-taro/routes` 直接汇总全部页面，不生成 register 虚拟模块、不做分包大小统计。

它内部完成 `app.config.ts` 的 `pages` / `subPackages` 同步、route module 提取与分包 register 注入，使用方只需注册这一个插件。可选配置：`context`、`subPackages`、`virtualName`（默认 `react-router-taro/routes`）、`appConfig`（默认 `src/app.config.ts`，传 `false` 关闭同步）、`reportSize`（默认 `true`）、`platform`。

**2. 页面里导出路由能力**（任意文件名/文件夹名，写在页面文件即可，路径不用登记）

```tsx
// src/pages/detail/index.tsx
import type { ActionFunction, LoaderFunction } from 'react-router-taro'

export const loader: LoaderFunction = async ({ query }) => ({ id: query.id })

export const action: ActionFunction = async ({ json }) => ({ ok: true, received: json })

export default function Detail() {
  // 页面组件
}
```

也支持同名 `*.route.ts` 或同目录 `route.ts` 作为独立 route module；导出名识别支持 `export const` / `export function` / `export { impl as loader }`（先用 Babel 转译 TS / JSX，再用 `es-module-lexer` 扫描导出）。

**3. 应用入口下发 router**

```tsx
// src/app.tsx
import Taro, { useLaunch } from '@tarojs/taro'
import { createMemoryRouter, RouterProvider } from 'react-router-taro'
import { TAB_BAR_LIST } from './tab-bar'

// 路由表默认来自编译期生成的 react-router-taro/routes，无需手动组装
const router = createMemoryRouter({ middleware: [logNavigation] })

function App({ children }) {
  useLaunch(() => {
    // tabBar 清单写入 globalData，路由层通过 Taro.getApp() 读取（小程序与 H5 均支持）
    const app = Taro.getApp?.()
    if (!app) return
    app.globalData = app.globalData ?? {}
    app.globalData.tabBarList = TAB_BAR_LIST.map(item => `/${item.pagePath}`)
  })
  return <RouterProvider router={router}>{children}</RouterProvider>
}
```

`createMemoryRouter()` 对齐官方命名（参数按小程序适配，默认加载编译期路由表）；只有需要覆盖某个 path 时才传 `routes`，按 path 浅合并（同 path 覆盖指定字段，未命中的追加）。

## loader / action 的参数

对齐 react-router v8 的 `DataFunctionArgs`（v8 是 `request / params / context / pattern / url`）：

| 字段 | 说明 |
|---|---|
| `path` | 页面路径，如 `/pages/detail/index` |
| `search` | 查询串，带前导 `?` |
| `url` | 完整位置 `path + search`（v8 是 URL 实例，小程序用字符串） |
| `query` | 解析后的 query 对象；等价 v8 的 `url.searchParams`（小程序真机没有 `URL`/`URLSearchParams` 全局对象） |
| `params` | 动态路径段参数（v8 的 `/teams/:teamId` → `params.teamId`）；小程序页面在编译期注册、路径恒为静态，所以通常为空 |
| `context` | 路由级共享状态：middleware 写入、loader / action 读（对应 v8 的 `context`） |

> v8 的 `DataFunctionArgs` 里**没有**顶层 `query` 字段：v8 是在 loader / action 里自己从 `request.url` 解析的（`url.searchParams`）。小程序真机没有 `URL` / `URLSearchParams` 全局对象，所以这里直接给一个解析好的普通对象，语义等价 v8 的 `url.searchParams`。
>
> 另注意 v8 的 `params` 是**动态路径段**（`/teams/:teamId` → `params.teamId`），不是 query。

action 额外多一个 `json`：提交的数据直接以 JSON 对象给出（对应 v8 的 `request.json()`）。

```ts
export const action: ActionFunction = async ({ json, context }) => {
  // json 就是 useSubmit() 传入的数据
  // context 是 middleware 写入的共享状态
  return { ok: true, received: json, user: context.user }
}
```

## loader / action 里跳转

```ts
import { redirect } from 'react-router-taro'

export async function action({ json }) {
  const project = await createProject(json)
  return redirect(`/pages/detail/index?id=${project.id}`)
}
```

`redirect` 是非 hook 的工具函数，`return` 或 `throw` 它都会被识别；命令式跳转用 `router.navigate(to, options)`。

## 虚拟注册机制

编译期扫描 `src/pages/**`（主包）与分包目录（`subPackages` 声明的 `src/<name>/**` 及自动识别的 `src/sub-packages-*`），用 Babel AST 连同 `loader / action / middleware` 依赖到的本地声明与 import 一起搬进独立虚拟模块，并同步 `app.config.ts`：

```text
react-router-taro/routes                          → 主包（H5 为全量）RouteObject[]
react-router-taro/routes/<root>                   → 分包路由表（仅小程序）
react-router-taro/routes/<root>/register          → 分包页面加载时注册自身路由（仅小程序）
react-router-taro/routes/route-modules/<pagePath> → { path, loader, action, middleware }
```

虚拟文件落在 `node_modules/.cache/taro-virtual-modules/`，仅在内容变化时写盘（避免 watch 模式自触发重编译），类型声明随包发布，使用方无需额外写 `.d.ts`。

这么做的三个原因：

- **文件路由，页面与路径零登记**：文件名/文件夹名任意，新增页面与分包会自动进入路由表和 `app.config.ts`；
- **页面组件不进 app chunk**：只有主包页面的 loader / action / middleware 实现被搬到 app chunk，页面组件仍只在自己的页面 chunk 里；
- **分包 loader 只随分包下载**：小程序端分包 route module 不进主包虚拟路由表，不会污染 `app.js` / `common.js`，`dist/app.json` 的分包大小会在生产构建后输出（传 `reportSize: false` 可关闭）。

## 依赖说明

| 包 | 位置 | 说明 |
|---|---|---|
| `query-string` / `path-to-regexp` | `dependencies` | 运行时用（query 解析、路径模式匹配） |
| `@babel/core` / `parser` / `traverse` / `generator` / `preset-typescript` / `plugin-transform-react-jsx` | `dependencies` | 编译期插件用（Babel 转译 TS/JSX 与 AST 提取 loader / action / middleware），不进小程序产物 |
| `es-module-lexer` | `dependencies` | 编译期扫描 route module 导出名 |
| `webpack` | `peerDependencies`（optional） | 插件只用到它的类型；运行时的 `NormalModuleReplacementPlugin` 从 `compiler.webpack` 上取，因此没装 webpack 也能加载插件 |

> 插件是构建期依赖：它只在 `config/index.ts` 里被引用，不会被打进小程序产物。

## API

| 导出 | 说明 |
|---|---|
| `useNavigate()` | `navigateTo` / `redirectTo` / `switchTab` / `navigateBack`；`navigate(-1)` → `navigateBack`；命中 tabBar 清单自动 `switchTab`（`switchTab` 不能带 query，tabBar 页忽略 query）；`{ replace: true }` → `redirectTo` |
| `useLocation()` | `{ pathname, search, hash, state, key }` |
| `useParams()` | 小程序页面表无动态路径段，恒为 `{}` |
| `useSearchParams()` | `[query, setSearchParams]`，query 是普通对象 |
| `useMatch(pattern)` | path-to-regexp 模式匹配，命中返回 `PathMatch`，未命中返回 `null` |
| `useLoaderData<T>()` | 当前路由 loader 的数据（按 `path + search` 缓存，跨页面共享） |
| `useRevalidator()` | `{ state, revalidate }`，强制重跑 loader |
| `useSubmit<T>()` | `submit(json)`，执行当前路由的 action，提交数据以 JSON 交给 action 的 `json` 字段（对齐官方 `useSubmit` 命名，小程序无表单故为命令式提交） |
| `useActionData<T>()` | 当前路由最近一次 action 的结果 |
| `useFetcher<T>()` | `{ state, data, load, submit }`，不触发页面跳转地调用 loader / action（无 `fetcher.Form`）；action 成功后自动 revalidate 当前页 loader |
| `useFetchers()` | 当前页面活跃 fetcher 的 `{ state, data }` 快照；离开页面的 idle fetcher 排队回收（兼容 H5 驻留页面） |
| `useMatches()` | 当前页面的单层匹配链 `[{ id, pathname, params, data, handle }]` |
| `useRouteError()` | 当前路由 loader 抛出的错误 |
| `useRouteLoaderData<T>(routeId)` | 按 route id（页面 path）读取 loader 数据 |
| `useNavigation()` | `{ state, location }`，适配层发起的导航状态 |
| `useNavigationType()` | 最近一次导航方式 `POP` / `PUSH` / `REPLACE` |
| `useRouterState()` | `{ location, matches, navigation, fetchers, historyAction }` 快照 |
| `useInRouterContext()` | 是否在 `<RouterProvider>` 下（不抛错） |
| `useHref(to)` | 把 `To` 解析为路径字符串（丢弃 hash） |
| `useLinkClickHandler(to, options?)` | 返回可直接用于 `onClick` 的跳转处理函数 |
| `redirect(to, options?)` | 在 loader / action 里 `return redirect(to)` 即触发跳转（非 hook） |
| `Link` / `NavLink` | 声明式跳转，`NavLink` 的 `className` / `style` 支持 render props |
| `createMemoryRouter(options)` | 创建 router 实例（对齐官方命名，参数按小程序适配）：`routes` 按 path 浅合并覆盖；`middleware` 全局中间件。公开成员仅 `routes` / `state` / `navigate` / `revalidate()` / `subscribe()` |
| `RouterProvider` | 把 router 实例通过 Context 下发给页面 |

类型导出只保留官方同名：`To`、`NavigateOptions`、`NavigateFunction`、`Location`、`PathPattern`、`PathMatch`、`NavLinkRenderProps`、`LinkProps`、`NavLinkProps`、`RouterProviderProps`、`RouteObject`、`LoaderFunction`、`ActionFunction`、`MiddlewareFunction`、`Fetcher`、`Navigation`、`NavigationType`。`react-router-taro/internal` 为内部入口（编译期生成的分包 register 与私有类型），不属于业务公开 API。

未暴露的官方 hooks：`useAsyncError` / `useAsyncValue`（需要 `<Await>`）、`useBeforeUnload`（`window.beforeunload`）、`useBlocker` / `usePrompt`（拦不住系统返回与 tabBar）、`useFormAction`（HTML `<Form>`）、`useOutlet` / `useOutletContext` / `useRoutes`（运行时嵌套路由表）、`useResolvedPath`（嵌套相对路径解析）、`useRouteDiscovery`（lazy discovery）、`useViewTransitionState`（DOM View Transitions）。

## 已知边界

- `<Routes>` / `<Route>` 声明式页面表、`Outlet` 嵌套路由：依赖运行时路由表，小程序页面在编译期注册，无法照搬。
- react-router 原生的服务端 `loader` / `action` 管线：依赖 `Request` / `Response` / `fetch`；本包用 clientLoader / clientAction 覆盖客户端那一部分。
- `useBlocker`：小程序页面栈跳转是平台调用，拦不住系统返回与用户点 tabBar；本包的 middleware 只能拦截适配层发起的导航。
- `useParams()` 恒为 `{}`：参数请走 query（`useSearchParams()`）。
- `useLocation().hash` 恒为 `''`，`state` 恒为 `null`。
- tabBar 页不支持 query 传参：`switchTab` 路径不能带参数，命中 tabBar 时 query 会被忽略；tabBar 清单由 `app.ts` 在 `onLaunch` 写入 `globalData.tabBarList`，路由层通过 `Taro.getApp()` 读取（H5 没有全局 `getApp`，必须用 `Taro.getApp()`）。
- 清空页面栈请直接调用 `Taro.reLaunch({ url })`。

## License

[MIT](./LICENSE) © react-router-taro contributors
