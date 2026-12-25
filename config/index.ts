import { defineConfig, type UserConfigExport } from '@tarojs/cli'
import TsconfigPathsPlugin from 'tsconfig-paths-webpack-plugin'
import {
  VirtualRoutesPlugin,
  createSubpackageRegisterBabelPlugin,
  syncAppConfigFromPages,
} from 'react-router-taro/plugin'
import devConfig from './dev'
import prodConfig from './prod'

// 分包包名：对应 src/sub-packages-<name>/**，由 virtual-routes 自动生成 app.config.ts 配置
const subPackages = ['shop']

// 分包页面自动注入 register import，让分包 loader 只进分包 chunk
const subpackageBabelPlugin = createSubpackageRegisterBabelPlugin({
  subPackages,
  virtualName: 'virtual:react-router-taro/routes',
})

/** 递归给所有 babel-loader 追加插件（Taro 用绝对路径作为 use key，且可能藏在 oneOf / rules 里） */
function tapBabelLoaders(container: any): void {
  for (const rule of container.values()) {
    for (const [key, use] of Object.entries(rule.uses?.entries() ?? {})) {
      const loader = String((use as any).get('loader') ?? '')
      if (loader.includes('babel-loader')) {
        rule.use(key).tap((options: any) => ({
          ...options,
          plugins: [...(options.plugins ?? []), subpackageBabelPlugin],
        }))
      }
    }
    if (rule.oneOfs) tapBabelLoaders(rule.oneOfs)
    if (rule.rules) tapBabelLoaders(rule.rules)
  }
}

// Taro 在 webpack 编译前读取 app.config.ts：先同步 pages / subPackages，分包配置才能进 dist/app.json
syncAppConfigFromPages(process.cwd(), { pagesDir: 'src/pages', subPackages })

// https://taro-docs.jd.com/docs/next/config#defineconfig-辅助函数
export default defineConfig<'webpack5'>(async (merge) => {
  const baseConfig: UserConfigExport<'webpack5'> = {
    projectName: 'react-router-taro',
    date: '2026-12-24',
    designWidth: 750,
    deviceRatio: {
      640: 2.34 / 2,
      750: 1,
      375: 2,
      828: 1.81 / 2
    },
    sourceRoot: 'src',
    outputRoot: 'dist',
    plugins: [
      "@tarojs/plugin-generator"
    ],
    defineConstants: {
    },
    copy: {
      patterns: [
      ],
      options: {
      }
    },
    framework: 'react',
    compiler: 'webpack5',
    cache: {
      enable: false // Webpack 持久化缓存配置，建议开启。默认配置请参考：https://docs.taro.zone/docs/config-detail#cache
    },
    mini: {
      postcss: {
        pxtransform: {
          enable: true,
          config: {

          }
        },
        cssModules: {
          enable: false, // 默认为 false，如需使用 css modules 功能，则设为 true
          config: {
            namingPattern: 'module', // 转换模式，取值为 global/module
            generateScopedName: '[name]__[local]___[hash:base64:5]'
          }
        }
      },
      webpackChain(chain) {
        chain.resolve.plugin('tsconfig-paths').use(TsconfigPathsPlugin)
        tapBabelLoaders(chain.module.rules)
        // 文件路由 + 分包：subPackages 声明分包包名，自动生成 app.config.ts 与虚拟路由
        chain.plugin('virtual-routes').use(VirtualRoutesPlugin, [
          {
            pagesDir: 'src/pages',
            subPackages,
            virtualName: 'virtual:react-router-taro/routes',
            appConfig: 'src/app.config.ts',
          },
        ])
      }
    },
  }


  if (process.env.NODE_ENV === 'development') {
    // 本地开发构建配置（不混淆压缩）
    return merge({}, baseConfig, devConfig)
  }
  // 生产构建配置（默认开启压缩混淆等）
  return merge({}, baseConfig, prodConfig)
})
