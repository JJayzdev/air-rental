import { SiteFooter } from '@/components/layout/site-footer'
import { SiteHeader } from '@/components/layout/site-header'

export default function CatalogLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader active="products" />
      {children}
      <SiteFooter />
    </>
  )
}
