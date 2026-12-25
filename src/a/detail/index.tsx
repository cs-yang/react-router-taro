import { View } from '@tarojs/components'
import { DemoCard } from '@/components/demo-card'
import { useLoaderData, useNavigate } from 'react-router-taro'

/** 由 virtual-routes 的 subPackages: ['a'] 声明的分包，loader 只随该分包 chunk 加载 */
export function loader() {
  return { from: 'CONFIGURED_SUBPACKAGE_A_LOADER_MARKER', at: new Date().toLocaleTimeString() }
}

export default function PackageADetail() {
  const data = useLoaderData<{ from: string; at: string }>()
  const navigate = useNavigate()

  return (
    <View className='page'>
      <View className='title'>分包页面（src/a）</View>
      <View className='subtitle'>由 virtual-routes 的 subPackages: ['a'] 声明，自动生成分包配置</View>

      <DemoCard title='分包 loader'>
        <View className='code'>from: {data?.from ?? '(加载中)'}</View>
        <View className='code'>at: {data?.at ?? '-'}</View>
      </DemoCard>

      <DemoCard title='返回主包'>
        <View className='row link' onClick={() => void navigate('/pages/index/index')}>
          navigate(/pages/index/index) → 返回主包
        </View>
      </DemoCard>
    </View>
  )
}
