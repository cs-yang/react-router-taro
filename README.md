# react-router-taro

基于 **Taro CLI 4.3.3** 标准模板（React 18 + Webpack 5 + TypeScript）的微信小程序 / H5 示例项目，演示 `react-router-taro` 适配层：业务代码用 react-router v8 官方同名 API（`useNavigate` / `useLocation` / `useSearchParams` / `useLoaderData` / `useSubmit` / `Link` / `NavLink` 等）操作 Taro 页面栈，并补齐小程序侧的 **clientLoader / clientAction / middleware**。

适配层本身是独立 npm 包 [`packages/react-router-taro`](./packages/react-router-taro/README.md)，不含业务代码；本仓库同时是它的开发示例与发布源。

## 技术栈

| 项 | 版本 |
|---|---|
| Taro CLI / 运行时 | 4.3.3（官方 `taro init` 默认模板） |
| React | 18 |
| 构建 | Webpack 5 |
| 语言 | TypeScript 5.4 |
| 目标平台 | 微信小程序（`weapp`）与 H5（`h5`） |

## 快速开始

```bash
pnpm install
pnpm dev:weapp     # 小程序开发模式（watch）
pnpm build:weapp   # 小程序生产构建，产物在 dist/
pnpm dev:h5        # H5 开发模式（watch）
pnpm build:h5      # H5 生产构建，产物在 dist/
```

- `build:weapp` / `dev:weapp` / `build:h5` / `dev:h5` / `typecheck` 都会先自动构建 `packages/react-router-taro`，无需手动执行包构建脚本。
- 构建前会执行 `pnpm clean` 清理 `dist/`（本机 Taro CLI 4.3.3 在 `dist/` 已存在时再次构建会挂起，不要绕过清理直接调用 `taro build`）。
- 微信开发者工具导入 `dist/` 目录即可预览（`project.config.json` 使用 `touristappid` 测试号）。
- 类型检查：`./node_modules/.bin/tsc --noEmit`。
- 生产构建完成后，控制台会输出主包与各分包大小（可在插件选项中传 `reportSize: false` 关闭）。

## Demo 导览

| 路径 | 演示内容 |
|---|---|
| `src/pages/index/` | 首页：`Link` / `useNavigate` / `useLocation` / 全局与页面级 middleware 拦截 |
| `src/pages/detail/` | `useSearchParams` / `loader` / `action` / `useSubmit` / `useFetcher` / `redirect` |
| `src/pages/profile/` | tabBar 页与 `NavLink` / `useMatch` |
| `src/pages/verify/` | 官方同名 hooks 集中验证页（loader error / revalidate / fetcher / navigation 等） |
| `src/pages/v8-lab/` | react-router v8 运行时门槛实证页 |
| `src/a/detail/` | 分包（由 `config/index.ts` 的 `subPackages: ['a']` 声明），loader 只随分包下载 |
| `src/sub-packages-shop/detail/` | 分包（`src/sub-packages-*` 自动识别），loader 只随分包下载 |

## 使用适配层

只注册一个编译期插件 `VirtualRoutesPlugin`（`config/index.ts` 的 `mini.webpackChain` 与 `h5.webpackChain` 共用），它会自动生成 `react-router-taro/routes` 虚拟路由表并同步 `src/app.config.ts` 的 `pages` / `subPackages`：

- 页面路径即文件路径：`src/pages/**` 任意文件名/文件夹名自动成为主包页面；`src/sub-packages-*` 自动成为分包；插件选项 `subPackages: ['a']` 对应 `src/a/**`。
- 页面文件直接 `export const loader` / `action` / `middleware`，无需登记路径。
- `src/app.tsx` 里 `createMemoryRouter()` 创建实例，用 `<RouterProvider>` 下发；`useLaunch` 把 `tab-bar.ts` 写入 `globalData.tabBarList`（两端统一通过 `Taro.getApp()` 读取）。
- 不要安装或引入官方 `react-router`，两套 history 会冲突；tabBar 页不支持 query 传参。

完整安装、API 表与边界说明见 [包 README](./packages/react-router-taro/README.md)。

## 文档导航

| 文档 | 读者 | 内容 |
|---|---|---|
| [README.md](./README.md) | 人 | 本仓库快速开始、Demo 导览 |
| [packages/react-router-taro/README.md](./packages/react-router-taro/README.md) | 使用包的人 | 安装、三步接入、API 表、已知边界（随 npm 包发布） |
| [AGENTS.md](./AGENTS.md) | AI coding agent | 调用硬规则、最小正确用法、常见错误（随 npm 包发布） |
| [docs/architecture.md](./docs/architecture.md) | 维护者 | 为什么是适配层、虚拟模块、Babel AST 提取、分包 loader 隔离、H5 兼容与依赖说明 |

## License

[MIT](./LICENSE) © react-router-taro contributors
