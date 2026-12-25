import { View } from '@tarojs/components'
import { DemoCard } from '@/components/demo-card'
import {
  redirect,
  useActionData,
  useFetcher,
  useHref,
  useInRouterContext,
  useLoaderData,
  useLocation,
  useNavigate,
  useNavigationType,
  useRevalidator,
  useSearchParams,
  useSubmit,
} from 'react-router-taro'
import type {
  ActionFunction,
  LoaderFunction,
  MiddlewareFunction,
} from 'react-router-taro'
import { auth, requireAuth } from '@/auth'

interface DetailData {
  id: string
  name: string
  loadedAt: string
  /** 冷启动直达本页时 middleware 不会执行，这里兜底判断 */
  authorized: boolean
  /** v8 语义：完整位置（path + search） */
  url: string
  /** v8 语义：路径参数（小程序静态页面表下为空） */
  params: Record<string, string>
}

function formatValue(value?: string | string[]): string {
  if (value === undefined) return '(空)'
  return Array.isArray(value) ? value.join(',') : value
}

/**
 * 页面导出的路由模块会被编译期虚拟注册到路由表：
 * 这里 export const loader / action / middleware 即可，无需在路由表里手写路径。
 *
 * 参数结构对齐 react-router v8 的 DataFunctionArgs：
 *   path / search / url / query / params / context
 */
export const loader: LoaderFunction = async ({
  query,
  url,
  params,
  context,
}) => {
  await new Promise(resolve => setTimeout(resolve, 300))
  // 演示 loader 里跳转：带 ?redirect=1 进来时，返回 redirect 即自动跳走
  if (query.redirect === '1') return redirect('/pages/index/index')
  const id = formatValue(query.id)
  return {
    id,
    name: `示例用户 ${id === '(空)' ? '' : id}`,
    loadedAt: new Date().toLocaleTimeString(),
    // context 由 middleware 写入（requireAuth 里 state.logged = true）；
    // 冷启动直达时 middleware 不会执行，回退到本地登录态判断
    authorized:
      typeof context.logged === 'boolean' ? context.logged : auth.logged,
    url,
    params,
  }
}

export const action: ActionFunction = async ({ json }) => {
  // 演示 action 里跳转：提交后跳到「我的」页
  if (json && typeof json === 'object' && 'redirect' in json) {
    return redirect('/pages/profile/index')
  }
  return { ok: true, received: json }
}

/**
 * 页面级中间件：只保护这一个页面。
 *
 * 执行顺序：全局中间件（app.tsx 的 logNavigation）→ 本页中间件 → 导航。
 * 这就是 react-router v8 里「授权挂在受保护路由上」的等价写法。
 */
export const middleware: MiddlewareFunction[] = [requireAuth]

export default function Detail() {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const data = useLoaderData<DetailData>()
  const { state, revalidate } = useRevalidator()
  const submit = useSubmit<{ ok: boolean; received: unknown }>()
  const actionData = useActionData<{ ok: boolean; received: unknown }>()
  const fetcher = useFetcher<{ ok: boolean; received: unknown }>()
  const navigationType = useNavigationType()
  const inRouterContext = useInRouterContext()
  const href = useHref({ pathname: '/pages/profile/index' })

  const handleSubmit = () => {
    void submit({ hello: 'world' })
  }

  const handleSubmitAndRedirect = () => {
    void submit({ redirect: true })
  }

  return (
    <View className='page'>
      <View className='title'>详情页</View>
      <View className='subtitle'>验证 useSearchParams / useLocation / useNavigate</View>

      <DemoCard title='clientLoader（useLoaderData）'>
        <View className='code'>status: {state}</View>
        <View className='code'>id: {data?.id ?? '(加载中)'}</View>
        <View className='code'>name: {data?.name ?? '(加载中)'}</View>
        <View className='code'>loadedAt: {data?.loadedAt ?? '-'}</View>
        <View className='code'>url: {data?.url ?? '-'}</View>
        <View className='code'>
          params: {data?.params ? JSON.stringify(data.params) : '-'}
        </View>
        <View className='code'>
          authorized: {data?.authorized ? '已登录' : '未登录（冷启动直达时 middleware 不执行）'}
        </View>
        <View className='row link' onClick={revalidate}>
          revalidate → 重新执行 loader
        </View>
      </DemoCard>

      <DemoCard title='页面级 middleware（requireAuth）'>
        <View className='code'>本页 export const middleware = [requireAuth]</View>
        <View className='code'>未登录时导航到本页会被拦下</View>
        <View className='row link' onClick={() => void navigate('/pages/index/index', { replace: true })}>
          返回首页
        </View>
      </DemoCard>

      <DemoCard title='clientAction（useSubmit）'>
        <View className='row link' onClick={handleSubmit}>
          submit → 执行当前路由的 action
        </View>
        <View className='code'>result: {actionData ? JSON.stringify(actionData) : '(未提交)'}</View>
        <View className='row link' onClick={handleSubmitAndRedirect}>
          submit(redirect) → action 里 return redirect，跳到「我的」
        </View>
      </DemoCard>

      <DemoCard title='useFetcher / 导航状态'>
        <View className='row link' onClick={() => void fetcher.submit({ from: 'fetcher' })}>
          fetcher.submit → 不跳转地执行当前页 action
        </View>
        <View className='code'>fetcher.state: {fetcher.state}</View>
        <View className='code'>fetcher.data: {fetcher.data ? JSON.stringify(fetcher.data) : '-'}</View>
        <View className='code'>useNavigationType: {navigationType}</View>
        <View className='code'>useInRouterContext: {String(inRouterContext)}</View>
        <View className='code'>useHref: {href}</View>
      </DemoCard>

      <DemoCard title='useSearchParams（query 对象）'>
        <View className='code'>id: {formatValue(searchParams.id)}</View>
        <View className='code'>from: {formatValue(searchParams.from)}</View>
        <View className='row link' onClick={() => void setSearchParams({ id: '99', from: 'setter' })}>
          {'setSearchParams({ id: "99", from: "setter" }) → navigateTo'}
        </View>
      </DemoCard>

      <DemoCard title='useLocation'>
        <View className='code'>pathname: {location.pathname}</View>
        <View className='code'>search: {location.search || '(空)'}</View>
      </DemoCard>

      <DemoCard title='导航动作'>
        <View className='row link' onClick={() => void navigate(-1)}>
          navigate(-1) → Taro.navigateBack
        </View>
        <View className='row link' onClick={() => void navigate('/pages/index/index', { replace: true })}>
          {'navigate("/pages/index/index", { replace: true }) → redirectTo'}
        </View>
        <View className='row link' onClick={() => void navigate('/pages/profile/index')}>
          navigate(/pages/profile/index) → 命中 tabBar 清单，自动 switchTab
        </View>
      </DemoCard>
    </View>
  )
}
