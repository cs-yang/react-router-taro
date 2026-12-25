# react-router-taro

基于 **Taro CLI 4.3.3** 标准模板（React 18 + Webpack5 + TypeScript）的微信小程序 / H5 示例项目，提供一层只暴露 **react-router v8 官方同名 API** 的路由适配层：业务代码可以用熟悉的 `useNavigate` / `useLocation` / `useParams` / `useSearchParams` / `useMatch` / `useLoaderData` / `useRevalidator` / `useSubmit` / `Link` / `NavLink` 写法操作 Taro 页面栈，不夹带私有导航选项；并补齐了小程序侧的 **clientLoader / clientAction / middleware**（react-router 的数据模式在小程序里无法直接照搬，原因见下）。

## 技术栈

| 项 | 版本 |
|---|---|
| Taro CLI / 运行时 | 4.3.3（官方 `taro init` 默认模板） |
| React | 18 |
| 构建 | Webpack 5 |
| 语言 | TypeScript 5.4 |
| query-string | 8.2.0（query 解析与序列化，兼容小程序 JSCore） |
| path-to-regexp | 8.4.2（路径模式编译与匹配，CJS 产物，兼容小程序运行时） |
| 构建期插件 | `packages/react-router-taro/plugin`（webpack 插件 + Babel AST 提取 + virtual module） |
| 目标平台 | 微信小程序（`weapp`）与 H5（`h5`） |

## 为什么是适配层，而不是直接安装 react-router@8

- **版本门槛**：react-router v8 要求 React ≥ 19.2.7，而 Taro CLI 4.3.3 官方模板是 React 18（v7 的 peer 是 `react >= 18`，可装，但它同样解决不了下面的问题）。
- **运行时缺失**：v8 声明式模式（`BrowserRouter`）依赖 `window.history` / `window.location` / `window.document`，小程序运行时没有 `window`。
- **模式不兼容**：v8 数据模式、框架模式依赖 `fetch`、`Request/Response`、Vite 7 等，不适用于小程序。
- **页面注册机制**：小程序页面由 `src/app.config.ts` 的 `pages` 在编译期决定，无法像 react-router 那样运行时声明 `<Routes>/<Route>`。

**为什么没有直接用官方 `createMemoryRouter` + `RouterProvider`**（这是绕开版本门槛的常见想法，但并不管用）：

- `RouterProvider` 渲染的是 React 子树，不是小程序页面。小程序跳页 = 平台销毁 / 创建页面，React 树整体重挂，`<Routes>` 匹配结果变化只会替换**当前页面内部**的子树；想让 URL 变化对应页面切换，仍然必须调 Taro 的导航 API。
- 每页各建一份 memory router 会让路由状态分裂：loader 数据不跨页保留，每次进页面都要重建 router 并重跑 loader。
- memory router 的内存 URL 与小程序真实 URL 完全脱钩，会出现两套 URL / 参数体系。

因此本项目在适配层里自己实现小程序侧的 router：路由表 + loader 缓存 + middleware 链，页面由平台注册、页面组件通过 hook 消费数据（见「数据模式」一节）。`packages/react-router-taro` 主入口**只导出 react-router 官方同名 API**，其余实现（Context、分包注册、私有类型等）全部收进内部模块，底层映射到 Taro 原生路由 API，不引入任何 DOM / Web History 依赖，也不扩展 v8 之外的导航参数。

**分层约定**：适配层 `packages/react-router-taro`（独立 npm 包）只提供能力，不含任何业务代码；路由表默认由编译期生成的 `react-router-taro/routes` 提供，页面自己的 loader / action / middleware 写在页面 `index.tsx` 里，在应用入口 `src/app.tsx` 创建 router 实例并用 `<RouterProvider>` 包裹页面下发下去。依赖方向始终是「业务 → 适配层」。

**文件路由（编译期生成）**：页面不需要在业务代码里登记路径 —— `packages/react-router-taro/plugin`（webpack 插件）扫描 `src/pages/**` 下任意文件名/文件夹名的页面文件（`src/pages/user/profile.tsx` → `pages/user/profile`），把页面文件或同名 `*.route.ts` 导出的 `loader / action / middleware` 提取成虚拟模块，再汇总为 `react-router-taro/routes`，并把页面路径同步回 `src/app.config.ts` 的 `pages`。`createMemoryRouter()` 默认加载这份路由表，业务侧无需 import（详见「数据模式」一节）。

**分包配置自动生成**：`src/sub-packages-*` 目录会自动识别为分包；在 `config/index.ts` 的 `virtual-routes` 选项里声明 `subPackages: ['a']` 时，`src/a/**` 也成为分包。插件自动把两者同步到 `src/app.config.ts` 的 `subPackages`（无需手写 `root` / `pages`），并生成对应虚拟路由表。分包页面的 `loader / action / middleware` 不从主包导入，而是由分包页面模块求值时通过内部入口 `react-router-taro/internal` 调用 `registerSubpackageRoutes` 注册到主包 router，保证 loader 只随分包 chunk 按需下载（详见「分包配置自动生成」一节）。

> Taro 小程序端只创建一个 React 根（`AppWrapper`），用户写的 `App` 组件的 `children` 就是当前页面，所以 App 下的 Context 能覆盖到页面，`RouterProvider` 的写法在小程序端是有效的。

## 快速开始

```bash
pnpm install
pnpm dev:weapp     # 小程序开发模式（watch）
pnpm build:weapp   # 小程序生产构建，产物在 dist/
pnpm dev:h5        # H5 开发模式（watch）
pnpm build:h5      # H5 生产构建，产物在 dist/
```

> `build:weapp` / `dev:weapp` / `build:h5` / `dev:h5` / `typecheck` 都会先自动构建 `packages/react-router-taro`（产出 `dist/`），因为包以 npm 包形态被引用，类型与运行时都来自 `dist/`，无需手动执行额外脚本。

用微信开发者工具导入 `dist/` 目录即可预览（`project.config.json` 使用 `touristappid` 测试号）。

> `build:weapp` / `dev:weapp` 前会自动执行 `pnpm clean` 清理 `dist/`。本机 Taro CLI 4.3.3 在 `dist/` 已存在时再次构建会挂起，因此不要绕过清理步骤直接调用 `taro build`。

> 编译期生成的虚拟模块落在 `node_modules/.cache/taro-virtual-modules/`（不进版本库，也不在小程序产物里），每次构建都会按当前 `src/pages` 重新生成。

类型检查：

```bash
./node_modules/.bin/tsc --noEmit
```

## API 对照

| 适配层导出 | 底层 Taro API | 说明 |
|---|---|---|
| `useNavigate()` | `navigateTo` / `redirectTo` / `switchTab` / `navigateBack` | `to` 为以 `/` 开头的页面路径、`To` 对象或数字 delta；`navigate(-1)` → `navigateBack`；命中 tabBar 清单时自动 `switchTab`（`switchTab` 不能带 query，tabBar 页不支持 query 传参，query 会被忽略）；`{ replace: true }` → `redirectTo`，默认 `navigateTo` |
| `useLocation()` | `getCurrentPages()` + `useRouter()` | 返回 `{ pathname, search, hash, state, key }`，其中 `hash` 恒为 `''`、`state` 为 `null`、`key` 固定为 `'default'` |
| `useParams()` | — | 静态页面表下无动态路径段，恒返回 `{}`；query 统一用 `useSearchParams()` 读取 |
| `useSearchParams()` | `useRouter().params` + `useNavigate()` | 返回 `[query, setSearchParams]`，`query` 是普通对象（重复键为数组），取值用 `query.id`；`setSearchParams` 接受对象或查询串，默认 `navigateTo`，`{ replace: true }` → `redirectTo` |
| `useMatch(pattern)` | `useLocation()` | 路径模式由 `path-to-regexp` 编译，支持 `:name`、`{/:name}` 可选段、`*name` 通配；命中返回 `PathMatch`（含 `params` / `pathname` / `pathnameBase` / `pattern`），未命中或模式非法返回 `null`；只匹配 pathname，pattern 里的 query 不参与匹配 |
| `useLoaderData<T>()` | 路由表的 `loader` | 返回当前页面 clientLoader 的数据（未就绪时为 `undefined`）；数据按 `path + search` 缓存在 router 实例上，跨页面共享 |
| `useRevalidator()` | 路由表的 `loader` | 返回 `{ state, revalidate }`，`state` 为 `idle / loading / ready / error`，`revalidate()` 强制重新执行 loader |
| `useSubmit<T>()` | 路由表的 `action` | 返回 `submit(json)`，执行当前页面的 clientAction 并返回结果；提交数据以 JSON 对象直接交给 action 的 `json` 字段（对齐官方 `useSubmit` 命名，小程序无表单故为命令式提交） |
| `useActionData<T>()` | 路由表 `action` 结果缓存 | 返回当前路由最近一次 action 的结果（未提交时为 `undefined`） |
| `useFetcher<T>()` | 路由表的 `loader` / `action` | 返回 `{ state, data, load, submit }`，不触发页面跳转地调用 loader / action；支持 `fetcher.load(to)`、`fetcher.submit(json, { to })`，返回 redirect 时仍会导航；action 成功后自动 revalidate 当前页 loader；小程序无 HTML Form，故不含 `fetcher.Form` |
| `useFetchers()` | router 实例 | 返回当前页面活跃 fetcher 的 `{ state, data }` 快照数组；离开页面的 idle fetcher 会被排队回收，兼容 H5 驻留页面 |
| `useMatches()` | 路由表 | 返回当前页面的单层匹配链 `[{ id, pathname, params, data, handle }]`（小程序无嵌套路由） |
| `useRouteError()` | loader 错误缓存 | 返回当前路由 loader 抛出的错误 |
| `useRouteLoaderData<T>(routeId)` | loader 缓存 | 按 route id（本适配层即页面 path）读取 loader 数据，可跨页读取 |
| `useNavigation()` | router 实例 | 返回 `{ state, location }`，`state` 为 `idle / loading`，反映适配层发起的导航中间件阶段；loader 执行态由 `useRevalidator().state` 反映 |
| `useNavigationType()` | router 实例 | 返回最近一次导航方式 `POP`（后退 / switchTab）/ `PUSH`（navigateTo）/ `REPLACE`（redirectTo），冷启动默认 `POP` |
| `useRouterState()` | router 实例 | 返回 `{ location, matches, navigation, fetchers, historyAction }` 状态快照（对齐官方实验性 `useRouterState`） |
| `useInRouterContext()` | React Context | 判断当前组件是否在 `<RouterProvider>` 之下，不抛错 |
| `useHref(to)` | `toUrl` | 把 `To` 解析成小程序 / H5 可用的路径字符串（丢弃 hash） |
| `useLinkClickHandler(to, options?)` | `useNavigate` | 返回可直接用于 `onClick` 的跳转处理函数 |
| `redirect(to, options?)` | `navigateTo` / `redirectTo` / `switchTab` | 在 loader / action 里 `return redirect('/pages/index/index')` 即触发跳转（对齐 v8 的 `redirect`）；非 hook，可在任何地方调用 |
| `createMemoryRouter(options?)` | — | 创建 router 实例（对齐官方 `createMemoryRouter` 命名，参数按小程序适配）：默认加载编译期路由表 `react-router-taro/routes`；`routes` 选项按 path 浅合并覆盖指定项；`middleware` 为全局中间件。实例公开成员仅 `routes` / `state` / `navigate` / `revalidate()` / `subscribe()`（对齐官方 Router 的数据模式，内部匹配与 loader 调度不对外暴露） |
| `<RouterProvider router={router}>` | React Context | 在 `App` 组件里包裹页面，把 router 实例下发给所有页面（对应 react-router 的 `RouterProvider`） |
| `Link` | `<View onClick>` | 支持 `to` / `replace` 及 `View` 原生属性 |
| `NavLink` | `Link` + `useMatch` | `className` / `style` 支持 render props 函数 `(state: { isActive, isPending, isTransitioning }) => ...` |

类型导出同样只保留官方同名：`To`、`NavigateOptions`、`NavigateFunction`、`Location`、`PathPattern`、`PathMatch`、`NavLinkRenderProps`、`LinkProps`、`NavLinkProps`、`RouterProviderProps`、`RouteObject`、`LoaderFunction`、`ActionFunction`、`MiddlewareFunction`、`Fetcher`、`Navigation`、`NavigationType`。内部实现（Context、`useRouteMatchInternal`、分包注册、`RouteContext` / `QueryParams` / `RouterOptions` 等私有类型）不通过主入口暴露，编译期生成的分包 register 走 `react-router-taro/internal`。

**未暴露的官方 hooks 及原因**：`useAsyncError` / `useAsyncValue`（依赖 `<Await>` / defer）、`useBeforeUnload`（依赖 `window.beforeunload`）、`useBlocker` / `usePrompt`（拦不住系统返回与用户点 tabBar）、`useFormAction`（依赖 HTML `<Form>`）、`useOutlet` / `useOutletContext` / `useRoutes`（依赖运行时嵌套路由表）、`useResolvedPath`（依赖嵌套路由层级做相对路径解析）、`useRouteDiscovery`（lazy route discovery，本项目为编译期静态路由表）、`useViewTransitionState`（依赖 DOM View Transitions）。

### 使用示例

```tsx
import { Link, useNavigate, useSearchParams } from 'react-router-taro'

export default function Demo() {
  const navigate = useNavigate()
  const [query, setSearchParams] = useSearchParams()

  return (
    <View>
      <Link to='/pages/detail/index?id=1'>查看详情</Link>
      <Button onClick={() => navigate('/pages/detail/index', { replace: true })}>替换当前页</Button>
      <Button onClick={() => setSearchParams({ id: '1', page: 2 })}>改参数</Button>
      <Text>当前 id：{query.id ?? '(空)'}</Text>
    </View>
  )
}
```

## 数据模式：clientLoader / clientAction / middleware

react-router 的 `<Routes>` + 数据路由在小程序里无法照搬（页面由平台在编译期注册、每页是独立 React 根），所以这里自己实现小程序侧的那部分能力：路由表 + loader 缓存 + middleware 链。

**路由模块**（直接写在页面文件里，或可选放到同名 `*.route.ts` / `index.tsx` 同目录的 `route.ts` 中，后者优先；导出名支持 `export const` / `export function` / `export { ... }`）

```tsx
// src/pages/detail/index.tsx
import type { ActionFunction, LoaderFunction } from 'react-router-taro'

export const loader: LoaderFunction = async ({ query }) => ({
  id: query.id ?? '',
  name: '示例用户',
})

export const action: ActionFunction = async ({ json }) => ({ ok: true, received: json })

export default function Detail() {
  // 页面组件……
}
```

**loader / action 的参数**（对齐 react-router v8 的 `DataFunctionArgs`）：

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

**虚拟注册（编译期）**：`packages/react-router-taro/plugin/index.ts` 是挂在 Taro webpack 配置上的插件，构建时做五件事：

1. 扫描 `src/pages/**`（主包）与分包目录（配置声明的 `src/<name>/**` 及自动识别的 `src/sub-packages-*`）下任意 `.tsx` / `.ts` / `.jsx` / `.js` 页面文件（排除 `*.config.*`、`*.route.*`、`route.*`、`*.d.ts` 与 `_` 开头文件），页面路径即相对 `src/` 的路径去掉扩展名；每个页面优先取同名 `*.route.ts` 或 `route.ts` 作为独立 route module，没有则用页面文件本身。先用 Babel 剥离 TS / 编译 JSX，再用 `es-module-lexer` 识别 `loader / action / middleware` 导出名（对齐 react-router 官方做法，支持 `export const`、`export async function`、`export { impl as loader }` 等写法）；
2. 用 Babel AST 连同它们依赖到的**本地声明与 import 一起**搬进独立虚拟模块（类型标注会被剥掉，相对 import 会被绝对化）；
3. 生成主包汇总索引 `react-router-taro/routes` 与各分包索引 `react-router-taro/routes/<root>`，并把全部虚拟文件写到 `node_modules/.cache/taro-virtual-modules/`；
4. 按扫描结果同步 `src/app.config.ts` 的 `pages` 与 `subPackages` 列表（仅在内容变化时写盘；在 `config/index.ts` 给插件传 `appConfig: false` 可关闭）；
5. 自动给分包页面注入 `import 'react-router-taro/routes/<root>/register'`，让分包路由在页面模块求值时注册进主包 router。

产物形如（术语对齐 react-router v8：导出 loader / action 的那层叫 **route module**，汇总那层才叫 **routes**）：

```text
react-router-taro/routes                         → export default RouteObject[]   # 主包路由表（routes）
react-router-taro/routes/<root>                  → export default RouteObject[]   # 分包路由表
react-router-taro/routes/<root>/register         → registerSubpackageRoutes('<root>', routes)
react-router-taro/routes/route-modules/pages/detail/index → { path, loader, action }  # 单页路由模块
```

这样做的三个原因：

- **文件路由，页面与路径零登记**：新增页面只要建 `src/pages/**/*.tsx`（文件名/文件夹名任意，如 `src/pages/user/profile.tsx`），路由表和 `app.config.ts` 的 `pages` 都会自动更新；新增分包只要建 `src/sub-packages-*` 目录，或在 `virtual-routes` 选项里加包名并建 `src/<name>/**`；
- **页面组件不进 app chunk**：只有主包页面的 loader / action / middleware 实现被搬到 app chunk，页面组件仍然只在自己的页面 chunk 里，不会被重复打包；
- **分包 loader 只随分包下载**：分包页面的 route module 不进主包虚拟路由表，因此不会污染 `app.js` / `common.js`，只有进入该分包时才会加载并注册。

> 不用 `require.context` 的原因：它在运行时 require 页面模块，会把页面组件整体打进 app chunk；页面组件有且只需要出现在页面 chunk 中。

> 虚拟文件按命名空间分目录存放（`node_modules/.cache/taro-virtual-modules/react-router-taro/**`），每次构建按内容幂等写盘、只清理不再需要的旧文件，避免 H5 watch 自触发无限重编译。

**路由表**（默认来自编译期生成的 `react-router-taro/routes`，业务侧零配置）

`createMemoryRouter()` 默认加载编译期生成的路由表，不需要手写 `appRoutes` 或 `import virtualRoutes`。只有需要覆盖某个 path 的配置时才传 `routes`，按 path 浅合并（同 path 覆盖指定字段，未命中的追加）：

```ts
const router = createMemoryRouter({
  routes: [
    // 覆盖 /pages/detail/index 的 loader，其余字段（action / middleware）保留
    { path: '/pages/detail/index', loader: async () => ({ id: 'custom' }) },
  ],
})
```

页面级中间件写在页面 `index.tsx` 里，同样会被虚拟注册：

```tsx
// src/pages/detail/index.tsx
export const middleware: MiddlewareFunction = ({ next }) => {
  // ...
  next()
}
```

> 虚拟模块的类型声明随包提供（`packages/react-router-taro/src/virtual.d.ts`），用户项目无需额外写 `.d.ts`。

**在应用入口注入**（`src/app.tsx`）

```tsx
import { createMemoryRouter, RouterProvider } from 'react-router-taro'
import type { MiddlewareFunction } from 'react-router-taro'

const logNavigation: MiddlewareFunction = ({ to, next, state }) => {
  state.navCount = ((state.navCount as number) ?? 0) + 1
  next()
}

const router = createMemoryRouter({ middleware: [logNavigation] })

function App({ children }) {
  return <RouterProvider router={router}>{children}</RouterProvider>
}
```

适配层不引用任何业务模块，业务创建 router 实例后通过 Context 下发；页面没被 `RouterProvider` 包裹时，hooks 会抛出带指引的错误。

**页面里消费数据**

```tsx
const data = useLoaderData<DetailData>()          // 读 clientLoader 结果
const { state, revalidate } = useRevalidator()    // 手动刷新
const submit = useSubmit<{ ok: boolean }>()        // 提交 clientAction
const actionData = useActionData<{ ok: boolean }>() // 读取最近一次 action 的结果
```

**middleware（全局 + 页面级两层）**

middleware 分两层，执行顺序是 **全局 → 页面级 → 导航**：

```ts
// ① 全局中间件：src/app.tsx，所有导航都跑
//    适合埋点、日志、统一预取这类全局事务
export const logNavigation: MiddlewareFunction = ({ to, next, state }) => {
  state.navCount = ((state.navCount as number) ?? 0) + 1
  console.log(`[middleware:global] → ${to}`)
  next()
}

// 在 src/app.tsx：createMemoryRouter({ middleware: [logNavigation] })
```

```ts
// ② 页面级中间件：src/auth.ts 定义，挂在受保护页面自己身上
export const requireAuth: MiddlewareFunction = ({ next, state }) => {
  if (!auth.logged) {
    void Taro.showToast({ title: '请先登录后再访问', icon: 'none' })
    return false          // 返回 false → 阻止导航
  }
  state.logged = true     // state 即 v8 的 context，loader / action 能读到 context.logged
  next()                   // 放行；next('/other') 可改写导航目标
}
```

```tsx
// ③ 页面挂载自己的中间件：src/pages/detail/index.tsx
//    编译期会被虚拟注册进路由表，不需要手写路径
export const middleware: MiddlewareFunction[] = [requireAuth]
```

- 返回值语义：`undefined` / `true` 放行；`false` 阻止导航；字符串或对象等价 `next(返回值)`，改写导航目标。
- `state` 是路由级共享对象（挂在 router 单例上），可用来放登录态、计数、权限信息等中间件需要的数据；它就是 v8 里的 `context`，loader / action 收到的 `context` 指向同一个对象。
- 被拦截时 `navigate()` 返回 `false`，页面不会跳转。

**为什么鉴权放页面级而不是全局**：这与 react-router v8 的建议一致 —— 授权中间件应挂在受保护的路由上，而不是在全局中间件里按路径前缀硬编码判断（v8 文档明确劝阻 `url.pathname.startsWith("/admin")` 这类写法）。挂在页面上的好处是新增受保护页面时不用回头改全局文件。

> ⚠️ 与 v8 的一个差异：v8 的 middleware 是**包住 loader** 的（叶子节点的 `next()` 才执行 loaders），所以直接输入 URL 冷启动也会跑鉴权。本项目的 middleware 只在 `useNavigate` / `Link` 发起的导航时执行，**冷启动直达页面不会触发** —— 需要覆盖冷启动时，把校验也放进 loader（本项目详情页的 `loader` 会返回 `authorized` 作为兜底）。

**在 loader / action 里跳转**（对齐 v8 的 `redirect`）

```ts
import { redirect } from 'react-router-taro'

export const loader: LoaderFunction = async ({ query }) => {
  if (query.redirect === '1') return redirect('/pages/index/index')   // 跳走
  return { ok: true }
}

export const action: ActionFunction = async ({ json }) => {
  if (json?.redirect) return redirect('/pages/profile/index')      // 提交后跳走
  return { ok: true, received: json }
}
```

- `redirect` 是**非 hook** 的工具函数，可以 import 后在任何地方调用；`return` 或 `throw` 它都识别。
- 与 v8 的差异：v8 的 `redirect` 返回一个 `Response`（依赖 `fetch` / `Headers`），小程序运行时没有这些，所以本包返回的是一个内部标记对象，由 `useLoaderData` / `useSubmit` 识别后执行导航。
- redirect **不是数据**，不会进入 loader 缓存；跳转目标会单独记在 loader 状态里，保证预取阶段的结果也能在页面挂载时被识别（不会重复请求、也不会漏跳）。
- 真正命令式的非 hook 跳转用 router 实例的 `router.navigate(to, options)`。

**数据缓存**：loader 结果按 `path + search` 缓存在 router 单例上（小程序每页独立 React 根，状态必须放在 React 之外才能跨页共享）。命中缓存不会重复请求，需要刷新时用 `revalidate()`。

## 分包配置自动生成（编译期）

小程序分包必须在 `app.config.ts` 里静态声明，平台按 `root` 按需下载，不能在运行时动态新增分包或动态注册页面。因此这里由 `virtual-routes` 插件在编译期自动生成 `subPackages` 配置，不需要手写 `root` / `pages`。插件是 `pages` 与 `subPackages` 的唯一来源：手写的列表会被覆盖，扫描结果为空分包时会清空旧的 `subPackages`（传 `appConfig: false` 可关闭自动同步）。

分包目录有两种来源（取并集）：

1. **自动识别**：`src/sub-packages-*` 目录（如 `src/sub-packages-shop/**`）自动成为分包，`root` 即目录名 `sub-packages-shop`；
2. **配置声明**：在 `config/index.ts` 的 `virtual-routes` 选项里声明 `subPackages`，包名直接对应 `src` 下的目录名（如 `['a']` → `src/a/**`，`root: 'a'`）。

```ts
const subPackages = ['a']

chain.plugin('virtual-routes').use(VirtualRoutesPlugin, [
  {
    subPackages,
  },
])
```

以上两项同时使用，插件自动生成：

```json
{
  "pages": ["pages/index/index", "pages/detail/index", "pages/profile/index", "pages/v8-lab/index"],
  "subPackages": [
    { "root": "a", "pages": ["detail/index"] },
    { "root": "sub-packages-shop", "pages": ["detail/index"] }
  ]
}
```

跳转直接走 `useNavigate` / `Link`，路径与物理目录一致：

```tsx
navigate('/sub-packages-shop/detail/index')
navigate('/a/detail/index')
```

**loader 隔离**：主包 `react-router-taro/routes` 只汇总 `src/pages/**`；分包页面由插件自动注入

```ts
import 'react-router-taro/routes/<root>/register'
```

在页面模块求值时调用 `registerSubpackageRoutes('<root>', routes)`（来自内部入口 `react-router-taro/internal`），把分包页面的 `loader / action / middleware` 动态注册进主包 router。这样分包 loader 不会被静态引用进 `app.js` / `common.js`，而是只随该分包 chunk 加载；`useLoaderData()` / `useSubmit()` 照常可用（进入分包页面时，页面模块先执行注册，再触发 loader）。

验证方式（构建后检查产物）：

```bash
grep -rl "SUBPACKAGE_SHOP_LOADER_MARKER\|CONFIGURED_SUBPACKAGE_A_LOADER_MARKER" dist
# 只应输出 dist/sub-packages-shop/detail/index.js 与 dist/a/detail/index.js，不含 dist/app.js 或 dist/common.js
```

**分包大小输出**：生产构建完成后，插件会在控制台打印主包与每个分包的大小（含文件数，超过微信 2 MB 单包限制时给出提示），例如：

```text
[react-router-taro] 生产构建分包大小：
  主包                        380.90 KB  (26 个文件)
  a                           1.49 KB  (4 个文件)
  sub-packages-shop           1.54 KB  (4 个文件)
```

不需要时可在插件选项里传 `reportSize: false` 关闭。

Taro 的 `MiniPlugin` 在 `compiler.hooks.run` 才读取 `app.config.ts`，`VirtualRoutesPlugin.apply` 早于该时机，因此在插件内部同步配置即可，使用方只需注册插件。

## H5 兼容（同一套 API，不引入 react-router）

Taro H5 自身按小程序路由规范实现了 `navigateTo` / `redirectTo` / `switchTab` / `getCurrentPages` / `useRouter`，因此这套适配层可直接跨端使用，**不需要也不应该**再引入官方 `react-router`（两套 history 会冲突）。

配置只需 3 处：

1. `config/index.ts` 在 `mini.webpackChain` 与 `h5.webpackChain` 注册同一个 `VirtualRoutesPlugin`（共用 `subPackages` 选项）；插件按 `process.env.TARO_ENV` 自动切换：
   - 小程序：主包 `react-router-taro/routes` 只含主包页面，分包由 `react-router-taro/routes/<root>/register` 在分包页面求值时注册，并输出分包大小；
   - H5：无物理分包，`react-router-taro/routes` 直接汇总全部页面（含分包目录），不生成 register 虚拟模块、不做分包大小统计。
2. tabBar 清单沿用同一份 `src/tab-bar.ts`：`app.ts` 在 `onLaunch` 写入 `globalData`，路由层通过 `Taro.getApp()` 读取；H5 同样支持 `Taro.getApp()` / `useLaunch`（注意 H5 没有全局 `getApp`），无需端侧分支或额外配置。
3. 运行时取当前路径与参数统一走 `Taro.getCurrentPages()`，小程序与 H5 行为一致。

H5 路由模式沿用 Taro 配置（`h5.router.mode` 默认 `hash`，可选 `browser` + `basename`）。

## 目录结构

```text
├── packages/react-router-taro/  # 适配层：独立 npm 包，可单独发布
│   ├── package.json             # 包元数据（exports / peerDependencies / build 脚本）
│   ├── src/                     # 运行时（进小程序产物）
│   │   ├── index.tsx            # 对外出口：仅官方同名 API（Link / NavLink + re-export）
│   │   ├── provider.tsx         # RouterProvider：把 router 实例通过 Context 下发
│   │   ├── context.ts           # 内部 RouterContext 与 useRouterInstance（不对外暴露）
│   │   ├── hooks.ts             # 官方同名 hooks + 内部 useRouteMatchInternal
│   │   ├── router.ts            # router 核心：路由表、loader 缓存、middleware 链、navigate
│   │   ├── internal.ts          # 内部入口：编译期分包 register + 私有类型
│   │   ├── types.ts             # 官方同名类型 + 内部私有类型
│   │   ├── utils.ts             # 路径、query 与 tabBar 判定
│   │   └── virtual.d.ts         # 虚拟模块的 ambient 类型声明（随包发布）
│   ├── plugin/                  # 构建期 webpack 插件（不进小程序产物）
│   │   └── index.ts             # virtual 模块落盘 + Babel AST 提取 + 路由表生成
│   ├── scripts/postbuild.mjs    # 构建后处理（拷贝 ambient 声明、补三斜线引用）
│   └── tsconfig.build.json / tsconfig.plugin.json
├── config/                      # Taro 构建配置（index / dev / prod）
├── src/
│   ├── app.config.ts            # 页面表与 tabBar（编译期注册）
│   ├── app.tsx / app.css        # 应用入口（RouterProvider 下发 router、onLaunch 写 tabBar 清单）与全局样式
│   ├── tab-bar.ts               # tabBar 页面清单（app.config 与 app.ts 共用）
│   ├── auth.ts                  # 登录态与鉴权中间件（页面级挂载用）
│   ├── components/demo-card.tsx
│   ├── pages/                   # 主包（任意文件名/文件夹名即路由）
│   │   ├── index/               # Link / useLocation / useNavigate / middleware 拦截演示
│   │   ├── detail/              # useSearchParams / clientLoader / clientAction 演示
│   │   │   └── index.tsx        #   页面组件可直接 export loader / action / middleware
│   │   ├── profile/             # tabBar 页与 NavLink / useMatch 演示
│   │   ├── verify/              # 官方同名 hooks 集中验证页（loader / action / error / fetcher / navigation 等）
│   │   └── v8-lab/              # react-router v8 运行时门槛实证页
│   ├── a/                       # 分包（由 virtual-routes 的 subPackages: ['a'] 声明）
│   │   └── detail/index.tsx     # 分包页面，loader 只随分包 chunk 加载
│   └── sub-packages-shop/       # 分包（src/sub-packages-* 自动识别）
│       └── detail/index.tsx     # 分包页面，loader 只随分包 chunk 加载
├── types/global.d.ts
└── dist/                        # 微信小程序构建产物
```

## 作为第三方包使用

适配层已经按「独立 npm 包」的形态组织，仓库里通过 pnpm workspace 链接（`react-router-taro@workspace:*`），使用方式与发布后一致：

```ts
// config/index.ts
import { VirtualRoutesPlugin } from 'react-router-taro/plugin'

export default defineConfig<'webpack5'>(async merge => {
  return merge({}, {
    mini: {
      webpackChain(chain) {
        chain.plugin('virtual-routes').use(VirtualRoutesPlugin, [
          {
            subPackages: ['a'],
          },
        ])
      },
    },
  })
})
```

只需注册这一个插件：`app.config.ts` 同步、babel-loader 注入、虚拟路由表生成与 loader 隔离全部由插件内部完成，使用方不需要关心。`subPackages` 传 `src` 下的分包目录名数组（如 `['a']` → `src/a/**`）；另外 `src/sub-packages-*` 目录无需配置即可自动识别为分包。

```tsx
// src/pages/detail/index.tsx
export const loader: LoaderFunction = async ({ query }) => ({ id: query.id })
```

发布流程：

```bash
pnpm -C packages/react-router-taro run build   # 产出 dist/（运行时 + plugin + d.ts）
pnpm -C packages/react-router-taro publish
```

> `publish` 会先跑 `prepublishOnly`：清理 `dist/` → 重新构建（运行时 + plugin + d.ts）。

包的两个入口：

| 入口 | 内容 | 使用方 |
|---|---|---|
| `react-router-taro` | 运行时：仅官方同名 API（hooks、`Link` / `NavLink`、`createMemoryRouter`、`RouterProvider`、`redirect`） | 小程序 / H5 业务代码 |
| `react-router-taro/plugin` | 编译期 webpack 插件 | `config/index.ts`（不进小程序产物） |
| `react-router-taro/internal` | 内部入口：分包 register 与私有类型（非业务 API） | 编译期生成的虚拟模块 |

> 虚拟模块的类型声明随包发布，使用方无需再写 `.d.ts`；`react-router-taro/routes` 与 `react-router-taro/routes/*` 的类型都是 `RouteObject[]`。


## 已知边界与注意事项

1. **不支持的能力**：`<Routes>/<Route>` 声明式页面表、`Outlet` 嵌套路由、react-router 原生的 `loader` / `action` 服务端管线、`useBlocker`、相对路径解析、路由 `state`、`hash`。原因是这些能力依赖小程序不具备的运行时或路由层级：
   - `<Routes>/<Route>` / `Outlet`：小程序页面在 `app.config.ts` 编译期注册，运行时无法声明路由表；且 React 组件树跨页不共享，没有 `Outlet` 的渲染宿主。
   - react-router 原生的 `loader` / `action`：数据路由依赖 `Request` / `Response` / `fetch` 与服务端或框架模式；本项目用自实现的 clientLoader / clientAction 覆盖"客户端加载与提交"这一部分。
   - `useBlocker`：依赖路由匹配上下文拦截导航，小程序页面栈跳转是平台调用，拦不住系统返回与用户点 tabBar；本项目的 middleware 只能拦截适配层发起的导航。
   - 相对路径解析：react-router 的相对路径基于嵌套路由层级，小程序页面是平铺的绝对路径，没有"相对"的基准。
   - 路由 `state` / `hash`：依赖 History 的内存态与 URL fragment，小程序 URL 无 hash、也没有可跨页透传的内存态（可用 `Taro.eventCenter` 替代）。
   - 清空页面栈请直接调用 `Taro.reLaunch({ url })`（react-router 没有对应 API，硬塞进 `NavigateOptions` 就是私有扩展）。
   - `navigate(delta)` 映射为 `Taro.navigateBack`：小程序只有后退栈，没有前进栈，因此 `navigate(1)` 也按后退处理（v8 中正数是前进）。
2. **tabBar 页面**：tabBar 清单只有一份数据（`src/tab-bar.ts`）——`src/app.config.ts` 用它生成 `tabBar.list`，`src/app.ts` 在 `onLaunch` 时把它写进 `globalData.tabBarList`，路由层运行时通过 `Taro.getApp()` 读取（小程序与 H5 均支持，H5 没有全局 `getApp`），命中清单里的页面时自动调用 `Taro.switchTab`。新增 tabBar 页面只需改 `src/tab-bar.ts` 一处。
3. **tabBar 传参**：微信规定 `switchTab` 的路径不能带参数，因此 `navigate('/pages/profile/index?from=index')` 命中 tabBar 页时会忽略 query 并调用 `Taro.switchTab('/pages/profile/index')`，tabBar 页不支持 query 传参；跨页透传请用 `Taro.eventCenter`、`Taro.preload` 或全局 store。
4. **参数形式**：`useParams()` 恒为 `{}`，query 一律通过 `useSearchParams()` 返回的 query 对象读写（`query.id`，重复键为数组），路由设计请用 `?id=1` 而非 `/detail/:id`；复杂对象建议走 `eventChannel` 或 `Taro.preload`。
5. **页面栈上限**：小程序页面栈最多 10 层，适配层不做静默降级，超限由小程序运行时处理。
6. **匹配能力**：`useMatch` 使用 `path-to-regexp` 的模式语法（`:name`、`{/:name}`、`*name`），与 react-router 的 `:name?` / `*` 写法略有差异；`useLocation().hash` 恒为空字符串、`state` 恒为 `null`、`key` 固定为 `'default'`。
7. **与 v8 的差异**：`useSearchParams()` 返回的是普通对象而非 `URLSearchParams` 实例，取值用 `query.id` 而不是 `query.get('id')`；其余 API 的调用方式与 v8 一致。
8. **redirect 的执行时机**：v8 的 `redirect` 是服务端 302，浏览器直接跟随；本包在 loader / action 里识别到 redirect 后才调用小程序导航 API，而 loader 是页面挂载后才触发的 —— 所以会**先渲染一帧目标页再跳走**。对「未登录跳登录页」这类场景，建议同时用页面级 middleware 拦截（导航前就拦下，不会有闪烁）。
9. **动态路径段**：小程序页面路径由 `app.config.ts` 在编译期注册，pathname 永远是静态 route，`useMatch('/pages/detail/:id')` 这类模式通常命中不了真实页面；`useParams()` 因此恒为 `{}`，参数请走 query（`useSearchParams()`）或 `Taro.eventCenter`。
10. **动态分包**：微信/Taro 的分包是静态配置（`subPackages` + `preloadRule`），不支持运行时动态新增分包或动态注册页面；本包提供的是编译期配置自动生成（`virtual-routes` 的 `subPackages` + `src/sub-packages-*` 自动识别），按需下载由平台完成。

## License

[MIT](./LICENSE) © react-router-taro contributors
