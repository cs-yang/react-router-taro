/**
 * react-router-taro 的编译期插件（构建期使用，不进小程序产物）。
 *
 * 做三件事：
 *   1. 把「编译期生成」的模块以真实文件形式落到磁盘，让 webpack 能解析 `react-router-taro/routes` 的 import
 *   2. 扫描页面目录，把 route module 导出的 loader / action / middleware 提取成虚拟模块，
 *      并汇总成路由表虚拟模块
 *   3. 按扫描结果自动同步 `app.config.ts` 的 pages 与 subPackages（主包固定 src/pages，
 *      分包来自 subPackages 配置声明与 src/sub-packages-* 目录）
 *
 * 为什么是单文件：
 *   Taro 的构建配置由 Node 原生 ESM 加载，插件内部的相对 import 必须带 .ts 扩展名；
 *   而 tsc 产出可发布的 JS 时又不允许 .ts 扩展名（allowImportingTsExtensions 与 emit 冲突）。
 *   合并成单文件后既没有内部相对 import，也不依赖任何 post-process。
 *
 * 依赖说明：
 *   webpack 只在类型层面使用（import type），运行时的 NormalModuleReplacementPlugin
 *   从 compiler.webpack 上取，因此本包不需要把 webpack 列为运行时依赖。
 */
import fs from 'fs'
import path from 'path'
import type { Compiler } from 'webpack'
import * as babelCore from '@babel/core'
import * as babelParser from '@babel/parser'
import babelPluginTransformReactJSX from '@babel/plugin-transform-react-jsx'
import babelTraverse from '@babel/traverse'
import babelGenerator from '@babel/generator'
import presetTypeScript from '@babel/preset-typescript'
import { init as initLexer, parse as parseModuleExports } from 'es-module-lexer'

// babel 子包都是 CJS，且各自的导出形态不同：
//   @babel/core、@babel/parser 只有具名导出（无 default）→ 必须用 namespace import 取具名导出
//   @babel/traverse、@babel/generator、@babel/preset-typescript 的 module.exports 本身是目标对象
//     → 用 default import，再按 .default ?? module 兜底
// 这样在「Node 原生 ESM 加载源码」与「tsc 编译成 CJS 后被 require」两种环境下都能取到。
const transformSync = (babelCore as any).transformSync
const { parse } = babelParser as any
const traverse: any = (babelTraverse as any).default ?? babelTraverse
const generate: any = (babelGenerator as any).default ?? babelGenerator
const presetTS: any = (presetTypeScript as any).default ?? presetTypeScript
const pluginTransformReactJSX: any = (babelPluginTransformReactJSX as any).default ?? babelPluginTransformReactJSX

/* ========================================================================== */
/* 1. virtual modules 支持                                                     */
/* ========================================================================== */

export interface VirtualModulesPluginOptions {
  /** 虚拟文件落盘目录 */
  cacheDir?: string
}

/**
 * 精简版 virtual modules 支持（对标 webpack-virtual-modules 的核心能力）。
 *
 * - 虚拟文件写在 node_modules/.cache 下，不污染源码目录，也不进入版本库
 * - 只在内容变化时写盘、只清理不再需要的残留文件，避免 watch 模式下自触发无限重编译
 */
export class VirtualModulesPlugin {
  private readonly modules = new Map<string, string>()
  private readonly files = new Map<string, string>()
  private readonly cacheDir: string

  constructor(options: VirtualModulesPluginOptions = {}) {
    this.cacheDir = options.cacheDir ?? path.join(process.cwd(), 'node_modules/.cache/taro-virtual-modules')
  }

  /** 注册（或覆盖）一个虚拟模块，request 形如 'react-router-taro/routes' */
  setModule(request: string, content: string): void {
    this.modules.set(request, content)
  }

  /** request -> 磁盘绝对路径（按虚拟命名空间分目录） */
  private resolveFile(request: string): string {
    const clean = request.split('!')[0]
    const relative = clean.replace(/[?#].*$/, '')
    const [namespace, ...rest] = relative.split('/')
    const name = rest.length ? rest.join('/') : 'index'
    return path.join(this.cacheDir, namespace, `${name}.js`)
  }

  apply(compiler: Compiler): void {
    // 从 compiler.webpack 取插件类：webpack 实例自带所有内置插件，
    // 这样本包就不必把 webpack 列为运行时依赖（只用它的类型）
    const { NormalModuleReplacementPlugin } = compiler.webpack
    new NormalModuleReplacementPlugin(/^react-router-taro\/routes(?:\/|$)/, resource => {
      const key = resource.request.split('!')[0]
      const file = this.files.get(key) ?? this.resolveFile(key)
      // resolver 以「发起方目录」为基准解析相对路径，这里按同样基准相对化
      const base = resource.context || compiler.context
      const relative = path.relative(base, file).split(path.sep).join('/')
      resource.request = relative.startsWith('.') ? relative : `./${relative}`
    }).apply(compiler)

    compiler.hooks.beforeCompile.tapPromise('VirtualModulesPlugin', async () => {
      const desired = new Map<string, string>()
      for (const [request, content] of this.modules) {
        const file = this.resolveFile(request)
        desired.set(file, content)
        this.files.set(request, file)
      }

      // 只删除不再需要的旧虚拟文件，避免每次编译整目录删除重写触发 watchpack
      const collectFiles = (dir: string): string[] => {
        if (!fs.existsSync(dir)) return []
        return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
          const full = path.join(dir, entry.name)
          return entry.isDirectory() ? collectFiles(full) : [full]
        })
      }
      for (const file of collectFiles(this.cacheDir)) {
        if (!desired.has(file)) fs.rmSync(file, { force: true })
      }

      for (const [file, content] of desired) {
        let unchanged = false
        try {
          unchanged = fs.readFileSync(file, 'utf-8') === content
        } catch {
          // 文件不存在，需要写入
        }
        if (unchanged) continue
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, content, 'utf-8')
        // 让 webpack 重新读取磁盘内容（watch 模式下必需）
        compiler.inputFileSystem?.purge?.(file)
      }
    })

    compiler.hooks.afterCompile.tap('VirtualModulesPlugin', compilation => {
      for (const file of this.files.values()) {
        compilation.fileDependencies.add(file)
      }
    })
  }
}

/* ========================================================================== */
/* 2. 页面路由模块（route module）的编译期提取                                  */
/* ========================================================================== */

/** 页面可导出的路由能力 */
const ROUTE_EXPORT_NAMES = ['loader', 'action', 'middleware']
const PAGE_FILE_RE = /\.(t|j)sx?$/
const CONFIG_FILE_RE = /\.config\.(t|j)sx?$/

/** 页面文件对应的可选独立 route module（同名 *.route.ts 或同目录 route.ts） */
export function findRouteSourceFile(pageFile: string): string {
  const ext = path.extname(pageFile)
  const base = pageFile.slice(0, -ext.length)
  const dir = path.dirname(pageFile)
  const siblings = fs.existsSync(dir) ? fs.readdirSync(dir) : []
  for (const name of ['ts', 'tsx', 'js', 'jsx']) {
    const companion = path.join(dir, `${path.basename(base)}.route.${name}`)
    if (siblings.includes(path.basename(companion))) return companion
  }
  if (path.basename(base) === 'index') {
    for (const name of ['ts', 'tsx', 'js', 'jsx']) {
      const companion = path.join(dir, `route.${name}`)
      if (siblings.includes(path.basename(companion))) return companion
    }
  }
  return pageFile
}

export interface ExtractRouteModuleResult {
  /** 生成的模块代码（纯 JS，ESM） */
  code: string
  /** 页面是否导出了 loader / action / middleware */
  hasRouteModule: boolean
}

interface RouteExport {
  kind: 'expression' | 'declaration' | 'alias'
  node?: any
  local?: string
  /** middleware 是否已是数组表达式，避免重复包一层 */
  isArray?: boolean
}

/** 收集 AST 节点里引用到的自由标识符 */
function collectRefs(node: any): Set<string> {
  const refs = new Set<string>()
  const wrapper = {
    type: 'File',
    program: { type: 'Program', body: [node], sourceType: 'module' },
  }
  traverse(wrapper as any, {
    ReferencedIdentifier(ip) {
      refs.add(ip.node.name)
    },
  })
  return refs
}

/**
 * 把 route module 里的 `loader / action / middleware` 实现连同它依赖的本地声明、
 * import 一起抽出来，生成一个纯 JS 的独立模块。
 *
 * 导出名用 es-module-lexer 识别（对齐 react-router 官方先用编译器转译、
 * 再扫描导出名的做法），因此 `export const loader = ...`、
 * `export async function loader() {}`、`export { loader }` /
 * `export { impl as loader }` 都能被提取。
 *
 * 为什么不用 `require.context` + 运行时 require 页面模块：
 *   页面本身是独立的小程序页面 chunk，app chunk 再 require 一次会把页面代码重复打包。
 *   这里只搬运「数据模式」相关的代码，页面组件仍然只存在于页面 chunk。
 */
export async function extractRouteModule(file: string, routePath: string): Promise<ExtractRouteModuleResult> {
  await initLexer
  const source = fs.readFileSync(file, 'utf-8')
  // es-module-lexer 只处理纯 JS：先像官方的 Vite child compiler 一样剥离 TS / 编译 JSX
  const compiled = transformSync(source, {
    filename: file,
    babelrc: false,
    configFile: false,
    sourceType: 'module',
    compact: false,
    presets: [[presetTS, { isTSX: true, allExtensions: true }]],
    plugins: [pluginTransformReactJSX],
  })?.code ?? source
  const [, exportSpecifiers] = parseModuleExports(compiled)
  const exportedNames = new Set(exportSpecifiers.map(spec => spec.n))
  const targets = ROUTE_EXPORT_NAMES.filter(name => exportedNames.has(name))

  const ast = parse(source, {
    sourceType: 'module',
    sourceFilename: file,
    plugins: ['typescript', 'jsx', 'decorators-legacy', 'dynamicImport', 'topLevelAwait'],
  })

  let routeExports = new Map<string, RouteExport>()
  let importCodes: string[] = []
  let declCodes: string[] = []
  let hasRouteModule = false

  traverse(ast, {
    Program(p) {
      const bindings = p.scope.bindings

      /* 1. 收集页面的 import 绑定（type-only 的忽略） */
      const importBindings = new Map<string, { decl: any; spec: any }>()
      for (const stmt of p.get('body')) {
        if (!stmt.isImportDeclaration()) continue
        if (stmt.node.importKind === 'type') continue
        for (const spec of stmt.get('specifiers')) {
          if (spec.node.importKind === 'type') continue
          importBindings.set(spec.node.local.name, { decl: stmt.node, spec: spec.node })
        }
      }

      /* 2. 收集 loader / action / middleware 的导出（声明式与 export { ... } 都支持） */
      const routeRefs = new Set<string>()
      const addExport = (name: string, entry: RouteExport) => {
        routeExports.set(name, entry)
        if (entry.kind === 'alias') {
          if (entry.local) routeRefs.add(entry.local)
        } else if (entry.node) {
          collectRefs(entry.node).forEach(ref => routeRefs.add(ref))
        }
      }

      for (const stmt of p.get('body')) {
        if (!stmt.isExportNamedDeclaration()) continue
        const decl = stmt.get('declaration')
        if (decl?.isVariableDeclaration()) {
          for (const d of decl.get('declarations')) {
            if (!d.get('id').isIdentifier()) continue
            const name = d.node.id.name
            if (!targets.includes(name)) continue
            const init = d.get('init')
            if (init.node) addExport(name, { kind: 'expression', node: init.node })
          }
        } else if (decl?.isFunctionDeclaration()) {
          const name = decl.node.id?.name
          if (name && targets.includes(name)) {
            addExport(name, { kind: 'declaration', node: decl.node })
          }
        }
        for (const spec of stmt.node.specifiers) {
          if (spec.type !== 'ExportSpecifier') continue
          const exported = spec.exported.type === 'Identifier' ? spec.exported.name : spec.exported.value
          if (!targets.includes(exported)) continue
          const local = spec.local.name
          const binding = bindings[local]
          // 同名导出直接搬运声明；别名导出保留对本地绑定的引用，避免重复生成实现
          if (binding?.path.isVariableDeclarator() && binding.path.node.init) {
            if (local === exported) {
              addExport(exported, { kind: 'expression', node: binding.path.node.init })
            } else {
              addExport(exported, {
                kind: 'alias',
                local,
                isArray: binding.path.node.init.type === 'ArrayExpression',
              })
            }
          } else if (binding?.path.isFunctionDeclaration()) {
            if (local === exported) {
              addExport(exported, { kind: 'declaration', node: binding.path.node })
            } else {
              addExport(exported, { kind: 'alias', local })
            }
          } else {
            addExport(exported, { kind: 'alias', local })
          }
        }
      }
      hasRouteModule = routeExports.size > 0

      /* 3. 递归收集路由导出依赖到的本地顶层声明 */
      const needed = new Set<string>()
      const deps = new Map<string, Set<string>>()
      const referenced = new Set<string>(routeRefs)

      const expand = (names: Iterable<string>) => {
        for (const name of names) {
          if (needed.has(name) || routeExports.has(name)) continue
          const binding = bindings[name]
          if (!binding) continue
          // import 的绑定单独处理（保留 import 语句），不搬声明。
          // 注意：`import type { X }` 的 binding.kind 是 'unknown' 而不是 'module'，
          // 所以还要按节点类型判断，否则类型名会被当成运行时代码搬进虚拟模块。
          if (binding.kind === 'module' || binding.path.isImportSpecifier()) continue
          needed.add(name)
          const refs = new Set<string>()
          binding.path.traverse({
            ReferencedIdentifier(ip) {
              refs.add(ip.node.name)
            },
          })
          refs.forEach(ref => referenced.add(ref))
          deps.set(name, refs)
          expand(refs)
        }
      }
      expand(routeRefs)

      /* 4. 依赖在前的拓扑顺序，避免 const 的 TDZ 问题 */
      const ordered: string[] = []
      const visited = new Set<string>()
      const visit = (name: string) => {
        if (visited.has(name)) return
        visited.add(name)
        for (const dep of deps.get(name) ?? []) {
          if (needed.has(dep)) visit(dep)
        }
        ordered.push(name)
      }
      needed.forEach(visit)

      declCodes = ordered.map(name => {
        const binding = bindings[name]
        // VariableDeclarator 只含 `id = init`，需要补回 const / let / var
        if (binding.path.isVariableDeclarator()) {
          const kind = binding.path.parentPath?.node?.kind ?? 'const'
          return `${kind} ${generate(binding.path.node, { comments: false }).code}`
        }
        return generate(binding.path.node, { comments: false }).code
      })

      /* 5. 只保留被真正引用到的 import，并把相对路径改成绝对路径 */
      const usedSpecifiers = new Map<string, { decl: any; specs: any[] }>()
      for (const [localName, info] of importBindings) {
        if (!referenced.has(localName)) continue
        const entry = usedSpecifiers.get(info.decl.source.value) ?? { decl: info.decl, specs: [] }
        entry.specs.push(info.spec)
        usedSpecifiers.set(info.decl.source.value, entry)
      }

      importCodes = []
      for (const { decl, specs } of usedSpecifiers.values()) {
        const defaultSpec = specs.find((s: any) => s.type === 'ImportDefaultSpecifier')
        const namespaceSpec = specs.find((s: any) => s.type === 'ImportNamespaceSpecifier')
        const namedSpecs = specs.filter((s: any) => s.type === 'ImportSpecifier')
        let importSource: string = decl.source.value
        // 虚拟模块不在源码目录里，相对路径必须绝对化，否则解析不到
        if (importSource.startsWith('.')) importSource = path.resolve(path.dirname(file), importSource)
        const parts: string[] = []
        if (defaultSpec) parts.push(defaultSpec.local.name)
        if (namespaceSpec) parts.push(`* as ${namespaceSpec.local.name}`)
        if (namedSpecs.length) parts.push(`{ ${namedSpecs.map((s: any) => s.local.name).join(', ')} }`)
        importCodes.push(`import ${parts.join(', ')} from '${importSource}'`)
      }
    },
  })

  /* 6. 组装模块：import + 本地声明 + 路由导出 */
  const routeCodes: string[] = [`export const path = ${JSON.stringify(routePath)}`]
  for (const [name, entry] of routeExports) {
    const wrapMiddleware = name === 'middleware' && !entry.isArray
    if (entry.kind === 'alias') {
      routeCodes.push(`export const ${name} = ${wrapMiddleware ? `[${entry.local}]` : entry.local}`)
      continue
    }
    const code = generate(entry.node, { comments: false }).code
    if (entry.kind === 'declaration') {
      routeCodes.push(`export ${code}`)
    } else if (name === 'middleware') {
      routeCodes.push(`export const middleware = ${entry.node.type === 'ArrayExpression' ? code : `[${code}]`}`)
    } else {
      routeCodes.push(`export const ${name} = ${code}`)
    }
  }
  const defaultExport = ['path', ...routeExports.keys()].join(', ')
  routeCodes.push(`export default { ${defaultExport} }`)

  const raw = [
    '/* 由 react-router-taro 插件自动生成，请勿手动修改 */',
    ...importCodes,
    ...declCodes,
    ...routeCodes,
  ].join('\n')

  // 剥离 TS 类型标注，产出纯 JS（虚拟模块走不到 babel-loader 的 TS 处理）
  const output = transformSync(raw, {
    filename: file,
    babelrc: false,
    configFile: false,
    sourceType: 'module',
    compact: false,
    presets: [[presetTS, { isTSX: true, allExtensions: true }]],
  })

  return { code: output?.code ?? raw, hasRouteModule }
}

/* ========================================================================== */
/* 3. 文件路由 + 分包：扫描页面 + 同步 app.config.ts + 虚拟注册                  */
/* ========================================================================== */

export interface VirtualRoutesPluginOptions {
  /** 项目根目录，默认 process.cwd() */
  context?: string
  /** 分包包名列表，包名对应 src 下的目录名（如 ['a'] → src/a/**）；src/sub-packages-* 会自动识别 */
  subPackages?: string[]
  /** 生成的路由模块包名前缀，默认 react-router-taro/routes */
  virtualName?: string
  /** app.config.ts 路径（相对 compiler.context），传 false 关闭自动同步 */
  appConfig?: string | false
  /** 生产构建完成后在控制台输出主包与各分包大小，默认 true */
  reportSize?: boolean
  /** 目标平台，默认取 process.env.TARO_ENV（h5 / weapp） */
  platform?: 'weapp' | 'h5'
}

export interface SubPackageConfig {
  root: string
  pages: string[]
}

interface RouteEntry {
  /** 虚拟模块 request */
  request: string
  /** 页面路由路径 */
  path: string
  /** 提供 loader / action / middleware 的源文件 */
  sourceFile: string
  /** 所属分包 root（如 sub-packages-shop），主包为 undefined */
  packageRoot?: string
}

function isIgnoredName(name: string): boolean {
  return name.startsWith('_') || name.startsWith('.') || /\.route\.(t|j)sx?$/.test(name) || /^route\.(t|j)sx?$/.test(name)
}

function isPageFileName(name: string): boolean {
  return PAGE_FILE_RE.test(name) && !CONFIG_FILE_RE.test(name) && !name.endsWith('.d.ts')
}

function sortPagePaths(paths: string[]): string[] {
  return [...paths].sort((a, b) => {
    if (a === 'pages/index/index') return -1
    if (b === 'pages/index/index') return 1
    return a.localeCompare(b)
  })
}

function normalizePagePath(pagePath: string): string {
  return pagePath.replace(/^\//, '').replace(/\\/g, '/')
}

/** 扫描页面目录下的任意页面文件，pagePath 形如 pages/detail/index */
function scanPageFiles(pagesDir: string): Array<{ pagePath: string; file: string }> {
  if (!fs.existsSync(pagesDir)) return []
  const srcDir = path.dirname(pagesDir)
  const pages: Array<{ pagePath: string; file: string }> = []

  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (isIgnoredName(entry.name)) continue
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (isPageFileName(entry.name)) {
        const pagePath = path.relative(srcDir, full).replace(/\.(t|j)sx?$/, '').split(path.sep).join('/')
        pages.push({ pagePath, file: full })
      }
    }
  }
  walk(pagesDir)

  const ordered = sortPagePaths(pages.map(item => item.pagePath))
  return ordered.map(pagePath => pages.find(item => item.pagePath === pagePath)!)
}

const SUB_PACKAGE_DIR_PREFIX = 'sub-packages-'

/** 分包包名 → 分包目录名：'shop' 与 'sub-packages-shop' 都归一为 'sub-packages-shop' */
/**
 * 分包根目录集合 = 配置里显式声明的 subPackages 包名 ∪ src 下自动识别的 sub-packages-* 目录。
 * 包名直接对应 src 下的目录名（如 'a' → src/a/**，'sub-packages-shop' → src/sub-packages-shop/**）。
 */
export function resolveSubPackageRoots(options: VirtualRoutesPluginOptions = {}): string[] {
  const srcDir = path.resolve(options.context ?? process.cwd(), 'src')
  const roots = new Set<string>()
  for (const raw of options.subPackages ?? []) {
    const name = normalizePagePath(raw).replace(/\/+$/, '')
    if (!name || name.includes('/') || name.includes('..')) continue
    roots.add(name)
  }
  if (fs.existsSync(srcDir)) {
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith(SUB_PACKAGE_DIR_PREFIX)) roots.add(entry.name)
    }
  }
  return [...roots].sort((a, b) => a.localeCompare(b))
}

/** 扫描主包 src/pages 与所有分包目录，pagePath 相对 src/ */
export function scanPageFilesWithSubPackages(
  options: VirtualRoutesPluginOptions = {},
): Array<{ pagePath: string; file: string; packageRoot?: string }> {
  const context = options.context ?? process.cwd()
  const srcDir = path.resolve(context, 'src')
  const pagesDir = path.join(srcDir, 'pages')
  const roots = resolveSubPackageRoots(options)
  const pages: Array<{ pagePath: string; file: string; packageRoot?: string }> =
    scanPageFiles(pagesDir).map(item => ({ ...item, packageRoot: undefined }))
  for (const root of roots) {
    for (const item of scanPageFiles(path.join(srcDir, root))) {
      pages.push({ ...item, packageRoot: root })
    }
  }
  const ordered = sortPagePaths(pages.map(item => item.pagePath))
  return ordered.map(pagePath => pages.find(item => item.pagePath === pagePath)!)
}

/** 替换配置里带嵌套的 `key: [...]` 块（按括号深度定位，不会在内层 `]` 提前截断） */
function replaceArrayBlock(source: string, key: string, body: string): string {
  const match = new RegExp(`(^|[\\s,{])${key}\\s*:\\s*\\[`, 'm').exec(source)
  if (!match) return source
  const start = match.index + match[0].length - 1
  let depth = 0
  let quote = ''
  let end = -1
  for (let i = start; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      continue
    }
    if (ch === '[') depth++
    else if (ch === ']') {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  if (end < 0) return source
  return source.slice(0, start) + `[${body}]` + source.slice(end + 1)
}

/** 按页面扫描结果同步 app.config.ts 的 pages 与 subPackages（仅在内容变化时写盘） */
export function syncAppConfigPages(
  appConfigFile: string,
  pages: string[],
  subPackages: SubPackageConfig[] = [],
): boolean {
  if (!fs.existsSync(appConfigFile)) return false
  const source = fs.readFileSync(appConfigFile, 'utf8')
  const sorted = sortPagePaths(pages)
  const pagesBody = `\n${sorted.map(page => `    '${page}'`).join(',\n')}\n  `
  let replaced = replaceArrayBlock(source, 'pages', pagesBody)

  const subBody = `\n${subPackages
    .map(
      pkg =>
        `    {\n      root: '${pkg.root}',\n      pages: [\n${pkg.pages.map(page => `        '${page}'`).join(',\n')}\n      ]\n    }`,
    )
    .join(',\n')}\n  `
  if (new RegExp(`(^|[\\s,{])subPackages\\s*:\\s*\\[`, 'm').test(replaced)) {
    replaced = replaceArrayBlock(replaced, 'subPackages', subBody)
  } else if (subPackages.length > 0) {
    replaced = replaced.replace(/pages:\s*\[[\s\S]*?\]/, match => `${match},\n  subPackages: [${subBody}]`)
  }

  if (replaced === source) return false
  fs.writeFileSync(appConfigFile, replaced, 'utf8')
  return true
}

/**
 * 按扫描结果同步 app.config.ts：插件是 pages 与 subPackages 的唯一来源，
 * 没有分包时会清空旧的 subPackages，避免手写残留与虚拟路由表不一致。
 */
export function syncAppConfigFromPages(
  context: string,
  options: VirtualRoutesPluginOptions = {},
): boolean {
  const appConfig = options.appConfig === undefined ? 'src/app.config.ts' : options.appConfig
  if (!appConfig) return false
  const files = scanPageFilesWithSubPackages({ ...options, context })
  const groups = new Map<string, string[]>()
  const mainPages: string[] = []
  for (const item of files) {
    if (item.packageRoot) {
      const list = groups.get(item.packageRoot) ?? []
      list.push(item.pagePath.replace(new RegExp(`^/?${item.packageRoot}/`), ''))
      groups.set(item.packageRoot, list)
    } else {
      mainPages.push(item.pagePath)
    }
  }
  const subPackages: SubPackageConfig[] = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([root, pages]) => ({ root, pages }))
  return syncAppConfigPages(path.resolve(context, appConfig), mainPages, subPackages)
}

/** 生成汇总某个包内路由模块的虚拟索引 */
function buildRoutesIndex(entries: RouteEntry[]): string {
  const lines = ['/* 由 react-router-taro 插件自动生成，请勿手动修改 */']
  entries.forEach((entry, index) => lines.push(`import page${index} from '${entry.request}'`))
  lines.push(`export const routes = [${entries.map((_, index) => `page${index}`).join(', ')}]`)
  lines.push('export default routes')
  return lines.join('\n')
}

/**
 * Babel 插件：给分包页面自动注入 `import 'react-router-taro/routes/<root>/register'`。
 * 这样分包自己的 loader / action / middleware 只从分包页面 chunk 可达，
 * 不会随主包 `react-router-taro/routes` 一起打进 app chunk。
 *
 * 由 VirtualRoutesPlugin 自动追加到 babel-loader，使用方无需手动配置。
 */
export function createSubpackageRegisterBabelPlugin(
  options: VirtualRoutesPluginOptions = {},
): any {
  const srcDir = path.resolve(options.context ?? process.cwd(), 'src')
  const roots = resolveSubPackageRoots(options)
  const virtualName = options.virtualName ?? 'react-router-taro/routes'
  return ({ types: t }: any) => ({
    visitor: {
      Program(programPath: any, state: any) {
        const filename = state.filename
        if (!filename) return
        const abs = path.resolve(filename)
        const basename = path.basename(abs)
        if (!isPageFileName(basename) || isIgnoredName(basename)) return
        const pagePath = path.relative(srcDir, abs).replace(/\.(t|j)sx?$/, '').split(path.sep).join('/')
        const root = roots.find(item => pagePath.startsWith(`${item}/`))
        if (!root) return
        programPath.unshiftContainer(
          'body',
          t.importDeclaration([], t.stringLiteral(`${virtualName}/${root}/register`)),
        )
      },
    },
  })
}

/** 递归给 webpack 规则里的 babel-loader 追加插件（兼容 use 为字符串或对象、oneOf / rules 嵌套） */
function tapBabelLoaderRules(rules: any[], babelPlugin: any): void {
  for (const rule of rules) {
    if (!rule) continue
    const uses = Array.isArray(rule.use) ? rule.use : rule.use ? [rule.use] : []
    for (const entry of uses) {
      if (typeof entry === 'string' && entry.includes('babel-loader')) continue
      if (entry && typeof entry.loader === 'string' && entry.loader.includes('babel-loader')) {
        entry.options = {
          ...(entry.options ?? {}),
          plugins: [...(entry.options?.plugins ?? []), babelPlugin],
        }
      }
    }
    if (rule.loader && typeof rule.loader === 'string' && rule.loader.includes('babel-loader')) {
      rule.options = {
        ...(rule.options ?? {}),
        plugins: [...(rule.options?.plugins ?? []), babelPlugin],
      }
    }
    if (Array.isArray(rule.oneOf)) tapBabelLoaderRules(rule.oneOf, babelPlugin)
    if (Array.isArray(rule.rules)) tapBabelLoaderRules(rule.rules, babelPlugin)
  }
}

/** 生产构建完成后按 app.json 统计主包与各分包大小并输出到控制台 */
function reportSubpackageSizes(compiler: Compiler): void {
  const outputPath = compiler.options.output?.path
  if (!outputPath || !fs.existsSync(outputPath)) return
  const appConfigPath = path.join(outputPath, 'app.json')
  if (!fs.existsSync(appConfigPath)) return
  let appConfig: { subPackages?: SubPackageConfig[] }
  try {
    appConfig = JSON.parse(fs.readFileSync(appConfigPath, 'utf-8'))
  } catch {
    return
  }
  const subPackages = appConfig.subPackages ?? []
  const roots = subPackages.map(pkg => pkg.root.replace(/^\/+|\/+$/g, '')).filter(Boolean)

  const sizes = new Map<string, { bytes: number; files: number }>()
  const bucket = (name: string) => {
    if (!sizes.has(name)) sizes.set(name, { bytes: 0, files: 0 })
    return sizes.get(name)!
  }
  bucket('主包')
  for (const root of roots) bucket(root)

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!entry.isFile()) continue
      const rel = path.relative(outputPath, full).split(path.sep).join('/')
      if (rel === 'project.config.json' || rel === 'project.private.config.json' || rel.endsWith('.map')) continue
      const root = roots.find(item => rel.startsWith(`${item}/`))
      const stat = bucket(root ?? '主包')
      stat.bytes += fs.statSync(full).size
      stat.files++
    }
  }
  walk(outputPath)

  const format = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MB` : `${(bytes / 1024).toFixed(2)} KB`
  const lines = ['', '[react-router-taro] 生产构建分包大小：']
  for (const [name, { bytes, files }] of sizes) {
    const warn = bytes > 2 * 1024 * 1024 ? '  (超过微信 2 MB 单包限制)' : ''
    lines.push(`  ${name.padEnd(24)} ${format(bytes).padStart(10)}  (${files} 个文件)${warn}`)
  }
  console.log(lines.join('\n'))
}

/**
 * 文件路由 + 分包插件（使用方只需在 mini.webpackChain / h5.webpackChain 注册这一个插件）。
 *
 * 编译期扫描 `src/pages/**`（主包）与分包目录（subPackages 声明的 `src/<name>/**` 及自动识别的 `src/sub-packages-*`）：
 *   react-router-taro/routes                     → 小程序主包路由表；H5 端为全量路由表
 *   react-router-taro/routes/<root>              → 分包路由表（仅分包页面引用，H5 不生成）
 *   react-router-taro/routes/<root>/register     → 分包页面加载时注册自身路由（H5 不生成）
 *   react-router-taro/routes/route-modules/**    → 单页路由模块
 * 同时把 pages 与 subPackages 同步到 app.config.ts。
 *
 * H5 没有物理分包下载边界，所有页面由 Taro H5 按 app.config.ts 注册为单页路由，
 * 因此 H5 端不需要分包 register 注入与分包大小统计，主路由表直接汇总全部页面。
 */
export class VirtualRoutesPlugin {
  private readonly options: VirtualRoutesPluginOptions
  private readonly virtualName: string
  private readonly appConfig: string | false
  private readonly isH5: boolean
  private sourceFiles: string[] = []

  constructor(options: VirtualRoutesPluginOptions = {}) {
    this.options = options
    this.virtualName = options.virtualName ?? 'react-router-taro/routes'
    this.appConfig = options.appConfig === undefined ? 'src/app.config.ts' : options.appConfig
    this.isH5 = options.platform === 'h5' || (options.platform === undefined && process.env.TARO_ENV === 'h5')
  }

  apply(compiler: Compiler): void {
    const virtualModules = new VirtualModulesPlugin()

    // Taro 的 MiniPlugin 在 compiler.hooks.run / watchRun 才读取 app.config.ts，
    // 而 apply 早于这两个 hook，所以这里同步配置即可被 Taro 读到，无需用户手写配置期同步。
    if (this.appConfig) {
      syncAppConfigFromPages(compiler.context, { ...this.options, appConfig: this.appConfig })
    }

    // 小程序端给已有 babel-loader 注入分包 register 插件；H5 无物理分包，无需注入
    if (!this.isH5) {
      tapBabelLoaderRules(
        (compiler.options.module as any)?.rules ?? [],
        createSubpackageRegisterBabelPlugin({ ...this.options, context: compiler.context }),
      )
    }

    // 注意：必须先注册本插件的 beforeCompile（生成虚拟模块内容），
    // 再注册 VirtualModulesPlugin 的 beforeCompile（把内容落盘）。
    // 两者都用 tapPromise，保证 AsyncSeriesHook 按注册顺序依次执行。
    compiler.hooks.beforeCompile.tapPromise('VirtualRoutesPlugin', async () => {
      const entries: RouteEntry[] = []
      this.sourceFiles = []

      for (const { pagePath, file, packageRoot } of scanPageFilesWithSubPackages({
        ...this.options,
        context: compiler.context,
      })) {
        const sourceFile = findRouteSourceFile(file)
        // 页面路由路径与小程序页面路径一致：文件名/文件夹名即路由，无需固定 index.tsx
        const routePath = `/${pagePath}`
        // 单页模块装的是 loader / action / middleware，对应 react-router 的 route module
        const request = `${this.virtualName}/route-modules/${pagePath}`
        const { code } = await extractRouteModule(sourceFile, routePath)
        virtualModules.setModule(request, code)
        entries.push({ request, path: routePath, sourceFile, packageRoot })
        this.sourceFiles.push(sourceFile)
      }

      // 主索引：小程序只汇总主包页面，H5 汇总全部页面（含分包目录下的页面）
      virtualModules.setModule(
        this.virtualName,
        buildRoutesIndex(this.isH5 ? entries : entries.filter(entry => !entry.packageRoot)),
      )

      const groups = new Map<string, RouteEntry[]>()
      for (const entry of entries) {
        if (!entry.packageRoot) continue
        const group = groups.get(entry.packageRoot) ?? []
        group.push(entry)
        groups.set(entry.packageRoot, group)
      }

      // 小程序端：每个分包独立索引 + 注册模块（由分包页面里的 babel 注入 import 触发）
      if (!this.isH5) {
        for (const [root, group] of groups) {
          const routesRequest = `${this.virtualName}/${root}`
          virtualModules.setModule(routesRequest, buildRoutesIndex(group))
          virtualModules.setModule(
            `${routesRequest}/register`,
            [
              '/* 由 react-router-taro 插件自动生成，请勿手动修改 */',
              `import { registerSubpackageRoutes } from 'react-router-taro/internal'`,
              `import routes from '${routesRequest}'`,
              `registerSubpackageRoutes('${root}', routes)`,
            ].join('\n'),
          )
        }
      }

      // 文件路由：同步 app.config.ts 的 pages 与 subPackages
      if (this.appConfig) {
        const subPackages: SubPackageConfig[] = [...groups.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([root, group]) => ({
            root,
            pages: group.map(entry => entry.path.replace(new RegExp(`^/?${root}/`), '')),
          }))
        syncAppConfigPages(
          path.resolve(compiler.context, this.appConfig),
          entries.filter(entry => !entry.packageRoot).map(entry => entry.path.replace(/^\//, '')),
          subPackages,
        )
      }
    })

    virtualModules.apply(compiler)

    if (!this.isH5 && this.options.reportSize !== false) {
      compiler.hooks.done.tap('VirtualRoutesPlugin', () => {
        if (compiler.options.mode === 'production') reportSubpackageSizes(compiler)
      })
    }

    compiler.hooks.afterCompile.tap('VirtualRoutesPlugin', compilation => {
      // 页面目录、分包目录与源文件都加入监听依赖，新增页面或修改 loader 时 watch 模式能重新生成
      const srcDir = path.resolve(compiler.context, 'src')
      compilation.fileDependencies.add(path.join(srcDir, 'pages'))
      for (const root of resolveSubPackageRoots({ ...this.options, context: compiler.context })) {
        compilation.fileDependencies.add(path.join(srcDir, root))
      }
      for (const file of this.sourceFiles) compilation.fileDependencies.add(file)
    })
  }
}
