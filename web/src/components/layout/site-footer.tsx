import Link from 'next/link'
import { BrandMark } from '@/components/ui/Icons'

// [THÊM MỚI] Khung kênh liên hệ mạng xã hội — khi có link thật chỉ cần điền vào href và đổi comingSoon: false
const SOCIAL_CHANNELS = [
  { name: 'Facebook', href: '', comingSoon: true },
  { name: 'Messenger', href: '', comingSoon: true },
  { name: 'Zalo', href: '', comingSoon: true },
]

export function SiteFooter() {
  return (
    <footer className="catalog-site-footer">
      <div
        className="shell footer-grid catalog-footer-grid"
        // [THÊM MỚI] Mở rộng lưới footer để hiển thị thêm cột "Liên hệ với chúng tôi" không bị dồn dòng
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '24px' }}
      >
        <div>
          <div className="brand brand-light">
            <span className="brand-mark">
              <BrandMark />
            </span>
            <strong>A.I.R</strong>
          </div>
          {/* [SỬA] Bổ sung máy chiếu và thiết bị nhà bếp thông minh vào mô tả */}
          <p>
            Thuê laptop, điện thoại, máy ảnh, tablet, máy chiếu, thiết bị nhà bếp thông minh và phụ
            kiện theo ngày. Đặt lịch trực tuyến, nhận máy linh hoạt, không cần mua.
          </p>
        </div>

        <div>
          <b>Khám phá</b>
          <Link href="/san-pham">Tất cả thiết bị</Link>
          <Link href="/san-pham?danh-muc=laptop">Laptop</Link>
          <Link href="/san-pham?danh-muc=camera">Máy ảnh</Link>
          {/* [THÊM MỚI] Đường dẫn nhanh cho 2 danh mục mới */}
          <Link href="/san-pham?danh-muc=may-chieu">Máy chiếu</Link>
          <Link href="/san-pham?danh-muc=thiet-bi-nha-bep-thong-minh">Nhà bếp thông minh</Link>
          <Link href="/huong-dan">Hướng dẫn chọn máy</Link>
        </div>

        <div>
          <b>Hỗ trợ</b>
          <Link href="/gio-thue">Giỏ thuê</Link>
          <Link href="/don-thue">Đơn thuê của tôi</Link>
          <Link href="/chinh-sach">Điều khoản và chính sách</Link>
          <Link href="/chinh-sach/phan-anh">Gửi phản ánh</Link>
        </div>

        {/* [THÊM MỚI] Mục "Liên hệ với chúng tôi" chia 2 nhóm: Khách hàng & Đối tác */}
        <div>
          <b>Liên hệ với chúng tôi</b>

          <div style={{ marginTop: '10px', fontSize: '0.9rem', lineHeight: 1.6 }}>
            <strong style={{ display: 'block', color: '#fff' }}>Khách hàng</strong>
            <span>Hotline: 0900 123 456 (mẫu)</span>
            <br />
            <span>Email: hotro@air-rental.vn</span>
          </div>

          <div style={{ marginTop: '12px', fontSize: '0.9rem', lineHeight: 1.6 }}>
            <strong style={{ display: 'block', color: '#fff' }}>Đối tác</strong>
            <span>Email: doitac@air-rental.vn</span>
            <br />
            <Link href="/doi-tac">Đăng ký hợp tác đối tác →</Link>
          </div>

          {/* [THÊM MỚI] Khung nút Facebook / Messenger / Zalo chờ tích hợp link sau */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '14px' }}>
            {SOCIAL_CHANNELS.map((channel) =>
              channel.comingSoon || !channel.href ? (
                <span
                  key={channel.name}
                  aria-disabled="true"
                  title={`${channel.name} — sắp ra mắt`}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px dashed rgba(255, 255, 255, 0.35)',
                    fontSize: '0.8rem',
                    opacity: 0.75,
                    cursor: 'default',
                  }}
                >
                  {channel.name} (Sắp ra mắt)
                </span>
              ) : (
                <a
                  key={channel.name}
                  href={channel.href}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.45)',
                    fontSize: '0.8rem',
                  }}
                >
                  {channel.name}
                </a>
              ),
            )}
          </div>
        </div>
      </div>

      <div className="shell copyright">
        © 2026 A.I.R Rental · Thiết bị công nghệ &amp; gia dụng thông minh cho thuê theo ngày
      </div>
    </footer>
  )
}
