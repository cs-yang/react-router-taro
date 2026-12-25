import { TAB_BAR_LIST } from './tab-bar'

export default defineAppConfig({
  pages: [
    'pages/index/index',
    'pages/detail/index',
    'pages/profile/index',
    'pages/v8-lab/index',
    'pages/verify/index'
  ],
  subPackages: [
    {
      root: 'a',
      pages: [
        'detail/index'
      ]
    },
    {
      root: 'sub-packages-shop',
      pages: [
        'detail/index'
      ]
    }
  ],
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#fff',
    navigationBarTitleText: 'react-router-taro',
    navigationBarTextStyle: 'black',
    backgroundColor: '#f7f8fa'
  },
  tabBar: {
    color: '#888888',
    selectedColor: '#10c464',
    backgroundColor: '#ffffff',
    borderStyle: 'black',
    list: TAB_BAR_LIST
  }
})
