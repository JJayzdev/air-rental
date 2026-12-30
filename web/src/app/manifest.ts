import type { MetadataRoute } from 'next'
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'A.I.R – Thuê thiết bị công nghệ',
    short_name: 'A.I.R',
    lang: 'vi',
    description: 'Tìm thiết bị, chọn lịch thuê và theo dõi đơn.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#1769ff',
    background_color: '#f6f8fc',
    icons: [192, 512].map((size) => ({
      src: '/air-' + size + '.png',
      sizes: size + 'x' + size,
      type: 'image/png',
    })),
    shortcuts: [
      { name: 'Tìm thiết bị', url: '/san-pham' },
      { name: 'Giỏ thuê', url: '/gio-thue' },
      { name: 'Đơn thuê', url: '/don-thue' },
    ],
  }
}
