# Báo cáo lỗi và hành vi đã kiểm chứng

Các bằng chứng dưới đây là mã nguồn/tests trong workspace và kết quả kiểm tra E2E đã ghi lại trước đó. Không chứa thông tin đăng nhập, token hay cấu hình bí mật.

## Lỗi / lệch cần theo dõi

| Mức | Nơi | Mô tả | Bước tái hiện | Bằng chứng (file:dòng, test `@known-bug`) |
|---|---|---|---|---|
| Rất cao | BE | Xác nhận khảo sát lỗi HTTP 500 khi `bedroom_count` null lúc tạo apartment. | Có survey `SUBMITTED`; homeowner gọi `POST /site-surveys/:id/confirmation`. | `E:/GFA26SE98/src/modules/apartments/apartments.service.ts:116-131`; `e2e/specs/project-survey.spec.ts:362-374` (`test.fail`, nguyên nhân ghi trong test). |
| Trung bình | FE | MeasurementModal có dữ liệu phòng trong state/validation nhưng UI hiện tại không render field/control tạo phòng; luồng E2E chỉ kiểm tra apartment/floor. | Designer mở modal đo đạc và thử thêm/sửa phòng dưới tầng. | `src/features/site-surveys/MeasurementModal.tsx:9-22, 28-46` (room model/state); render `:230-280` chỉ có field tầng và ghi chú, không có controls cho `rooms`; `e2e/README.md` ghi giới hạn. |
| Cao | FE-BE | FE gọi `GET /project-reviews`; controller BE hiện không có route tương ứng theo khảo sát trước, nên trang review có thể nhận 404. | Mở `/reviews` hoặc gọi API danh sách review từ UI. | `src/features/reviews/reviewApi.ts:45-49`; `e2e/specs/contact-review-misc.spec.ts` test review `@known-bug` (tìm “no GET /project-reviews” trong file). Controller BE tương ứng: chưa tìm thấy trong module hiện tại. |
| Trung bình | FE-BE | Nút resend OTP FE hết khóa sau 20 giây trong khi BE áp cooldown 60 giây; yêu cầu resend sớm bị từ chối. | Đăng ký alias, xác minh trang OTP, chờ 20 giây rồi bấm gửi lại trước khi đủ 60 giây. | `src/features/auth/VerifyOtpPage.tsx:9, 38-62`; `e2e/specs/auth.spec.ts:115-128` (`@known-bug`). BE áp throttling ở `E2E/src/modules/auth/auth.controller.ts:106-120`; cooldown cụ thể BE đã được ghi nhận trong test. |
| Trung bình | FE-BE | Giao diện team editor gán Lead qua `PUT /projects/:id/team`, trong khi API chuyên dụng `PUT /projects/:id/designer` cũng tồn tại. Cần làm rõ đây là chủ ý tương thích hay sai endpoint. | Staff mở phần team của project và gán/thay Lead; quan sát request. | `src/features/projects/projectApi.ts:240-246, 325-334`; `e2e/README.md` ghi chú vận hành. |
| Trung bình | BE / môi trường | Throttle auth làm login lặp nhanh bị giới hạn; không tìm thấy health endpoint riêng trong các route đã khảo sát, khiến global setup khó phân biệt BE chưa sẵn sàng với auth bị throttle. | Gửi nhiều login trong khoảng ngắn; kiểm tra kết nối BE riêng trước khi login. | `E:/GFA26SE98/src/modules/auth/auth.controller.ts:106` (`ThrottlerGuard`); `E:/GFA26SE98/src/modules/auth/auth.module.ts:40-48` (giới hạn cấu hình). Không có health route trong danh sách controller đã khảo sát; toàn bộ repository scan: **Chưa xác định**. |
| Thấp | BE / seed | Script seed tham chiếu fixture `test/fixtures/demo-v4.dxf` và các model `ph-*.glb`, nhưng fixture DXF và thư mục model không có trong workspace BE hiện tại; seed sẽ bỏ qua upload nếu thiếu DXF. | Chạy seed dev trong BE và xem cảnh báo thiếu fixture; kiểm tra tồn tại asset model. | `E:/GFA26SE98/src/database/seeds/run-seed.ts:161-168, 212`; `E:/GFA26SE98/src/database/seeds/seed.ts:404-407, 1381-1387`. `Test-Path` tại lượt khảo sát: cả `test/fixtures/demo-v4.dxf` và `test/fixtures/models` đều không tồn tại. |
| Trung bình | BE / dữ liệu | DXF có tường kín và TEXT nhưng dữ liệu scene trả `rooms` rỗng; nguyên nhân chưa xác định. | Upload DXF bằng probe, GET version và kiểm tra `scene.rooms`. | `e2e/scripts/upload-probe.ts:37-50` ghi cảnh báo và đếm rooms; kết quả probe trước đó: `ROOMS=0`. Nguyên nhân: **Chưa xác định**. |
| Cao | BE | Trợ lý AI trả HTTP 200 nhưng stream kết thúc bằng sự kiện SSE `error`, mã `AI_PROVIDER_ERROR`; UI không nhận được câu trả lời thành công. | Customer gửi một tin nhắn AI trên project; đọc sự kiện SSE cuối. | `e2e/README.md` hàng `/projects/:id/ai`; `e2e/specs/ai-chat.spec.ts:56-68` (`test.fail` khi lỗi). Lỗi chi tiết nhà cung cấp: **Chưa xác định**. |
| Cao | FE | `vite.config.ts` dùng `__dirname`; build FE đã được ghi nhận lỗi TypeScript ở `AppShell.tsx` và `ProjectList.tsx`. Đây là lỗi build FE, không liên quan E2E. | Chạy `npm run build` ở FE để tái hiện; không chạy trong lượt dọn dẹp này. | `vite.config.ts:13`; `src/components/ui/AppShell.tsx`; `src/features/projects/ProjectList.tsx`. Dòng chẩn đoán build gần nhất: **Chưa xác định** trong lượt này. |

## Lỗi đã sửa

| Mã | Ngày sửa | Mô tả | Cách sửa | Kiểm chứng |
|---|---|---|---|---|
| BUG-06 | 07/12/2026 | Validation đăng ký FE-BE không khớp: FE cho password 6 ký tự và chỉ nhận phone 10 số bắt đầu bằng `0`, trong khi BE từ chối password ngắn và nhận số quốc tế. | FE dùng chung `src/lib/validation.ts` (password ≥ 8 ký tự, có chữ và số; phone di động Việt Nam: `0` hoặc `+84`, rồi 3/5/7/8/9 và 8 chữ số); BE dùng cùng rule phone. | UI-AUTH-09 và UI-AUTH-10 (`e2e/specs/auth.spec.ts:88, 97`, bỏ `@known-bug`): lỗi hiện ngay trên form, không gửi `/auth/register`; cả hai pass ngày 07/12/2026. |

## Hành vi BE đã kiểm chứng đúng

| Hành vi | Bằng chứng |
|---|---|
| Endpoint yêu cầu đăng nhập trả 401; role không đủ quyền trả 403 theo các cặp role/endpoint được kiểm tra. | `e2e/specs/access-control.spec.ts:64-80`. |
| Email đã đăng ký nhưng chưa ACTIVE bị từ chối `422 USER_NOT_ACTIVE` khi staff tạo project. | `e2e/specs/project-survey.spec.ts:217-234`. |
| Email homeowner chưa đăng ký bị từ chối `404` khi tìm/tạo project theo email. | `e2e/specs/project-survey.spec.ts` luồng unknown customer; dòng cụ thể: **Chưa xác định**. |
| Email alias có dấu `+` đăng ký và xác minh OTP được như địa chỉ riêng. | `e2e/specs/auth.spec.ts:115-135` dùng alias Gmail và hoàn tất OTP. |
| Refresh thành công khi access token hỏng; phiên nhận access token mới. | `e2e/specs/auth.spec.ts:168-194`. |
| Comment được đóng theo hai bước: designer `PATCH /comments/:id/status` với `ADDRESS`, customer với `ACCEPT`. | `e2e/specs/design-quotation.spec.ts:32-60, 169-179`. |
| Comment trên version đã chốt bị BE từ chối với HTTP `422`, mã `VERSION_LOCKED` và thông báo “Bản thiết kế đã chốt để báo giá / bàn giao, không comment được nữa”. | `e2e/specs/design-quotation.spec.ts:21-39` (`expectLockedCommentRejection`); test designer/customer tại `:93-98`. |

## Chưa kiểm chứng / bị chặn

- Luồng hợp đồng chưa kiểm chứng, phụ thuộc bug khảo sát #1 (`bedroom_count` null khi xác nhận survey). Hợp đồng là bước trước thiết kế: BE tạo contract từ project `DRAFT` có căn hộ rồi chuyển sang `CONTRACT_PENDING`; DEV-DEMO-V4 được seed thẳng ở `IN_DESIGN`, nên không phù hợp để kiểm tra bước này. HTTP 422 trước đó khi thử tạo contract ở `QUOTING` là trạng thái ngoài tiền điều kiện của luồng, không được phân loại là bug BE. Test contract hiện skip với lý do project DRAFT/căn hộ chưa dựng được trước khi bug #1 được sửa.
