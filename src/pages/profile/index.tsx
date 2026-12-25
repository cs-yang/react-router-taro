import { View } from '@tarojs/components'
import { DemoCard } from '@/components/demo-card'
import { NavLink, useLoaderData, useLocation, useMatch, useNavigate } from 'react-router-taro'

/** 页面文件里直接 export function loader，也会被编译期虚拟注册 */
export function loader() {
  return { source: 'pages/profile/index.tsx', at: new Date().toLocaleTimeString() }
}

export default function Profile() {
  const location = useLocation()
  const navigate = useNavigate()
  const selfMatch = useMatch('/pages/profile/index')
  const data = useLoaderData<{ source: string; at: string }>()

  return (
    <View className='page'>
      <View className='title'>我的（tabBar 页）</View>
      <View className='subtitle'>tabBar 页面只能通过 Taro.switchTab 进入，且不支持 query 传参</View>

      <DemoCard title='useLocation & useMatch'>
        <View className='code'>pathname: {location.pathname}</View>
        <View className='code'>search: {location.search || '(空)'}</View>
        <View className='code'>
          route module: {data?.source ?? '(加载中)'} {data?.at ?? ''}
        </View>
        <View className='code'>
          {'useMatch("/pages/profile/index") isActive: '}
          {String(selfMatch !== null)}
        </View>
      </DemoCard>

      <DemoCard title='NavLink（className 函数形式）'>
        <NavLink
          className={({ isActive }) => (isActive ? 'row link badge' : 'row link')}
          to='/pages/detail/index'
        >
          {'<NavLink to="/pages/detail/index">'}
        </NavLink>
        <NavLink
          className={({ isActive }) => (isActive ? 'row link badge' : 'row link')}
          to='/pages/v8-lab/index'
        >
          {'<NavLink to="/pages/v8-lab/index">'}
        </NavLink>
      </DemoCard>

      <DemoCard title='切换到其他 tabBar 页'>
        <View className='row link' onClick={() => void navigate('/pages/index/index')}>
          navigate(首页路径) → 命中 tabBar 清单，自动 switchTab
        </View>
      </DemoCard>
    </View>
  )
}
