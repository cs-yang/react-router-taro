import Taro from '@tarojs/taro'
import { useEffect, useState } from 'react'
import { View } from '@tarojs/components'
import { DemoCard } from '@/components/demo-card'
import { Link, useLocation, useNavigate } from 'react-router-taro'
import { auth } from '@/auth'

export default function Index() {
  const navigate = useNavigate()
  const location = useLocation()
  const [logged, setLogged] = useState(auth.logged)
  const [navCount, setNavCount] = useState(0)
  // 用官方 useLocation 统计本页导航次数（全局中间件仍会把计数写入 router.state）
  useEffect(() => {
    setNavCount(count => count + 1)
  }, [location.pathname, location.search])

  const toggleLogin = () => {
    auth.logged = !auth.logged
    setLogged(auth.logged)
    void Taro.showToast({ title: auth.logged ? '已登录' : '已退出登录', icon: 'none' })
  }

  return (
    <View className='page'>
      <View className='title'>react-router v8 风格 · Taro CLI</View>
      <View className='subtitle'>对齐 v8 命名与调用习惯，底层映射到 Taro 原生页面栈</View>

      <DemoCard title='useLocation'>
        <View className='code'>pathname: {location.pathname}</View>
        <View className='code'>search: {location.search || '(空)'}</View>
      </DemoCard>

      <DemoCard title='<Link> 声明式跳转'>
        <Link className='row link' to='/pages/detail/index?id=42&from=home'>
          {'<Link to="/pages/detail/index?id=42&from=home">'}
        </Link>
        <Link className='row link' to='/pages/detail/index?id=7' replace>
          {'<Link replace> → Taro.redirectTo'}
        </Link>
        <Link className='row link' to='/pages/detail/index?redirect=1'>
          {'<Link to="/pages/detail/index?redirect=1"> → loader 里 return redirect'}
        </Link>
      </DemoCard>

      <DemoCard title='useNavigate 编程式跳转'>
        <View className='row link' onClick={() => void navigate('/pages/verify/index')}>
          官方 hooks 验证页 →
        </View>
        <View className='row link' onClick={() => void navigate('/pages/v8-lab/index')}>
          查看 v8 在 Taro CLI 下的门槛实证 →
        </View>
        <View className='row link' onClick={() => void navigate('/pages/profile/index')}>
          navigate(/pages/profile/index) → 命中 tabBar 清单，自动 switchTab
        </View>
        <View className='row link' onClick={() => void navigate('/sub-packages-shop/detail/index')}>
          navigate(/sub-packages-shop/detail/index) → src/sub-packages-* 自动识别分包
        </View>
        <View className='row link' onClick={() => void navigate('/a/detail/index')}>
          navigate(/a/detail/index) → subPackages: ['a'] 声明分包
        </View>
      </DemoCard>

      <DemoCard title='middleware（全局 + 页面级）'>
        <View className='code'>当前登录态: {logged ? '已登录' : '未登录'}</View>
        <View className='code'>全局中间件执行次数: {navCount}（每次导航都跑）</View>
        <View className='code'>页面级中间件: 详情页自己的 requireAuth</View>
        <View className='row link' onClick={toggleLogin}>
          切换登录态
        </View>
        <View className='row link' onClick={() => void navigate('/pages/detail/index?id=42')}>
          访问详情页（未登录会被页面级 middleware 拦截）
        </View>
      </DemoCard>
    </View>
  )
}
