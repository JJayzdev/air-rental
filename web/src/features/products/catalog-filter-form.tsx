'use client'

import Link from 'next/link'
import { CATALOG_CATEGORIES } from './catalog-data'

interface CatalogFilterFormProps {
  query: string
  category: string
  sort: 'popular' | 'price-asc' | 'price-desc'
}

/**
 * Bộ lọc danh mục dùng GET URL: tự áp dụng ngay khi đổi danh mục hoặc sắp xếp,
 * vẫn giữ nút "Lọc sản phẩm" cho ô từ khoá và người dùng bàn phím.
 */
export function CatalogFilterForm({ query, category, sort }: CatalogFilterFormProps) {
  const sortValue = sort === 'popular' ? 'pho-bien' : sort === 'price-asc' ? 'gia-tang' : 'gia-giam'
  const hasActiveFilters = category !== 'all' || sort !== 'popular' || Boolean(query)

  return (
    <form className="catalog-filters" action="/san-pham" method="get">
      <label>
        Từ khoá
        <input name="q" defaultValue={query} maxLength={100} placeholder="Tên hoặc cấu hình" />
      </label>
      <label>
        Danh mục
        <select
          name="danh-muc"
          defaultValue={category}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
        >
          {CATALOG_CATEGORIES.map((item) => (
            <option key={item.slug} value={item.slug}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Sắp xếp
        <select
          name="sap-xep"
          defaultValue={sortValue}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
        >
          <option value="pho-bien">Thứ tự mặc định</option>
          <option value="gia-tang">Giá thấp đến cao</option>
          <option value="gia-giam">Giá cao đến thấp</option>
        </select>
      </label>
      <button className="primary" type="submit">
        Lọc sản phẩm
      </button>
      {hasActiveFilters ? (
        <Link className="catalog-reset" href="/san-pham">
          Xoá bộ lọc
        </Link>
      ) : null}
    </form>
  )
}
