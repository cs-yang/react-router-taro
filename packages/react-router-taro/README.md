# react-router-taro

react-router **v8** 风格的 Taro 小程序路由适配层：业务代码用熟悉的 `useNavigate` / `useLocation` / `useParams` / `useSearchParams` / `useMatch` / `useLoaderData` / `useAction` / `Link` / `NavLink` 操作 Taro 页面栈，不夹带私有导航选项；并补齐小程序侧的 **clientLoader / clientAction / middleware**。

## 安装

```bash
pnpm add react-router-taro
```

## 接入（三步）

**1. 挂载编译期插件**（`config/index.ts`）

```ts
import { VirtualRoutesPlugin } from 'react-router-taro/plugin'

export default defineConfig<'webpack5'>(async merge => {
  return merge({}, {
    mini: {
      webpackChain(chain) {
        chain.plugin('virtual-routes').use(VirtualRoutesPlugin, [
          { pagesDir: 'src/pages', virtualName: 'virtual:react-router-taro/routes' },
        ])
      },
    },
  })
})
```

**2. 页面里导出路由能力**（写在页面 `index.tsx` 即可，路径不用登记）

```tsx
// src/pages/detail/index.tsx
import type { ActionFunction, LoaderFunction } from 'react-router-taro'

export const loader: LoaderFunction = async ({ query }) => ({ id: query.id })

export const action: ActionFunction = async ({ json }) => ({ ok: true, received: json })

export default function Detail() {
  // 页面组件
}
```

**3. 应用入口下发 router**

```tsx
// src/app.tsx
import { createRouter, RouterProvider } from 'react-router-taro'
import routes from 'virtual:react-router-taro/routes'

const router = createRouter({ routes })

function App({ children }) {
  return <RouterProvider router={router}>{children}</RouterProvider>
}
```

## loader / action 的参数

对齐 react-router v8 的 `DataFunctionArgs`（v8 是 `request / params / context / pattern / url`）：

| 字段 | 说明 |
|---|---|
| `path` | 页面路径，如 `/pages/detail/index` |
| `search` | 查询串，带前导 `?` |
| `url` | 完整位置 `path + search`（v8 是 URL 实例，小程序用字符串） |
| `query` | 解析后的 query 对象；等价 v8 的 `url.searchParams`（v8 自己从 `request.url` 解析，小程序真机没有 `URL`/`URLSearchParams` 全局对象） |
| `params` | 动态路径段参数（v8 的 `/teams/:teamId` → `params.teamId`）；小程序页面在编译期注册、路径恒为静态，所以通常为空 |
| `context` | 路由级共享状态：middleware 写入、loader / action 读（对应 v8 的 `context`） |

> v8 的 `DataFunctionArgs` 里**没有**顶层 `query` 字段：v8 是在 loader / action 里自己从 `request.url` 解析的（`url.searchParams`）。小程序真机没有 `URL` / `URLSearchParams` 全局对象，所以这里直接给一个解析好的普通对象，语义等价 v8 的 `url.searchParams`。
>
> 另注意 v8 的 `params` 是**动态路径段**（`/teams/:teamId` → `params.teamId`），不是 query。

action 额外多一个 `json`：提交的数据直接以 JSON 对象给出（对应 v8 的 `request.json()`）。

```ts
export const action: ActionFunction = async ({ json, context }) => {
  // json 就是 useAction().submit(...) 传入的数据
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

插件在编译期扫描 `src/pages/**/index.tsx`，用 Babel AST 取出页面导出的 `loader / action / middleware`，生成两个层级的虚拟模块：

```text
virtual:react-router-taro/routes                     → RouteObject[]   # 路由表
virtual:react-router-taro/route-modules/detail/index → { path, loader, action }   # 单页 route module
```

这么做有两个原因：

- **页面与路径零登记**：新增页面只要 `export const loader`，路由表自动多一条 `/pages/<dir>/index`；
- **页面组件不进 app chunk**：只有 loader / action / middleware 的实现被搬到 app chunk，页面组件仍只在自己的页面 chunk 里（小程序没有独立 JS 分包，app chunk 会被所有页面加载）。

虚拟模块的类型声明随包发布，使用方无需额外写 `.d.ts`。

## 依赖说明

| 包 | 位置 | 说明 |
|---|---|---|
| `query-string` / `path-to-regexp` | `dependencies` | 运行时用（query 解析、路径模式匹配） |
| `@babel/core` / `parser` / `traverse` / `generator` / `preset-typescript` | `dependencies` | 编译期插件用（Babel AST 提取 loader / action / middleware），只跑在构建期，不进小程序产物 |
| `webpack` | `peerDependencies`（optional） | 插件只用到它的类型；运行时的 `NormalModuleReplacementPlugin` 从 `compiler.webpack` 上取，因此没装 webpack 也能加载插件 |

> 插件是构建期依赖：它只在 `config/index.ts` 里被引用，不会被打进小程序产物。

## API

| 导出 | 说明 |
|---|---|
| `useNavigate()` | `navigateTo` / `redirectTo` / `switchTab` / `navigateBack`；`navigate(-1)` → `navigateBack`；命中 tabBar 清单自动 `switchTab` |
| `useLocation()` | `{ pathname, search, hash, state, key }` |
| `useParams()` | 小程序页面表无动态路径段，恒为 `{}` |
| `useSearchParams()` | `[query, setSearchParams]`，query 是普通对象 |
| `useMatch(pattern)` | path-to-regexp 模式匹配，命中返回 `PathMatch`，未命中返回 `null` |
| `useLoaderData<T>()` | 当前路由 loader 的数据（按 `path + search` 缓存，跨页面共享） |
| `useRevalidator()` | `{ state, revalidate }`，强制重跑 loader |
| `useAction<T>()` | `submit(json)`，执行当前路由的 action，提交数据以 JSON 交给 action 的 `json` 字段 |
| `redirect(to, options?)` | 在 loader / action 里 `return redirect(to)` 即触发跳转（非 hook） |
| `useRouteMatch()` | `{ route, ctx, key }` |
| `Link` / `NavLink` | 声明式跳转，`NavLink` 的 `className` 支持 render props |
| `createRouter(options)` | 创建 router 实例（路由表 + 全局中间件 + loader 缓存） |
| `RouterProvider` | 把 router 实例通过 Context 下发给页面 |

## 已知边界

- `<Routes>` / `<Route>` 声明式页面表、`Outlet` 嵌套路由：依赖运行时路由表，小程序页面在编译期注册，无法照搬。
- react-router 原生的服务端 `loader` / `action` 管线：依赖 `Request` / `Response` / `fetch`；本包用 clientLoader / clientAction 覆盖客户端那一部分。
- `useBlocker`：小程序页面栈跳转是平台调用，拦不住系统返回与用户点 tabBar；本包的 middleware 只能拦截适配层发起的导航。
- `useParams()` 恒为 `{}`：参数请走 query（`useSearchParams()`）。
- `useLocation().hash` 恒为 `''`，`state` 恒为 `null`。

## License

[MIT](./LICENSE) © react-router-taro contributors
