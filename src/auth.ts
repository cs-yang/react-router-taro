/**
 * 登录态与鉴权中间件（业务侧）。
 *
 * 为什么单独成文件：多个受保护页面要复用同一个鉴权中间件，
 * 定义一次、各页面 `export const middleware = [requireAuth]` 挂到自己身上即可。
 *
 * 对应 react-router v8 的做法：授权中间件挂在受保护的路由上，
 * 而不是全局中间件里按路径前缀硬编码判断（v8 文档明确劝阻后者）。
 */
import Taro from '@tarojs/taro'
import type { MiddlewareFunction } from 'react-router-taro'

/** 模拟登录态（真实项目里换成自己的鉴权状态） */
export const auth = {
  logged: false,
}

/**
 * 页面级鉴权中间件：只保护挂载它的那个页面。
 *
 * - 返回 false → 阻止导航（页面不会打开）
 * - next()     → 放行
 *
 * 放行时把登录态写进 `state`：state 就是 v8 里的 `context`，
 * loader / action 收到的 `context` 指向同一个对象，所以这里写入的
 * `context.logged` 能被本页面 loader 直接读到。
 */
export const requireAuth: MiddlewareFunction = ({ next, state }) => {
  if (!auth.logged) {
    void Taro.showToast({ title: '请先登录后再访问', icon: 'none' })
    return false
  }
  state.logged = true
  next()
}
