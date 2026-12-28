// Trợ lý A.I.R phiên bản rule-based (lọc động + gắn đường dẫn thuê từng máy).

import { money } from '../../lib/format.js'

export const GREETING = 'Xin chào! Mình là A.I.R. Bạn cần mình hỗ trợ thuê thiết bị nào?'

export const SUGGESTIONS = [
  'Tìm laptop cho học tập',
  'Cách thuê thiết bị',
  'Cách tính giá thuê',
  'Kiểm tra đơn thuê',
]

const INTENT_RULES = [
  { key: 'laptop', words: ['laptop', 'macbook', 'dell', 'thinkpad', 'asus', 'hp', 'lenovo'] },
  { key: 'study', words: ['học tập', 'sinh viên', 'văn phòng', 'gọn nhẹ', 'pin lâu'] },
  { key: 'design', words: ['đồ hoạ', 'đồ họa', 'render', 'edit', 'video', 'thiết kế'] },
  { key: 'camera', words: ['máy ảnh', 'camera', 'lens', 'quay phim', 'vlog'] },
  { key: 'audio', words: ['mic', 'micro', 'âm thanh', 'loa', 'tai nghe'] },
]

export const buildRentalUrl = (product) => {
  if (!product) return '#products'
  if (product.rentalUrl) return product.rentalUrl
  const key = product.slug || product.id || product.code
  return key ? `#products/${encodeURIComponent(key)}?rent=1` : '#products'
}

const filterProductsByQuery = (text, products = []) => {
  const t = text.toLowerCase()
  const matchedKeys = INTENT_RULES
    .filter((rule) => rule.words.some((w) => t.includes(w)))
    .map((rule) => rule.key)

  const tokens = t
    .split(/[\s,?.!:/-]+/)
    .filter((token) => token.length >= 2)

  const filtered = products.filter((p) => {
    const haystack = [
      p.name,
      p.category,
      p.brand,
      p.description,
      Array.isArray(p.tags) ? p.tags.join(' ') : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()

    const byToken = tokens.some((token) => haystack.includes(token))
    const byIntent = matchedKeys.some((key) => {
      if (key === 'laptop') return /laptop|macbook|dell|thinkpad|asus|hp|lenovo/.test(haystack)
      if (key === 'camera') return /camera|máy ảnh|sony|canon|fujifilm/.test(haystack)
      if (key === 'audio') return /mic|audio|âm thanh|rode|shure/.test(haystack)
      if (key === 'study') return /laptop|macbook|dell|văn phòng|học/.test(haystack)
      return false
    })

    if (matchedKeys.includes('laptop') && !/laptop|macbook|dell|thinkpad|asus|hp|lenovo/.test(haystack)) {
      return false
    }

    return byToken || byIntent
  })

  if (filtered.length === 0 && matchedKeys.includes('study')) {
    return products.filter((p) => p.name === 'MacBook Air M3' || p.name === 'Dell XPS 13')
  }

  return filtered
}

export const buildReply = (text, { products = [], orders = [] }) => {
  const t = text.toLowerCase()
  const isSearch =
    /(laptop|máy ảnh|camera|mic|thiết bị|tìm|gợi ý|đề xuất|học tập|sinh viên|đồ hoạ|đồ họa|văn phòng|quay phim|macbook|dell)/.test(
      t,
    )

  if (isSearch) {
    const matched = filterProductsByQuery(t, products).map((p) => ({
      ...p,
      rentalUrl: buildRentalUrl(p),
    }))

    if (matched.length > 0) {
      const top = matched[0]
      const lines = matched.map((p) => {
        const priceText = p.price != null ? ` (${money(p.price)}/ngày)` : ''
        return `• ${p.name}${priceText} → ${p.rentalUrl}`
      })

      return {
        text: `Mình lọc được ${matched.length} thiết bị phù hợp. Bấm vào máy hoặc đường dẫn để tới phần thuê:\n${lines.join('\n')}`,
        products: matched,
        links: matched.map((p) => ({
          id: p.id,
          name: p.name,
          url: p.rentalUrl,
        })),
        action: {
          label: `Thuê ngay ${top.name}`,
          view: 'products',
          productId: top.id,
          url: top.rentalUrl,
        },
      }
    }

    return {
      text: 'Mình chưa lọc được thiết bị khớp đúng yêu cầu. Bạn có thể mở danh sách để chọn thuê:',
      action: { label: 'Xem danh sách thiết bị', view: 'products' },
    }
  }

  if (/(giá|bao nhiêu|tính tiền|chi phí)/.test(t)) {
    return {
      text: 'Giá thuê = giá/ngày × số ngày × số lượng. Thuê tối thiểu 1 ngày, càng nhiều ngày càng tiết kiệm. Giao hàng nội thành 50.000 ₫, nhận tại cửa hàng miễn phí.',
      action: { label: 'Xem bảng giá thiết bị', view: 'products' },
    }
  }

  if (/(cách|quy trình|3 bước|đặt thuê)/.test(t)) {
    return {
      text: 'Chỉ 3 bước: (1) chọn thiết bị và thời gian thuê, (2) điền thông tin nhận máy, (3) nhận thiết bị đã kiểm định và trải nghiệm. Không cần đặt cọc trước với đơn demo.',
      action: { label: 'Chọn thiết bị ngay', view: 'products' },
    }
  }

  if (/(đơn|kiểm tra|trạng thái)/.test(t)) {
    const latest = orders[0]
    return {
      text: latest
        ? `Đơn gần nhất của bạn là ${latest.code}, trạng thái “${latest.status}”, tổng ${money(latest.total)}.`
        : 'Bạn chưa có đơn thuê nào. Mình có thể gợi ý thiết bị phù hợp nếu bạn cho biết nhu cầu.',
      action: latest
        ? { label: 'Xem đơn thuê', view: 'orders' }
        : { label: 'Khám phá thiết bị', view: 'products' },
    }
  }

  if (/(cọc|đặt cọc|thanh toán)/.test(t)) {
    return {
      text: 'Với đơn demo, bạn không cần đặt cọc và không phát sinh giao dịch thật. Khi chạy thật, A.I.R thường thu cọc 30% giá trị thiết bị và hoàn lại khi trả máy đúng hạn.',
    }
  }

  if (/(giao|nhận|ship|vận chuyển)/.test(t)) {
    return {
      text: 'Giao hàng nội thành trong 24h, phí 50.000 ₫. Bạn cũng có thể chọn nhận tại cửa hàng để miễn phí và nhận máy sớm hơn.',
    }
  }

  if (/(hoàn|trả|hỏng|bảo hành|sự cố)/.test(t)) {
    return {
      text: 'Thiết bị được kiểm tra 12 bước trước khi giao. Nếu có sự cố kỹ thuật, đội ngũ hỗ trợ 7 ngày/tuần sẽ đổi máy hoặc xử lý trong 24h.',
    }
  }

  if (/(xin chào|chào|hello|hi\b)/.test(t)) {
    return {
      text: 'Chào bạn! Bạn đang tìm thiết bị gì? Mình có thể gợi ý theo nhu cầu và ngân sách.',
    }
  }

  return {
    text: 'Mình chưa hiểu rõ câu hỏi. Bạn có thể hỏi về thiết bị, giá thuê, giao nhận, đặt cọc, hoàn trả hoặc cách đặt thuê nhé.',
  }
}
