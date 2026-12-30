import { money } from '@/lib/format'
import type { Metadata } from 'next'
import Link from 'next/link'
import { CatalogFilterForm } from '@/features/products/catalog-filter-form'
import { CatalogResults } from '@/features/products/catalog-results'
import { readViewerFavorites } from '@/features/favorites/server-data'
import { getCatalog } from '@/features/products/catalog-server'
import {
  CATALOG_CATEGORIES,
  searchText,
  filterCatalogProducts,
  parseCatalogFilters,
  type CatalogSearchParams,
} from '@/features/products/catalog-data'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: 'Thiết bị cho thuê',
    description:
      'Khám phá laptop, điện thoại, máy ảnh, tablet và phụ kiện công nghệ cho thuê theo ngày tại A.I.R.',
    alternates: { canonical: '/san-pham' },
    openGraph: {
      title: 'Thiết bị cho thuê',
      description: 'Laptop, máy ảnh, điện thoại và phụ kiện cho thuê theo ngày.',
      url: '/san-pham',
      images: [{ url: '/images/catalog-placeholder.svg', alt: 'Thiết bị cho thuê tại A.I.R' }],
      type: 'website',
    },
  }
}

function param(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

function amount(value: string) {
  return /^\d{1,10}$/.test(value) ? value : ''
}

const KNOWN_BRANDS = [
  'Apple',
  'Samsung',
  'Google',
  'Dell',
  'Lenovo',
  'ASUS',
  'Sony',
  'Canon',
  'Fujifilm',
  'GoPro',
  'DJI',
  'reMarkable',
]

function brandOf(product: { name: string; specifications: Record<string, string> }): string {
  const explicit = Object.entries(product.specifications).find(([key]) =>
    /^(brand|thuong.?hieu|manufacturer)$/i.test(searchText(key).replace(/[ _-]/g, '')),
  )?.[1]
  if (explicit?.trim()) return explicit.trim()
  if (/^(macbook|iphone|ipad|airpods|imac)\b/i.test(product.name)) return 'Apple'
  if (/^thinkpad\b/i.test(product.name)) return 'Lenovo'
  return (
    KNOWN_BRANDS.find((brand) => searchText(product.name).split(' ').includes(searchText(brand))) ??
    ''
  )
}

function catalogHref(filters: Record<string, string>) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
  const query = params.toString()
  return query ? `/san-pham?${query}` : '/san-pham'
}

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<CatalogSearchParams>
}) {
  const params = await searchParams
  const filters = parseCatalogFilters(params)
  const brand = param(params.brand).slice(0, 50)
  const priceMin = amount(param(params['price-min']))
  const priceMax = amount(param(params['price-max']))
  const depositMin = amount(param(params['deposit-min']))
  const depositMax = amount(param(params['deposit-max']))
  const start = param(params.start)
  const end = param(params.end)
  const availableOnly = param(params.available) === '1'
  const [catalog, viewer] = await Promise.all([getCatalog(), readViewerFavorites()])
  const products = filterCatalogProducts(catalog.products, filters).filter((product) => {
    return (
      (!brand || brandOf(product) === brand) &&
      (!priceMin || product.pricePerDayVnd >= Number(priceMin)) &&
      (!priceMax || product.pricePerDayVnd <= Number(priceMax)) &&
      (!depositMin || product.depositVnd >= Number(depositMin)) &&
      (!depositMax || product.depositVnd <= Number(depositMax))
    )
  })
  const hasSamples = products.some((product) => product.isSample)
  const brands = [...new Set(catalog.products.map(brandOf))].filter(Boolean).sort()
  const activeValues = {
    'danh-muc': filters.category === 'all' ? '' : filters.category,
    'sap-xep':
      filters.sort === 'popular' ? '' : filters.sort === 'price-asc' ? 'gia-tang' : 'gia-giam',
    q: filters.query,
    brand,
    'price-min': priceMin,
    'price-max': priceMax,
    'deposit-min': depositMin,
    'deposit-max': depositMax,
    start,
    end,
    available: availableOnly ? '1' : '',
  }
  const pageHref = catalogHref(activeValues)
  const activeCount = [
    filters.category !== 'all',
    filters.query,
    brand,
    priceMin || priceMax,
    depositMin || depositMax,
    start || end,
    filters.sort !== 'popular',
    availableOnly,
  ].filter(Boolean).length
  const range = (min: string, max: string) =>
    min && max
      ? money(Number(min)) + ' – ' + money(Number(max))
      : min
        ? 'từ ' + money(Number(min))
        : 'đến ' + money(Number(max))

  return (
    <main className="catalog-page">
      <section className="section shell page-section">
        <nav className="catalog-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Trang chủ</Link>
          <span aria-hidden="true">/</span>
          <span>Sản phẩm</span>
        </nav>
        <div className="page-heading">
          <div>
            <span className="eyebrow">Danh mục thiết bị</span>
            <h1>Thuê thiết bị công nghệ</h1>
          </div>
        </div>

        {params.favorite === 'saved' && (
          <p className="rental-message" role="status">
            Đã lưu thiết bị vào danh sách yêu thích.
          </p>
        )}
        {params.favorite === 'removed' && (
          <p className="rental-message" role="status">
            Đã bỏ thiết bị khỏi danh sách yêu thích.
          </p>
        )}
        {params.favorite === 'failed' && (
          <p className="rental-error" role="alert">
            Chưa cập nhật được danh sách yêu thích. Vui lòng thử lại.
          </p>
        )}

        {(catalog.mode === 'local-sample' || hasSamples) && (
          <aside className="catalog-sample-note" role="note">
            <strong>
              {catalog.mode === 'local-sample'
                ? 'Chế độ xem trước cục bộ'
                : 'Một số thiết bị đang ở chế độ xem trước'}
            </strong>
            <span>
              {catalog.mode === 'local-sample'
                ? 'Danh mục đang hiển thị dữ liệu mẫu để xem trước giao diện và quy trình thuê. Giá, cọc và tình trạng máy không phải cam kết cung cấp.'
                : 'Các thiết bị có nhãn Tham khảo chỉ để xem thông tin. Thiết bị còn lại có thể đặt thuê và được kiểm tra tồn kho khi xác nhận.'}
            </span>
          </aside>
        )}

        <CatalogFilterForm
          key={pageHref}
          query={filters.query}
          category={filters.category}
          sort={filters.sort}
          brand={brand}
          priceMin={priceMin}
          priceMax={priceMax}
          depositMin={depositMin}
          depositMax={depositMax}
          start={start}
          end={end}
          availableOnly={availableOnly}
          brands={brands}
          activeCount={activeCount}
          options={catalog.products.map((p) => ({
            brand: brandOf(p),
            price: p.pricePerDayVnd,
            deposit: p.depositVnd,
            category: p.categorySlug,
            search: searchText(
              [p.name, p.categoryName, ...Object.values(p.specifications)].join(' '),
            ),
            sample: p.isSample,
          }))}
        />
        {activeCount > 0 && (
          <div className="catalog-active-filters" aria-label="Bộ lọc đang áp dụng">
            <span>Đang lọc</span>
            {filters.category !== 'all' && (
              <Link href={catalogHref({ ...activeValues, 'danh-muc': '' })}>
                {CATALOG_CATEGORIES.find((item) => item.slug === filters.category)?.name} ×
              </Link>
            )}
            {filters.query && (
              <Link href={catalogHref({ ...activeValues, q: '' })}>{filters.query} ×</Link>
            )}
            {brand && <Link href={catalogHref({ ...activeValues, brand: '' })}>{brand} ×</Link>}
            {(priceMin || priceMax) && (
              <Link href={catalogHref({ ...activeValues, 'price-min': '', 'price-max': '' })}>
                Giá {range(priceMin, priceMax)} ×
              </Link>
            )}
            {(depositMin || depositMax) && (
              <Link href={catalogHref({ ...activeValues, 'deposit-min': '', 'deposit-max': '' })}>
                Cọc {range(depositMin, depositMax)} ×
              </Link>
            )}
            {(start || end) && (
              <Link href={catalogHref({ ...activeValues, start: '', end: '', available: '' })}>
                {start.split('-').reverse().join('/')} – {end.split('-').reverse().join('/')} ×
              </Link>
            )}
            {filters.sort !== 'popular' && (
              <Link href={catalogHref({ ...activeValues, 'sap-xep': '' })}>
                {filters.sort === 'price-asc' ? 'Giá tăng dần' : 'Giá giảm dần'} ×
              </Link>
            )}
            {availableOnly && (
              <Link href={catalogHref({ ...activeValues, available: '' })}>Còn lịch ×</Link>
            )}
          </div>
        )}

        <div className="catalog-category-links" aria-label="Danh mục sản phẩm">
          {CATALOG_CATEGORIES.map((category) => (
            <Link
              key={category.slug}
              className={filters.category === category.slug ? 'active' : ''}
              href={catalogHref({
                ...activeValues,
                'danh-muc': category.slug === 'all' ? '' : category.slug,
              })}
              aria-current={filters.category === category.slug ? 'page' : undefined}
            >
              {category.name}
            </Link>
          ))}
        </div>

        <CatalogResults
          products={products}
          signedIn={viewer.signedIn}
          favoriteIds={[...viewer.productIds]}
          favoriteNext={pageHref}
          startDate={start}
          endDate={end}
          availableOnly={availableOnly}
        />

        <p className="catalog-footer-note">
          Cần tư vấn chọn máy? Xem <Link href="/huong-dan">hướng dẫn thuê</Link> hoặc mở chat để
          được gợi ý theo nhu cầu.
        </p>
      </section>
    </main>
  )
}
