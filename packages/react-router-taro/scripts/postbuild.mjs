/**
 * 构建后处理：
 *   1. 把 ambient 声明文件（src/virtual.d.ts）复制到 dist
 *   2. 在入口声明文件顶部补上三斜线引用
 *
 * 为什么需要第 2 步：tsc 不会把源码里的 `/// <reference path="./virtual.d.ts" />`
 * 保留到 declaration 输出里，而 ambient 模块声明必须被显式引用才会生效，
 * 否则使用方项目里 `import routes from 'virtual:react-router-taro/routes'` 会报找不到模块。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')

// 1. ambient 声明是全局脚本文件，tsc 不会复制，需要手动拷贝
fs.copyFileSync(path.join(root, 'src/virtual.d.ts'), path.join(dist, 'virtual.d.ts'))

// 2. 入口声明文件补引用
const entry = path.join(dist, 'index.d.ts')
const source = fs.readFileSync(entry, 'utf8')
const reference = '/// <reference path="./virtual.d.ts" />'
if (!source.includes(reference)) {
  fs.writeFileSync(entry, `${reference}\n${source}`)
}
