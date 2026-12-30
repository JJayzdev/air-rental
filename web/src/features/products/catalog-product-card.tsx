'use client'

import Image from 'next/image'
import Link from 'next/link'
import { addFavorite, removeFavorite } from '@/features/favorites/actions'
import type { CatalogProduct } from './catalog-data'
import { money } from '@/lib/format'

export interface CatalogProductCardProps {
  product: CatalogProduct
  favorited?: boolean
  signedIn?: boolean
  favoriteNext?: string
  compareSelected?: boolean
  onCompare?: (product: CatalogProduct) => void
  availabilityStatus?: 'available' | 'unavailable' | 'checking' | 'unknown'
  detailDates?: { start: string; end: string }
}

export function CatalogProductCard({
  product,
  favorited = false,
  signedIn = false,
  favoriteNext = '/san-pham',
  compareSelected = false,
  onCompare,
  availabilityStatus,
  detailDates,
}: CatalogProductCardProps) {
  const query = detailDates
    ? `?${new URLSearchParams({ start: detailDates.start, end: detailDates.end }).toString()}`
    : ''
  const href = `/san-pham/${encodeURIComponent(product.slug)}${query}`
  return (
    <article className="product-card catalog-product-card" data-product-id={product.id}>
      <Link className="catalog-card-hitarea" href={href} aria-label={`Xem ${product.name}`} />
      <div className="catalog-product-image">
        <Image
          src={product.imageUrls[0]}
          alt={product.imageAlt || product.name}
          fill
          sizes="(max-width: 700px) 50vw, (max-width: 1100px) 50vw, 25vw"
        />
        {product.isSample ? (
          <span className="catalog-sample-badge">Tham khảo</span>
        ) : (
          availabilityStatus && (
            <span className={'stock-label stock-' + availabilityStatus}>
              {
                {
                  available: 'Còn lịch',
                  unavailable: 'Hết lịch',
                  checking: 'Đang kiểm tra',
                  unknown: 'Chưa xác minh',
                }[availabilityStatus]
              }
            </span>
          )
        )}
        {signedIn ? (
          <form action={favorited ? removeFavorite : addFavorite} className="catalog-card-favorite">
            <input type="hidden" name="productId" value={product.id} />
            <input type="hidden" name="next" value={favoriteNext} />
            <button type="submit" aria-label={favorited ? 'Bỏ yêu thích' : 'Lưu yêu thích'}>
              {favorited ? '♥' : '♡'}
            </button>
          </form>
        ) : (
          <Link
            className="catalog-card-favorite"
            href={`/dang-nhap?next=${encodeURIComponent(favoriteNext)}`}
            aria-label="Đăng nhập để lưu yêu thích"
          >
            ♡
          </Link>
        )}
      </div>
      {product.imageCredit && (
        <p className="catalog-image-credit catalog-image-credit-card">
          Ảnh: {product.imageCredit.author} ·{' '}
          <a href={product.imageCredit.licenseUrl} target="_blank" rel="license noreferrer">
            {product.imageCredit.license}
          </a>{' '}
          ·{' '}
          <a href={product.imageCredit.sourceUrl} target="_blank" rel="noreferrer">
            Nguồn ảnh
          </a>{' '}
          {product.imageCredit.modificationNote}
        </p>
      )}
      <div className="product-content">
        <span className="product-category">{product.categoryName}</span>

        <h2 className="catalog-card-heading">{product.name}</h2>
        <p>
          {Object.entries(product.specifications)
            .slice(0, 2)
            .map(([key, value]) => `${key.replaceAll('_', ' ')} ${value}`)
            .join(' · ')}
        </p>
        <div className="catalog-card-pricing">
          <div className="product-price">
            <strong>{money(product.pricePerDayVnd)}</strong>
            <span>/ ngày</span>
          </div>
          <small>Cọc {money(product.depositVnd)}</small>
        </div>
      </div>
      <div className="card-actions">
        <span className="catalog-card-details">
          Chi tiết <span aria-hidden="true">→</span>
        </span>
        {onCompare && (
          <button
            type="button"
            className={
              compareSelected ? 'catalog-compare-toggle selected' : 'catalog-compare-toggle'
            }
            aria-pressed={compareSelected}
            onClick={() => onCompare(product)}
          >
            {compareSelected ? 'Đã chọn' : 'So sánh'}
          </button>
        )}
      </div>
    </article>
  )
}
