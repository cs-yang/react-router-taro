import { View } from '@tarojs/components'
import { DemoCard } from '@/components/demo-card'
import { useLoaderData, useNavigate } from 'react-router-taro'

/** 分包页面自己的 loader：只随分包 chunk 加载，不进主包 app.js / common.js */
export function loader() {
  return { from: 'SUBPACKAGE_SHOP_LOADER_MARKER', at: new Date().toLocaleTimeString() }
}

export default function ShopDetail() {
  const data = useLoaderData<{ from: string; at: string }>()
  const navigate = useNavigate()

  return (
    <View className='page'>
      <View className='title'>分包页面（sub-packages-shop）</View>
      <View className='subtitle'>由 virtual-routes 的 subPackages: ['shop'] 自动注册，微信按需下载</View>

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
