import type { ReactNode } from 'react'
import { View } from '@tarojs/components'

export function DemoCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className='card'>
      <View className='card-title'>{title}</View>
      {children}
    </View>
  )
}
