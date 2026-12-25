import { View } from '@tarojs/components'
import { DemoCard } from '@/components/demo-card'
import { useLoaderData, useNavigate } from 'react-router-taro'

/** 分包页面自己的 loader：应只随分包加载，不进主包 app chunk */
export function loader() {
  return { from: 'SUBPACKAGE_SHOP_LOADER_MARKER', at: new Date().toLocaleTimeString() }
}

export default function ShopDetail() {
  const data = useLoaderData<{ from: string; at: string }>()
  const navigate = useNavigate()

  return (
    <View className='page'>
      <View className='title'>分包页面（packages/shop）</View>
      <View className='subtitle'>由文件约定自动注册，首次进入时由微信按需下载分包</View>

      <DemoCard title='分包 loader'>
        <View className='code'>from: {data?.from ?? '(加载中)'}</View>
        <View className='code'>at: {data?.at ?? '-'}</View>
      </DemoCard>

      <DemoCard title='返回主包'>
        <View className='row link' onClick={() => void navigate('/pages/index/index')}>
          navigate(/pages/index/index) → 返回主包首页
        </View>
      </DemoCard>
    </View>
  )
}
