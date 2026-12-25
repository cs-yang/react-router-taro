import React from 'react'
import { View } from '@tarojs/components'
import { DemoCard } from '@/components/demo-card'

export default function V8Lab() {
  const w = globalThis as unknown as { window?: unknown }

  return (
    <View className='page'>
      <View className='title'>为什么不能直接装 react-router v8</View>
      <View className='subtitle'>Taro CLI 4.3.3 环境下的实证</View>

      <DemoCard title='版本门槛'>
        <View className='code'>当前 React: {React.version}</View>
        <View className='code'>react-router v8 要求: react &gt;= 19.2.7</View>
        <View className='code'>Taro CLI 默认模板: react ^18.0.0</View>
      </DemoCard>

      <DemoCard title='运行时环境'>
        <View className='code'>typeof window: {typeof w.window}</View>
        <View className='code'>v8 BrowserRouter 依赖: window.history / location / document</View>
        <View className='code'>小程序运行时不提供 window</View>
      </DemoCard>

      <DemoCard title='src/router 提供的 v8 同名 API'>
        <View className='code'>useNavigate / useLocation / useParams / useSearchParams</View>
        <View className='code'>useMatch / Link / NavLink</View>
        <View className='code'>底层全部映射到 Taro 原生页面栈</View>
      </DemoCard>
    </View>
  )
}
