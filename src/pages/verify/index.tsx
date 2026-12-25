import { View } from '@tarojs/components'
import { DemoCard } from '@/components/demo-card'
import {
  useActionData,
  useFetcher,
  useFetchers,
  useHref,
  useInRouterContext,
  useLinkClickHandler,
  useLoaderData,
  useLocation,
  useMatch,
  useMatches,
  useNavigate,
  useNavigation,
  useNavigationType,
  useParams,
  useRevalidator,
  useRouteError,
  useRouteLoaderData,
  useRouterState,
  useSubmit,
} from 'react-router-taro'
import type { ActionFunction, LoaderFunction } from 'react-router-taro'

interface VerifyData {
  marker: string
  at: string
  url: string
}

interface ActionData {
  ok: boolean
  received: unknown
  at: string
}

/** 编译期自动虚拟注册；?error=1 时抛错，用于验证 useRouteError */
export const loader: LoaderFunction = async ({ query, url }) => {
  if (query.error === '1') throw new Error('验证用 loader 错误')
  return {
    marker: 'VERIFY_PAGE_LOADER_MARKER',
    at: new Date().toLocaleTimeString(),
    url,
  }
}

export const action: ActionFunction = async ({ json }) => ({
  ok: true,
  received: json,
  at: new Date().toLocaleTimeString(),
})

export default function Verify() {
  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams()
  const match = useMatch('/pages/verify/index')
  const data = useLoaderData<VerifyData>()
  const { state: revalidateState, revalidate } = useRevalidator()
  const submit = useSubmit<ActionData>()
  const actionData = useActionData<ActionData>()
  const fetcher = useFetcher<ActionData>()
  const fetchers = useFetchers()
  const matches = useMatches()
  const routeError = useRouteError()
  const routeLoaderData = useRouteLoaderData<VerifyData>('/pages/verify/index')
  const navigation = useNavigation()
  const navigationType = useNavigationType()
  const routerState = useRouterState()
  const inRouterContext = useInRouterContext()
  const href = useHref({ pathname: '/pages/profile/index', search: '?from=verify' })
  const backToHome = useLinkClickHandler('/pages/index/index')

  return (
    <View className='page'>
      <View className='title'>官方 hooks 验证页</View>
      <View className='subtitle'>集中验证适配层暴露的官方同名 API</View>

      <DemoCard title='上下文与导航状态'>
        <View className='code'>useInRouterContext: {String(inRouterContext)}</View>
        <View className='code'>useNavigationType: {navigationType}</View>
        <View className='code'>useNavigation.state: {navigation.state}</View>
        <View className='code'>useNavigation.location: {navigation.location?.pathname ?? '-'}</View>
        <View className='code'>useLocation: {location.pathname}{location.search}</View>
        <View className='code'>useParams: {JSON.stringify(params)}</View>
        <View className='code'>useMatch: {match ? match.pathname : '(未命中)'}</View>
        <View className='code'>useHref: {href}</View>
        <View className='row link' onClick={backToHome}>
          useLinkClickHandler → 返回首页
        </View>
      </DemoCard>

      <DemoCard title='useMatches / useRouterState'>
        <View className='code'>matches.length: {matches.length}</View>
        <View className='code'>matches[0].id: {matches[0]?.id ?? '-'}</View>
        <View className='code'>matches[0].data.marker: {(matches[0]?.data as VerifyData | undefined)?.marker ?? '-'}</View>
        <View className='code'>routerState.historyAction: {routerState.historyAction}</View>
        <View className='code'>routerState.fetchers.length: {routerState.fetchers.length}</View>
      </DemoCard>

      <DemoCard title='useLoaderData / useRevalidator / useRouteError / useRouteLoaderData'>
        <View className='code'>revalidate.state: {revalidateState}</View>
        <View className='code'>loader.marker: {data?.marker ?? '-'}</View>
        <View className='code'>loader.at: {data?.at ?? '-'}</View>
        <View className='code'>routeLoaderData.marker: {routeLoaderData?.marker ?? '-'}</View>
        <View className='code'>routeError: {routeError instanceof Error ? routeError.message : String(routeError ?? '-')}</View>
        <View className='row link' onClick={revalidate}>
          revalidate() → 重新执行 loader
        </View>
        <View className='row link' onClick={() => void navigate('/pages/verify/index?error=1')}>
          navigate(?error=1) → 触发 loader 抛错，验证 useRouteError
        </View>
        <View className='row link' onClick={() => void navigate('/pages/verify/index')}>
          navigate(无参) → 恢复正常
        </View>
      </DemoCard>

      <DemoCard title='useSubmit / useActionData'>
        <View className='row link' onClick={() => void submit({ source: 'useSubmit' })}>
          submit → 执行当前页 action
        </View>
        <View className='code'>actionData: {actionData ? JSON.stringify(actionData) : '(未提交)'}</View>
      </DemoCard>

      <DemoCard title='useFetcher / useFetchers'>
        <View className='row link' onClick={() => void fetcher.submit({ source: 'fetcher.submit' }).catch(() => undefined)}>
          fetcher.submit → 不跳转地执行 action
        </View>
        <View className='row link' onClick={() => void fetcher.load('/pages/verify/index').catch(() => undefined)}>
          fetcher.load → 不跳转地加载当前页 loader
        </View>
        <View className='code'>fetcher.state: {fetcher.state}</View>
        <View className='code'>fetcher.data: {fetcher.data ? JSON.stringify(fetcher.data) : '-'}</View>
        <View className='code'>
          useFetchers: {JSON.stringify(fetchers.map(item => item.state))}
        </View>
      </DemoCard>
    </View>
  )
}
