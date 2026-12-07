# Danh mục kiểm thử E2E FE

Phạm vi: toàn bộ 11 file `e2e/specs/*.spec.ts`. Loại được phân theo hành động và assertion trong test; một test có thao tác UI và kiểm tra API được xếp **Hỗn hợp**. `route-smoke.spec.ts` có một test table-driven mở nhiều route. Test đăng nhập tạo 5 case từ vòng lặp role.

| Màn hình/route | Test (tên) | Kiểm tra gì trên giao diện | Loại | Tag | File:dòng |
|---|---|---|---|---|---|
| Các route cần đăng nhập | unauthenticated visitors are redirected from every protected route | Không đăng nhập thì từng route protected chuyển về `/login` | UI | — | `e2e/specs/access-control.spec.ts:24` |
| Các route theo role | role × route guard matrix redirects every disallowed role to its default page | Role không đủ quyền bị chuyển về trang mặc định | UI | — | `e2e/specs/access-control.spec.ts:32` |
| API phân quyền | BE rejects unauthenticated and forbidden role requests | Không có UI; xác nhận HTTP 401/403 | API-only | `@api-only` | `e2e/specs/access-control.spec.ts:60` |
| `/projects/:id/ai` | Customer asks the project AI one question and receives a non-empty answer | Gửi câu hỏi, phản hồi AI không rỗng và không hiện lỗi; lỗi dịch vụ được đánh dấu fail có chủ đích | UI | — | `e2e/specs/ai-chat.spec.ts:41` |
| API AI | Supplier cannot create an AI conversation for the project | Không có UI; xác nhận supplier bị từ chối | API-only | `@api-only` | `e2e/specs/ai-chat.spec.ts:75` |
| `/login` (5 roles) | login succeeds for homeowner/staff/designer/supplier/admin | Đăng nhập và đến đúng trang đích theo role | UI | — | `e2e/specs/auth.spec.ts:14` |
| `/login` | login validates empty and malformed fields without sending a request | Lỗi email/mật khẩu trống hoặc sai định dạng; không gửi request | UI | — | `e2e/specs/auth.spec.ts:22` |
| `/login` | wrong password shows the login error | Hiển thị lỗi khi mật khẩu sai | UI | — | `e2e/specs/auth.spec.ts:36` |
| `/login`, đăng xuất | remember me stores tokens persistently and logout clears the session | Ghi nhớ phiên và xóa phiên sau logout | UI | — | `e2e/specs/auth.spec.ts:44` |
| `/signup` | UI-AUTH-09 sign-up rejects a 6-character password without sending a request | Mật khẩu `short1` hiện thông báo mật khẩu dùng chung (`validation.password` trong en.ts) và không gửi `/auth/register` (BUG-06 đã sửa 07/12/2026) | UI | — | `e2e/specs/auth.spec.ts:88` |
| `/signup` | UI-AUTH-10 sign-up rejects a foreign phone number and accepts a Vietnamese mobile | Số `+14155550100` hiện thông báo số điện thoại dùng chung (`validation.phone` trong en.ts) và không gửi request; đổi sang `+84901234567` thì hết lỗi số điện thoại (BUG-06 đã sửa 07/12/2026) | UI | — | `e2e/specs/auth.spec.ts:97` |
| `/signup`, xác thực OTP | signup, wrong OTP and email OTP activation | Đăng ký, xử lý OTP sai và kích hoạt email | UI | — | `e2e/specs/auth.spec.ts:113` |
| `/forgot-password`, `/reset-password` | forgot and reset password only for a fresh Gmail alias | Yêu cầu reset, nhập OTP/mật khẩu mới và đăng nhập lại | UI | — | `e2e/specs/auth.spec.ts:139` |
| `/settings`, `/auth/refresh` | broken access token is refreshed; invalid refresh token ends its own session | UI settings vẫn tải sau refresh; phiên riêng kết thúc với refresh token lỗi | Hỗn hợp | — | `e2e/specs/auth.spec.ts:168` |
| `/supplier-catalog` | Supplier opens product catalog and sees the listing | Hiện bảng sản phẩm hoặc trạng thái rỗng | UI | — | `e2e/specs/catalog-admin.spec.ts:44` |
| `/supplier-products/new`, `/supplier-catalog` | Supplier creates an E2E product with a thumbnail | Tạo sản phẩm kèm ảnh và tìm thấy trong catalog | UI | — | `e2e/specs/catalog-admin.spec.ts:51` |
| `/supplier-products/new` | Supplier product form blocks missing required fields without creating | Field bắt buộc không hợp lệ và không gửi POST | UI | — | `e2e/specs/catalog-admin.spec.ts:76` |
| `/supplier-products/:id`, `/supplier-catalog` | Supplier edits the E2E product name and price | Sửa tên/giá và thấy sản phẩm cập nhật | UI | — | `e2e/specs/catalog-admin.spec.ts:90` |
| `/admin/categories`, `/admin-master-data`, `/admin-products`, API `/products` | Admin reads categories, master data and the E2E product; Designer cannot create products | Các trang admin hiển thị dữ liệu; API xác nhận designer không được tạo sản phẩm | Hỗn hợp | — | `e2e/specs/catalog-admin.spec.ts:103` |
| `/admin/ai-knowledge` | Admin AI knowledge page shows the index list or empty state | Heading và danh sách/trạng thái rỗng hiển thị | UI | — | `e2e/specs/catalog-admin.spec.ts:127` |
| API `/chat-contacts`, `/conversations`, `/conversations/:id/messages` | Customer has chat contacts; staff opens conversation, sends API message, and customer reads it | Không có UI; xác nhận liên hệ, tạo conversation, gửi và đọc tin | API-only | `@api-only` | `e2e/specs/chat.spec.ts:69` |
| `/messages`, API `/conversations/:id/messages` | Customer sees the API conversation/message in UI and sends a message read by staff API | Tin API hiện trên UI; gửi tin UI và xác nhận staff đọc được qua API | Hỗn hợp | — | `e2e/specs/chat.spec.ts:89` |
| `/messages` (realtime) | Staff UI message appears on the customer page through realtime without reload | Tin staff gửi hiện ở customer không reload trong thời hạn chờ | UI | — | `e2e/specs/chat.spec.ts:104` |
| `/messages` (video call) | Video call opens call UI with Chromium fake media devices | Mở giao diện cuộc gọi với thiết bị media giả lập | UI | — | `e2e/specs/chat.spec.ts:119` |
| `/contact` | Guest submits a valid contact inquiry and sees success | Gửi inquiry hợp lệ và thấy thông báo thành công | UI | — | `e2e/specs/contact-review-misc.spec.ts:73` |
| `/contact` | Empty and malformed contact forms show validation without calling API | Form rỗng/email sai hiện validation, không gọi API | UI | — | `e2e/specs/contact-review-misc.spec.ts:88` |
| `/staff/inquiries` | Staff sees the newly submitted E2E inquiry | Staff tìm và thấy inquiry E2E | UI | — | `e2e/specs/contact-review-misc.spec.ts:110` |
| `/staff/inquiries` | Staff resolves the E2E inquiry and the UI reflects the status | Resolve inquiry và UI hiện trạng thái Resolved | UI | — | `e2e/specs/contact-review-misc.spec.ts:117` |
| `/customers` | Staff finds the active customer by seed email | Tìm customer seed và thấy email/trạng thái ACTIVE | UI | — | `e2e/specs/contact-review-misc.spec.ts:130` |
| `/staff-apartments` | Staff sees the Bcons Garden seed apartment at 80 m² | Hiện căn hộ Bcons Garden và diện tích | UI | — | `e2e/specs/contact-review-misc.spec.ts:138` |
| `/admin-apartments` | Admin opens the read-only apartment list | Hiện căn hộ seed trong danh sách admin | UI | — | `e2e/specs/contact-review-misc.spec.ts:145` |
| `/homeowner-apartments`, API `/apartments` | Seed customer sees only owned apartments | UI chỉ hiện căn hộ thuộc customer; đối chiếu danh sách API | Hỗn hợp | — | `e2e/specs/contact-review-misc.spec.ts:152` |
| `/reviews` | Staff reviews page shows its empty state or review list | Mong đợi trạng thái rỗng/danh sách; FE gọi route BE chưa có | UI | `@known-bug` | `e2e/specs/contact-review-misc.spec.ts:174` |
| `/settings`, API `PATCH /users/me` | Homeowner +owner1 changes and restores profile name | Đổi tên, reload xác nhận, rồi khôi phục tên cũ | UI | — | `e2e/specs/contact-review-misc.spec.ts:184` |
| `/payments/history` | Staff can open transaction history and sees records or its empty state | Trang lịch sử tải, hiện bảng hoặc trạng thái rỗng | UI | — | `e2e/specs/contract-payment.spec.ts:51` |
| `/homeowner/payments` | Customer sees the seeded project payment page and its no-contract state | Trang thanh toán hiển thị trạng thái chưa có hợp đồng | UI | — | `e2e/specs/contract-payment.spec.ts:62` |
| `/projects/:id/project-contract` | Customer sees the project-contract empty state without creating a contract | Hiện trạng thái chưa có hợp đồng | UI | — | `e2e/specs/contract-payment.spec.ts:68` |
| API `/payment-transactions`, `/payment-milestones/:id/payments` | Forbidden roles cannot read payment transactions or create a milestone payment | Không có UI; xác nhận role bị từ chối | API-only | `@api-only` | `e2e/specs/contract-payment.spec.ts:74` |
| API `POST /projects/:id/contract` | Staff creates a contract after survey confirmation | Chưa thực thi; test skip do cần project DRAFT có căn hộ | API-only (skip) | `@destructive`, `@api-only` | `e2e/specs/contract-payment.spec.ts:86` |
| API `/projects/:id/design-versions` | API returns the seeded LAYOUT_2D version | Không có UI; xác nhận version seed và loại | API-only | `@api-only` | `e2e/specs/design-quotation.spec.ts:76` |
| `/projects/:id/workspace` | Designer sees the seeded version in the workspace | Danh sách version hiển thị version và trạng thái APPROVED | UI | — | `e2e/specs/design-quotation.spec.ts:85` |
| API `POST /design-versions/:id/comments` | Designer comment request on the locked RENDER_3D version is rejected | Không có UI; xác nhận comment bị từ chối | API-only | `@api-only` | `e2e/specs/design-quotation.spec.ts:93` |
| API `POST /design-versions/:id/comments` | Customer comment request on the locked RENDER_3D version is rejected | Không có UI; xác nhận comment bị từ chối | API-only | `@api-only` | `e2e/specs/design-quotation.spec.ts:97` |
| API `GET /design-versions/:id/comments` | Existing layout comments remain readable and resolved | Không có UI; xác nhận comments hiện có đã resolve | API-only | `@api-only` | `e2e/specs/design-quotation.spec.ts:101` |
| API `POST /projects/:id/design-versions` | Invalid DXF uploads return validation errors without adding versions | Không có UI; upload file lỗi và xác nhận version không tăng | API-only | `@api-only` | `e2e/specs/design-quotation.spec.ts:108` |
| API `/design-versions/:id`, `/design-elements/:id/product-options` | API returns three elements and the expected product-option counts | Không có UI; xác nhận 3 element và số option tối thiểu | API-only | `@api-only` | `e2e/specs/design-quotation.spec.ts:144` |
| `/projects/:id/quotation` | Customer sees the accepted quotation state for DEV-DEMO-V4 | UI báo quotation Accepted | UI | — | `e2e/specs/design-quotation.spec.ts:160` |
| API approval/acceptance/revision/upload | Forbidden roles receive 401 or 403 for design and quotation actions | Không có UI; xác nhận 401/403 cho request theo role sai | API-only | `@api-only` | `e2e/specs/design-quotation.spec.ts:166` |
| `/projects/:id/workspace`, API project/version state | Customer approves LAYOUT_2D; project moves to PRODUCT_SELECTION and RENDER_3D is created | Duyệt qua workspace; xác nhận trạng thái project/version qua API | Hỗn hợp | `@destructive` (nhóm) | `e2e/specs/destructive.spec.ts:161` |
| API `/design-versions/:id/edits` | Designer saves active product choices for all three RENDER_3D elements | Không có UI; ghi lựa chọn sản phẩm và xác nhận qua API | API-only | `@destructive` (nhóm), `@api-only` | `e2e/specs/destructive.spec.ts:203` |
| API approval, `/projects/:id/quotation` | Customer approves RENDER_3D; DRAFT quotation has three BOM lines and positive total | Duyệt qua API; UI quotation xác nhận BOM, tổng tiền và DRAFT | Hỗn hợp | `@destructive` (nhóm) | `e2e/specs/destructive.spec.ts:278` |
| API sending, `/projects/:id/quotation` | Staff sends quotation and customer sees SENT status | Gửi qua API; customer UI hiện trạng thái đã gửi | Hỗn hợp | `@destructive` (nhóm), `@acceptance-path` | `e2e/specs/destructive.spec.ts:331` |
| API acceptance/CSV, `/projects/:id/quotation` | Customer accepts quotation and downloads its CSV | Chấp nhận qua API; UI hiện Accepted và CSV tải được | Hỗn hợp | `@destructive` (nhóm), `@acceptance-path` | `e2e/specs/destructive.spec.ts:356` |
| API `POST /quotations/:id/revision-requests`, quotation UI | Customer requests quotation changes instead of accepting | Gửi yêu cầu sửa qua API; UI phản ánh yêu cầu | Hỗn hợp | `@destructive`, `@destructive-alt` (nhánh thay thế) | `e2e/specs/destructive.spec.ts:385` |
| UI tạo project; API đọc/từ chối customer | staff creates one DRAFT project and rejects invalid customers | Project được tạo trong setup UI; test xác nhận DRAFT và API từ chối email không tồn tại | API-only | `@api-only` | `e2e/specs/project-survey.spec.ts:262` |
| `/staff/projects`, `/designer/projects`, `/homeowner/projects`; API project | staff edits project and assigns designer; owner2 cannot view it | Sửa/gán designer và thấy project ở các danh sách; owner2 không thấy project | Hỗn hợp | — | `e2e/specs/project-survey.spec.ts:275` |
| `/homeowner/projects/:id` | homeowner books a site survey through the UI | Đặt lịch khảo sát và thấy trạng thái REQUESTED | UI | — | `e2e/specs/project-survey.spec.ts:296` |
| `/designer/projects/:id` | lead schedules, measures, uploads a real photo and submits through the UI | Chốt lịch, nhập số đo, upload ảnh, nộp khảo sát | UI | — | `e2e/specs/project-survey.spec.ts:322` |
| `/homeowner/projects/:id` | homeowner rejects a submitted survey and sees the reason | Từ chối khảo sát và thấy lý do | UI | — | `e2e/specs/project-survey.spec.ts:350` |
| `/homeowner/projects/:id`, API project | homeowner confirms a submitted survey and sees the created apartment and floor | Thao tác xác nhận UI; dự kiến thấy căn hộ/tầng và đối chiếu API; hiện BE 500 | Hỗn hợp | `@known-bug` | `e2e/specs/project-survey.spec.ts:361` |
| 19 route trong `route-smoke.spec.ts` | Smoke check API-backed routes by role and public route headings | Đăng nhập theo role, mở route, xác nhận URL/heading và không có error boundary | Hỗn hợp | `@known-bug` khi route thất bại (được đánh dấu runtime) | `e2e/specs/route-smoke.spec.ts:37` |

## Tổng hợp

| Loại | Số test |
|---|---:|
| UI | 40 |
| API-only | 14 |
| Hỗn hợp | 11 |
| **Tổng** | **65** |

Test API-only đã được gắn `@api-only` ở tên: `access-control.spec.ts` (BE rejects unauthenticated...), `ai-chat.spec.ts` (Supplier cannot create...), `chat.spec.ts` (Customer has chat contacts...), `contract-payment.spec.ts` (Forbidden roles...; Staff creates a contract... — skip), `design-quotation.spec.ts` (API returns seeded version; 2 comment rejection tests; Existing layout comments; Invalid DXF; API returns three elements; Forbidden roles...), `destructive.spec.ts` (Designer saves active product choices...), và `project-survey.spec.ts` (staff creates one DRAFT...). Tổng cộng 14 case.

### Tổng hợp theo route

Số ở cột **test theo chức năng** là các test tập trung vào màn hình đó; **route smoke** là cùng một test table-driven đi qua từng route. Hai test guard ở trên còn kiểm tra nhiều protected route theo role nên không nhân lặp vào các số bên dưới.

| Route | Test theo chức năng | Route smoke |
|---|---:|---:|
| `/login` | 8 (trong đó 5 role login) | — |
| `/signup` và OTP | 3 | — |
| `/forgot-password`, `/reset-password` | 1 | 1 |
| `/settings` | 2 | — |
| `/supplier-dashboard` | — | 1 |
| `/supplier-catalog` | 3 | 1 |
| `/supplier-products/new` | 2 | 1 (có thể thay bằng `/supplier-products/:id`) |
| `/supplier-application` | — | 1 |
| `/designer-catalog` | — | 1 |
| `/designer/projects` | 1 | 1 |
| `/admin`, `/admin/users`, `/admin/roles` | — | 3 |
| `/admin/categories` | 1 | — |
| `/admin-master-data` | 1 | 1 |
| `/admin-products` | 1 | 1 |
| `/admin/ai-knowledge` | 1 | 1 |
| `/staff/projects`, `/staff/projects/new`, `/homeowner/projects`, `/designer/projects/:id` | 6 test project/khảo sát, trải qua nhiều route | `/staff/projects`: 1 |
| `/staff/inquiries` | 2 | 1 |
| `/contact` | 2 | 1 |
| `/terms`, `/privacy`, `/accept-invitation` | — | mỗi route 1 |
| `/customers` | 1 | — |
| `/staff-apartments`, `/admin-apartments`, `/homeowner-apartments` | mỗi route 1 | — |
| `/reviews` | 1 | — |
| `/messages` | 4 | — |
| `/projects/:id/ai` | 2 | — |
| `/payments/history`, `/homeowner/payments`, `/project-contract?projectId=:id` | mỗi route 1 UI; thêm 1 test API quyền payment | — |
| `/projects/:id/workspace`, `/projects/:id/quotation` | 2 test thường tập trung UI; các test destructive cũng xác nhận quotation | — |
| API design versions/comments/upload/elements/options và quotation actions | 7 test API-only design; thêm destructive API | — |
| `/projects/:id/workspace` (duyệt layout), `/projects/:id/quotation` (BOM, gửi, chấp nhận) | 5 test destructive hỗn hợp | — |

Số test route smoke là một test chạy qua nhiều URL, không phải một test riêng cho từng dòng route. Tổng số test toàn bộ vẫn là 65.

## FE chưa test

- Canvas Konva và thao tác vẽ/chỉnh sửa trực tiếp; preview/render 3D.
- PayOS: tạo link/QR và quét thanh toán.
- Luồng hợp đồng, milestone và thanh toán sau hợp đồng: chưa kiểm chứng đầy đủ; test tạo hợp đồng đang skip vì cần project DRAFT có căn hộ, hiện bị chặn bởi lỗi khảo sát.
- Tính đúng/sai nội dung kết quả AI; test hiện chỉ kiểm tra phản hồi không rỗng và không có lỗi UI.
- Responsive trên các kích thước màn hình.
- Trình duyệt ngoài Chromium.
- Đổi ngôn ngữ và tính nhất quán bản dịch.
- Accessibility (keyboard, screen reader, contrast và audit tự động).
- Các trang demo/workspace dùng dữ liệu giả hoặc `useDemoWorkspace`/`workspaceApi`.
