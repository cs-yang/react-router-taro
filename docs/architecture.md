# 实现原理（architecture）

本文记录 `react-router-taro` 的设计取舍与编译期实现，面向维护者和需要排查构建问题的人。使用方式见 [README.md](../README.md) 与 [AGENTS.md](../AGENTS.md)。

## 为什么是适配层，而不是直接安装 react-router

- **版本门槛**：react-router v8 要求 React ≥ 19.2.7，而 Taro CLI 4.3.3 官方模板是 React 18（v7 的 peer 是 `react >= 18`，可装，但同样解决不了下面的问题）。
- **运行时缺失**：v8 声明式模式（`BrowserRouter`）依赖 `window.history` / `window.location` / `window.document`，小程序运行时没有 `window`。
- **模式不兼容**：v8 数据模式、框架模式依赖 `fetch`、`Request/Response`、Vite 7 等，不适用于小程序。
- **页面注册机制**：小程序页面由 `src/app.config.ts` 的 `pages` 在编译期决定，无法像 react-router 那样运行时声明 `<Routes>/<Route>`。

**为什么没有直接用官方 `createMemoryRouter` + `RouterProvider`**（绕开版本门槛的常见想法，但并不管用）：

- `RouterProvider` 渲染的是 React 子树，不是小程序页面。小程序跳页 = 平台销毁 / 创建页面，React 树整体重挂，`<Routes>` 匹配结果变化只会替换**当前页面内部**的子树；想让 URL 变化对应页面切换，仍然必须调 Taro 的导航 API。
- 每页各建一份 memory router 会让路由状态分裂：loader 数据不跨页保留，每次进页面都要重建 router 并重跑 loader。
- memory router 的内存 URL 与小程序真实 URL 完全脱钩，会出现两套 URL / 参数体系。

因此适配层自己实现小程序侧的 router：路由表 + loader 缓存 + middleware 链；页面由平台注册，页面组件通过 hook 消费数据。主入口**只导出 react-router 官方同名 API**，Context、分包注册、私有类型全部收进内部模块，底层映射到 Taro 原生路由 API，不引入任何 DOM / Web History 依赖，也不扩展 v8 之外的导航参数。

> Taro 小程序端只创建一个 React 根（`AppWrapper`），用户 `App` 组件的 `children` 就是当前页面，所以 App 下的 Context 能覆盖到页面，`RouterProvider` 的写法在小程序端有效。

分层约定：适配层 `packages/react-router-taro`（独立 npm 包）只提供能力，不含业务代码；路由表默认由编译期生成的 `react-router-taro/routes` 提供，页面自己的 `loader / action / middleware` 写在页面文件里，应用入口 `src/app.tsx` 创建 router 实例并用 `<RouterProvider>` 下发。依赖方向始终是「业务 → 适配层」。

## 编译期虚拟注册机制

`packages/react-router-taro/plugin/index.ts` 是挂在 Taro webpack 配置上的插件，构建时做五件事：

1. 扫描 `src/pages/**`（主包）与分包目录（配置声明的 `src/<name>/**` 及自动识别的 `src/sub-packages-*`）下任意 `.tsx` / `.ts` / `.jsx` / `.js` 页面文件（排除 `*.config.*`、`*.route.*`、`route.*`、`*.d.ts` 与 `_` 开头文件），页面路径即相对 `src/` 的路径去掉扩展名；每个页面优先取同名 `*.route.ts` 或同目录 `route.ts` 作为独立 route module，没有则用页面文件本身。先用 Babel 转译 TS / 编译 JSX，再用 `es-module-lexer` 识别 `loader / action / middleware` 导出名（对齐 react-router 官方做法，支持 `export const`、`export async function`、`export { impl as loader }` 等写法）；
2. 用 Babel AST 连同它们依赖到的**本地声明与 import 一起**搬进独立虚拟模块（类型标注会被剥掉，相对 import 会被绝对化）；
3. 生成主包汇总索引 `react-router-taro/routes` 与各分包索引 `react-router-taro/routes/<root>`，把虚拟文件写到 `node_modules/.cache/taro-virtual-modules/`；
4. 按扫描结果同步 `src/app.config.ts` 的 `pages` 与 `subPackages` 列表（仅在内容变化时写盘；传 `appConfig: false` 可关闭）；
5. 自动给分包页面注入 `import 'react-router-taro/routes/<root>/register'`，让分包路由在页面模块求值时注册进主包 router。

产物形如（术语对齐 react-router v8：导出 `loader / action` 的那层叫 **route module**，汇总那层才叫 **routes**）：

```text
react-router-taro/routes                              → export default RouteObject[]   # 主包路由表（routes）
react-router-taro/routes/<root>                       → export default RouteObject[]   # 分包路由表
react-router-taro/routes/<root>/register              → registerSubpackageRoutes('<root>', routes)
react-router-taro/routes/route-modules/<pagePath>     → { path, loader, action, middleware }
```

这么做的三个原因：

- **文件路由，页面与路径零登记**：新增页面只要建 `src/pages/**/*.tsx`（文件名/文件夹名任意，如 `src/pages/user/profile.tsx`），路由表和 `app.config.ts` 的 `pages` 都会自动更新；新增分包只要建 `src/sub-packages-*` 目录，或在 `virtual-routes` 选项里加包名并建 `src/<name>/**`；
- **页面组件不进 app chunk**：只有主包页面的 `loader / action / middleware` 实现被搬到 app chunk，页面组件仍只在自己的页面 chunk 里，不会被重复打包；
- **分包 loader 只随分包下载**：分包页面的 route module 不进主包虚拟路由表，不会污染 `app.js` / `common.js`，只有进入该分包时才会加载并注册。

> 不用 `require.context` 的原因：它在运行时 require 页面模块，会把页面组件整体打进 app chunk；页面组件有且只需要出现在页面 chunk 中。

> 虚拟文件按命名空间分目录存放（`node_modules/.cache/taro-virtual-modules/react-router-taro/**`），只在内容变化时幂等写盘、只清理不再需要的旧文件。若每次 `beforeCompile` 删除并重写且把文件加入 `fileDependencies`，watchpack 会把自身写盘识别为变更，导致 H5 watch 无限重编译。

## 分包自动生成与 loader 隔离

小程序分包必须在 `app.config.ts` 静态声明，平台按 `root` 按需下载，不能在运行时动态新增分包或动态注册页面。因此由插件在编译期生成 `subPackages`：

- 自动识别：`src/sub-packages-*`（如 `src/sub-packages-shop/**`），`root` 即目录名；
- 配置声明：`config/index.ts` 的 `VirtualRoutesPlugin` 选项 `subPackages: ['a']` → `src/a/**`，`root: 'a'`。

两者取并集，插件是 `pages` 与 `subPackages` 的唯一来源：手写内容会被覆盖，扫描结果为空分包时会清空旧的 `subPackages`。

分包页面由插件自动注入 `import 'react-router-taro/routes/<root>/register'`，在页面模块求值时调用 `react-router-taro/internal` 的 `registerSubpackageRoutes('<root>', routes)` → 内部 `registerRoutesInternal`，把分包页面的 `loader / action / middleware` 动态注册进主包 router。这样分包 loader 不会被静态引用进 `app.js` / `common.js`，`useLoaderData()` / `useSubmit()` 照常可用（进入分包页面时页面模块先执行注册，再触发 loader）。

生产构建完成后，插件在 `compiler.hooks.done` 输出主包与各分包大小（含文件数，超过微信 2 MB 单包限制时提示），传 `reportSize: false` 可关闭。Taro `MiniPlugin` 在 `compiler.hooks.run` 才读取 `app.config.ts`，`VirtualRoutesPlugin.apply` 早于该时机，因此在插件内部同步配置即可，使用方只需注册这一个插件。

## H5 兼容与 fetcher 生命周期

Taro H5 自身按小程序路由规范实现了 `navigateTo` / `redirectTo` / `switchTab` / `getCurrentPages` / `useRouter`，因此适配层可跨端使用，不需要也不应引入官方 `react-router`（两套 history 会冲突）。

`mini.webpackChain` 与 `h5.webpackChain` 注册同一个 `VirtualRoutesPlugin`，插件按 `process.env.TARO_ENV` 切换：

- **小程序**：`react-router-taro/routes` 只汇总主包页面，分包由 `<root>/register` 注册，生产构建输出分包大小；
- **H5**：没有物理分包，`react-router-taro/routes` 直接汇总全部页面，不生成 register 虚拟模块、不做分包大小统计。

tabBar 清单由 `app.tsx` 在 `useLaunch` 写入 `globalData.tabBarList`，路由层通过 `Taro.getApp()` 读取。H5 没有全局 `getApp`，两端统一用 `Taro.getApp()`，无需端侧分支或额外配置（如 `tabBarPages`）。

H5 与小程序的一个关键差异：**Taro H5 会把离开页面留在 DOM 中**（`.taro_page_stationed`），React 组件树不卸载，`useEffect` cleanup 不执行，导致 `useFetcher()` 旧实例未被删除。参考官方 `activeFetchers` + `fetchersQueuedForDeletion`，本项目给 fetcher 绑定 `ownerPage`（`${pages.length}:${last?.path ?? last?.route ?? currentPathname()}`，因为 Taro H5 `getCurrentPages()` 每次返回浅拷贝对象，不能用对象引用比较）与 `seq`：`syncFetchers()` 把非当前页 fetcher 入队，idle 后回收；`getFetchers()` 只返回当前页；重复 `load/submit` 用 `seq` 丢弃过期结果；离开页面的 fetcher 回到 idle 但不写数据、不跟随 redirect、不冒泡错误；fetcher action 成功后 `revalidate()`。

`loaderKey(pathname, search)` 过滤 Taro H5 注入的 `stamp` / `$taroTimestamp` 并按参数名排序，保证 `useLocation()`、`useLoaderData()` 与 `router.revalidate()` 使用同一 loader 缓存键。

## 依赖说明

| 包 | 位置 | 说明 |
|---|---|---|
| `query-string` / `path-to-regexp` | `dependencies` | 运行时用（query 解析、路径模式匹配） |
| `@babel/core` / `parser` / `traverse` / `generator` / `preset-typescript` / `plugin-transform-react-jsx` | `dependencies` | 编译期插件用（Babel 转译 TS/JSX 与 AST 提取 `loader / action / middleware`），不进小程序产物 |
| `es-module-lexer` | `dependencies` | 编译期扫描 route module 导出名 |
| `webpack` | `peerDependencies`（optional） | 插件只用到它的类型；运行时的 `NormalModuleReplacementPlugin` 从 `compiler.webpack` 上取，因此没装 webpack 也能加载插件 |

插件是构建期依赖：它只在 `config/index.ts` 里被引用，不会被打进小程序产物。

## 目录结构

```text
├── packages/react-router-taro/  # 适配层：独立 npm 包，可单独发布
│   ├── package.json             # 包元数据（exports / peerDependencies / build 脚本）
│   ├── README.md                # 使用文档（随包发布）
│   ├── AGENTS.md                # AI agent 调用约定（随包发布）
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
├── docs/architecture.md         # 本文：实现原理
├── src/
│   ├── app.config.ts            # 页面表与 tabBar（编译期注册）
│   ├── app.tsx / app.css        # 应用入口（RouterProvider 下发 router、onLaunch 写 tabBar 清单）与全局样式
│   ├── tab-bar.ts               # tabBar 页面清单（app.config 与 app.ts 共用）
│   ├── auth.ts                  # 登录态与鉴权中间件（页面级挂载用）
│   ├── components/demo-card.tsx
│   ├── pages/                   # 主包（任意文件名/文件夹名即路由）
│   │   ├── index/               # Link / useLocation / useNavigate / middleware 拦截演示
│   │   ├── detail/              # useSearchParams / loader / action 演示
│   │   ├── profile/             # tabBar 页与 NavLink / useMatch 演示
│   │   ├── verify/              # 官方同名 hooks 集中验证页
│   │   └── v8-lab/              # react-router v8 运行时门槛实证页
│   ├── a/                       # 分包（由 virtual-routes 的 subPackages: ['a'] 声明）
│   │   └── detail/index.tsx
│   └── sub-packages-shop/       # 分包（src/sub-packages-* 自动识别）
│       └── detail/index.tsx
├── types/global.d.ts
└── dist/                        # 微信小程序构建产物
```
