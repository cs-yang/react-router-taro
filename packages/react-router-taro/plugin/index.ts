/**
 * react-router-taro 的编译期插件（构建期使用，不进小程序产物）。
 *
 * 做两件事：
 *   1. 把「编译期生成」的模块以真实文件形式落到磁盘，让 webpack 能解析 `virtual:` 前缀的 import
 *   2. 扫描页面目录，把页面导出的 loader / action / middleware 提取成虚拟模块（route module），
 *      并汇总成路由表虚拟模块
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
import babelTraverse from '@babel/traverse'
import babelGenerator from '@babel/generator'
import presetTypeScript from '@babel/preset-typescript'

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
 * - 每次 beforeCompile 都会重写文件并 purge 输入文件系统缓存，保证 watch 模式下能拿到最新内容
 */
export class VirtualModulesPlugin {
  private readonly modules = new Map<string, string>()
  private readonly files = new Map<string, string>()
  private readonly cacheDir: string

  constructor(options: VirtualModulesPluginOptions = {}) {
    this.cacheDir = options.cacheDir ?? path.join(process.cwd(), 'node_modules/.cache/taro-virtual-modules')
  }

  /** 注册（或覆盖）一个虚拟模块，request 形如 'virtual:react-router-taro/routes' */
  setModule(request: string, content: string): void {
    this.modules.set(request, content)
  }

  /** request -> 磁盘绝对路径（按虚拟命名空间分目录） */
  private resolveFile(request: string): string {
    const clean = request.split('!')[0]
    const relative = clean.replace(/^virtual:/, '').replace(/[?#].*$/, '')
    const [namespace, ...rest] = relative.split('/')
    const name = rest.length ? rest.join('/') : 'index'
    return path.join(this.cacheDir, namespace, `${name}.js`)
  }

  apply(compiler: Compiler): void {
    // 从 compiler.webpack 取插件类：webpack 实例自带所有内置插件，
    // 这样本包就不必把 webpack 列为运行时依赖（只用它的类型）
    const { NormalModuleReplacementPlugin } = compiler.webpack
    new NormalModuleReplacementPlugin(/^virtual:/, resource => {
      const key = resource.request.split('!')[0]
      const file = this.files.get(key) ?? this.resolveFile(key)
      // resolver 以「发起方目录」为基准解析相对路径，这里按同样基准相对化
      const base = resource.context || compiler.context
      const relative = path.relative(base, file).split(path.sep).join('/')
      resource.request = relative.startsWith('.') ? relative : `./${relative}`
    }).apply(compiler)

    compiler.hooks.beforeCompile.tap('VirtualModulesPlugin', () => {
      // 虚拟文件全部由本次构建生成，先清空各自的命名空间目录，避免上一轮的残留文件
      const namespaces = new Set(
        [...this.modules.keys()].map(request => request.replace(/^virtual:/, '').split('/')[0]),
      )
      for (const namespace of namespaces) {
        fs.rmSync(path.join(this.cacheDir, namespace), { recursive: true, force: true })
        fs.rmSync(path.join(this.cacheDir, `${namespace}.js`), { force: true })
      }

      for (const [request, content] of this.modules) {
        const file = this.resolveFile(request)
        this.files.set(request, file)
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

export interface ExtractRouteModuleResult {
  /** 生成的模块代码（纯 JS，ESM） */
  code: string
  /** 页面是否导出了 loader / action / middleware */
  hasRouteModule: boolean
}

/**
 * 把页面 `index.tsx` 里 `export const loader / action / middleware` 的实现
 * 连同它依赖的本地声明、import 一起抽出来，生成一个纯 JS 的独立模块。
 *
 * 为什么不用 `require.context` + 运行时 require 页面模块：
 *   页面本身是独立的小程序页面 chunk，app chunk 再 require 一次会把页面代码重复打包。
 *   这里只搬运「数据模式」相关的代码，页面组件仍然只存在于页面 chunk。
 */
export function extractRouteModule(file: string, routePath: string): ExtractRouteModuleResult {
  const source = fs.readFileSync(file, 'utf-8')
  const ast = parse(source, {
    sourceType: 'module',
    sourceFilename: file,
    plugins: ['typescript', 'jsx', 'decorators-legacy', 'dynamicImport', 'topLevelAwait'],
  })

  let routeInits = new Map<string, any>()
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

      /* 2. 收集 export const loader / action / middleware */
      const routeRefs = new Set<string>()
      for (const stmt of p.get('body')) {
        if (!stmt.isExportNamedDeclaration()) continue
        const decl = stmt.get('declaration')
        if (!decl.isVariableDeclaration()) continue
        for (const d of decl.get('declarations')) {
          if (!d.get('id').isIdentifier()) continue
          const name = d.node.id.name
          if (!ROUTE_EXPORT_NAMES.includes(name)) continue
          const init = d.get('init')
          if (!init.node) continue
          routeInits.set(name, init.node)
          init.traverse({
            ReferencedIdentifier(ip) {
              routeRefs.add(ip.node.name)
            },
          })
        }
      }
      hasRouteModule = routeInits.size > 0

      /* 3. 递归收集路由导出依赖到的本地顶层声明 */
      const needed = new Set<string>()
      const deps = new Map<string, Set<string>>()
      const referenced = new Set<string>(routeRefs)

      const expand = (names: Iterable<string>) => {
        for (const name of names) {
          if (needed.has(name) || routeInits.has(name)) continue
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

      declCodes = ordered.map(name => generate(bindings[name].path.node, { comments: false }).code)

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
  for (const [name, init] of routeInits) {
    const code = generate(init, { comments: false }).code
    const isArray = init.type === 'ArrayExpression'
    routeCodes.push(name === 'middleware' ? `export const middleware = ${isArray ? code : `[${code}]`}` : `export const ${name} = ${code}`)
  }
  const defaultExport = ['path', ...routeInits.keys()].join(', ')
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
/* 3. 路由虚拟注册插件                                                          */
/* ========================================================================== */

const PAGE_ENTRY_RE = /^index\.(t|j)sx?$/

export interface VirtualRoutesPluginOptions {
  /** 页面目录（相对 compiler.context） */
  pagesDir?: string
  /** 虚拟模块名前缀 */
  virtualName?: string
}

interface RouteEntry {
  /** 虚拟模块 request */
  request: string
  /** 页面路由路径 */
  path: string
}

function scanPageEntries(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const files: string[] = []
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (PAGE_ENTRY_RE.test(entry.name)) files.push(full)
    }
  }
  walk(dir)
  return files.sort()
}

/**
 * 路由虚拟模块插件。
 *
 * 编译期扫描页面目录，把每个页面 `index.tsx` 导出的 loader / action / middleware
 * 提取成独立的虚拟模块（route module），并生成一个汇总它们路由表索引的虚拟模块：
 *
 *   virtual:react-router-taro/routes                       → 路由表（default export 为 RouteObject[]）
 *   virtual:react-router-taro/route-modules/detail/index    → 单个页面的路由模块
 *
 * 业务侧只需要 `import routes from 'virtual:react-router-taro/routes'`，
 * 页面只需要在 index.tsx 里 `export const loader = ...`，两边都不用手写路径。
 */
export class VirtualRoutesPlugin {
  private readonly pagesDir: string
  private readonly virtualName: string

  constructor(options: VirtualRoutesPluginOptions = {}) {
    this.pagesDir = options.pagesDir ?? 'src/pages'
    this.virtualName = options.virtualName ?? 'virtual:react-router-taro/routes'
  }

  apply(compiler: Compiler): void {
    const virtualModules = new VirtualModulesPlugin()

    // 注意：必须先注册本插件的 beforeCompile（生成虚拟模块内容），
    // 再注册 VirtualModulesPlugin 的 beforeCompile（把内容落盘）
    compiler.hooks.beforeCompile.tap('VirtualRoutesPlugin', () => {
      const pagesDir = path.resolve(compiler.context, this.pagesDir)
      const entries: RouteEntry[] = []

      for (const file of scanPageEntries(pagesDir)) {
        const relative = path.relative(pagesDir, file).split(path.sep).join('/')
        // 页面路由路径与小程序页面路径一致：src/pages/detail/index.tsx → /pages/detail/index
        const routePath = `/pages/${relative.replace(/\.(t|j)sx?$/, '')}`
        // 单页模块装的是 loader / action / middleware，对应 react-router 的 route module
        const request = `${this.virtualName}/route-modules/${relative.replace(/\.(t|j)sx?$/, '')}`
        const { code } = extractRouteModule(file, routePath)
        virtualModules.setModule(request, code)
        entries.push({ request, path: routePath })
      }

      // 索引模块：汇总所有页面的路由表
      const indexLines = ['/* 由 react-router-taro 插件自动生成，请勿手动修改 */']
      entries.forEach((entry, index) => {
        indexLines.push(`import page${index} from '${entry.request}'`)
      })
      indexLines.push(`export const routes = [${entries.map((_, index) => `page${index}`).join(', ')}]`)
      indexLines.push('export default routes')
      virtualModules.setModule(this.virtualName, indexLines.join('\n'))
    })

    virtualModules.apply(compiler)

    compiler.hooks.afterCompile.tap('VirtualRoutesPlugin', compilation => {
      // 页面目录加入监听依赖，新增页面时 watch 模式能重新生成路由表
      compilation.fileDependencies.add(path.resolve(compiler.context, this.pagesDir))
    })
  }
}
