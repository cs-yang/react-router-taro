/**
 * tabBar 页面清单：app.config.ts 与 app.ts 共用同一份数据。
 * 新增 tabBar 页面只需改这里，app.config.ts 会自动生成 tabBar.list，
 * app.ts 会把它写进 globalData，路由层通过 getApp() 读取后自动 switchTab（小程序与 H5 一致）。
 */
export interface TabBarItem {
  pagePath: string
  text: string
}

export const TAB_BAR_LIST: TabBarItem[] = [
  { pagePath: 'pages/index/index', text: '首页' },
  { pagePath: 'pages/profile/index', text: '我的' },
]
