import { getCatalog } from '@/features/products/catalog-server'
import { filterCatalogProducts } from '@/features/products/catalog-data'

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const query = params.get('q')?.trim().slice(0, 80)
  const slugs = params.getAll('slug').slice(0, 6)
  if (!query && !slugs.length) return Response.json([])
  const { products } = await getCatalog()
  const selected = query
    ? filterCatalogProducts(products, { query, category: 'all', sort: 'popular' }).slice(0, 5)
    : slugs.flatMap((slug) => products.filter((p) => p.slug === slug))
  return Response.json(
    selected.map(({ slug, name, pricePerDayVnd, isSample, imageUrls }) => ({
      slug,
      name,
      pricePerDayVnd,
      isSample,
      image: imageUrls[0],
    })),
    { headers: { 'Cache-Control': 'private, max-age=30' } },
  )
}
