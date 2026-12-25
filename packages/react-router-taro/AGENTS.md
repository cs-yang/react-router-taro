# react-router-taro — Agent 使用约定

面向 AI coding agent 的调用规则。本包是 **react-router v8 风格的 Taro 路由适配层**，不是官方 `react-router` 的封装；业务 API 只保留官方同名，底层映射到 Taro 页面栈，同时支持微信小程序与 H5。

## 硬规则（必须遵守）

1. **不要安装或导入官方 `react-router` / `react-router-dom`**。Taro 自带按小程序规范实现的路由系统，两套 history 会冲突。所有路由 API 只从 `react-router-taro` 导入。
2. **只使用主入口的官方同名 API**。不要 import `react-router-taro/internal`（仅供编译期分包 register 使用），不要依赖任何非官方导出或私有类型。
3. **只注册一个编译期插件**：`config/index.ts` 的 `mini.webpackChain` 与 `h5.webpackChain` 都注册 `VirtualRoutesPlugin`（来自 `react-router-taro/plugin`）。`app.config.ts` 的 `pages` / `subPackages` 由插件生成并覆盖手写内容，不要手改或另写同步脚本。
4. **页面路径即文件路径**：`src/pages/**` 任意文件名/文件夹名自动成为主包页面；`src/sub-packages-*` 自动成为分包；插件选项 `subPackages: ['a']` 对应 `src/a/**`。跳转路径以 `/` 开头，且与 `src` 下目录一致。
5. **tabBar 页不支持 query**：`useNavigate('/pages/profile/index?from=index')` 命中 tabBar 时 query 被忽略并调用 `switchTab`。跨页传参用 `useSearchParams()`（非 tabBar 页）、`Taro.eventCenter`、`Taro.preload` 或全局 store。tabBar 清单由 `app.tsx` 在 `useLaunch` 写入 `globalData.tabBarList`，不要新增 `tabBarPages` 之类的额外配置。
6. **`loader` / `action` 参数用 `query`，不是 `URL` / `request`**：`DataFunctionArgs` 提供 `path` / `search` / `url`（字符串）/ `query`（普通对象）/ `params` / `context`；`action` 额外提供 `json`（`useSubmit()` 提交的数据）。`useParams()` 恒为 `{}`，不要设计 `/detail/:id` 动态路径段。
7. **不要照搬官方未暴露的能力**：`<Routes>` / `<Route>` / `<Outlet>` / `useBlocker` / `useFormAction` / `useAsyncValue` / `useViewTransitionState` 等均不可用，原因见 `README.md`。清空页面栈用 `Taro.reLaunch({ url })`；`navigate(delta)` 映射 `Taro.navigateBack`（正数也后退）。
8. **middleware 不覆盖冷启动**：只在适配层发起的导航执行（全局 → 页面级 → 导航）；冷启动直达页面需要鉴权时，把校验也放进 `loader`。
9. **两端用同一套 API**：H5 没有全局 `getApp`，统一走 `Taro.getApp()`；不要写端侧分支。
10. `useSubmit()` 是命令式 `submit(json)`，没有 `<Form>`；`useFetcher()` 没有 `fetcher.Form`，action 成功后会自动 revalidate 当前页 loader。

## 最小正确用法

`config/index.ts`：

```ts
import { VirtualRoutesPlugin } from 'react-router-taro/plugin'

export default defineConfig<'webpack5'>(async merge => {
  const options = { subPackages: ['a'] }
  const register = (chain: any) => {
    chain.plugin('virtual-routes').use(VirtualRoutesPlugin, [options])
  }
  return merge({}, {
    mini: { webpackChain: register },
    h5: { webpackChain: register },
  })
})
```

`src/app.tsx`：

```tsx
import Taro, { useLaunch } from '@tarojs/taro'
import { createMemoryRouter, RouterProvider } from 'react-router-taro'
import { TAB_BAR_LIST } from './tab-bar'

// 路由表默认来自编译期生成的 react-router-taro/routes，无需 import 或手写
const router = createMemoryRouter()

function App({ children }) {
  useLaunch(() => {
    const app = Taro.getApp?.()
    if (!app) return
    app.globalData = app.globalData ?? {}
    app.globalData.tabBarList = TAB_BAR_LIST.map(item => `/${item.pagePath}`)
  })
  return <RouterProvider router={router}>{children}</RouterProvider>
}
```

页面（`src/pages/detail/index.tsx`，任意文件名/文件夹名自动注册）：

```tsx
import { useLoaderData, useNavigate, useSearchParams } from 'react-router-taro'
import type { LoaderFunction } from 'react-router-taro'

export const loader: LoaderFunction = async ({ query }) => ({ id: query.id })

export default function Detail() {
  const data = useLoaderData<{ id?: string }>()
  const [query] = useSearchParams()
  const navigate = useNavigate()
  // navigate('/pages/profile/index')  // tabBar 页，忽略 query
  // navigate('/sub-packages-shop/detail/index')  // 分包页
  return null
}
```

## 常见错误

| 不要这样写 | 原因 | 正确写法 |
|---|---|---|
| `import { useNavigate } from 'react-router'` | 与 Taro 路由系统两套 history 冲突 | 从 `react-router-taro` 导入 |
| `navigate('/pages/profile/index?from=detail')`（profile 是 tabBar 页） | `switchTab` 不能带 query，参数被忽略 | 无参跳转，参数走 `Taro.eventCenter` / store |
| `loader({ request }) { return request.json() }` | 小程序没有 `Request` / `URL` | `action({ json })`；query 用 `query.id` |
| `/detail/:id` 动态路径 + `useParams()` | 小程序页面编译期静态注册，`useParams()` 恒为 `{}` | `/pages/detail/index?id=1` + `useSearchParams()` |
| 手写 `app.config.ts` 的 `pages` / `subPackages` | 编译期插件会覆盖 | 建目录 / 配 `VirtualRoutesPlugin` 的 `subPackages` |
| `createMemoryRouter({ routes: [...] })` 全量传路由表 | 默认已加载虚拟路由表 | 仅在需要覆盖某个 path 时传 `routes`（按 path 浅合并） |
| 冷启动直达页面靠 middleware 鉴权 | middleware 只在适配层导航时执行 | 校验同时放进 `loader` |
| `<Routes>` / `<Outlet>` / `useBlocker` | 依赖运行时嵌套路由表或系统拦截 | 平铺页面 + 页面级 middleware；系统返回拦不住 |

## 参考

- `./README.md` — 公开 API 清单、使用示例与已知边界
- [实现原理（architecture.md）](https://github.com/cs-yang/react-router-taro/blob/main/docs/architecture.md) — 虚拟模块、Babel AST 提取、分包 loader 隔离、H5 兼容细节
