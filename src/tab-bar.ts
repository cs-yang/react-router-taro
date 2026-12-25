/**
 * tabBar 页面清单：app.config.ts 与 app.tsx 共用同一份数据。
 * 新增 tabBar 页面只需改这里，app.config.ts 会自动生成 tabBar.list，
 * app.tsx 会把它传给 createRouter({ tabBarPages })，命中时自动 switchTab（小程序与 H5 一致）。
 */
export interface TabBarItem {
  pagePath: string
  text: string
}

export const TAB_BAR_LIST: TabBarItem[] = [
  { pagePath: 'pages/index/index', text: '首页' },
  { pagePath: 'pages/profile/index', text: '我的' },
]
