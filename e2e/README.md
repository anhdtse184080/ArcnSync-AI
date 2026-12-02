# FE E2E (Playwright)

## Chạy

1. Đảm bảo BE và PostgreSQL đang chạy tại `http://localhost:3000` và đã seed dữ liệu.
2. Điền `e2e/.env.e2e` (không commit); mẫu biến ở `e2e/.env.e2e.example`.
3. Cài browser một lần: `npx playwright install chromium`.
4. Chạy: `npm run e2e`. Playwright khởi chạy FE ở cổng 5173 với `--strictPort`; không tự khởi động BE/Docker.
5. Chạy test gắn `@manual`: `npm run e2e:manual`; mở báo cáo gần nhất: `npm run e2e:report`.

Test đọc OTP qua IMAP thật; account/alias và dữ liệu do test tạo không được tự dọn. Seed account chỉ dùng để đăng nhập, không sửa/khóa/xóa. `workers=1` để tránh va chạm do BE xoay vòng và thu hồi refresh token.

## Độ phủ

| Route/luồng thật | Spec | Trạng thái / giới hạn |
|---|---|---|
| `/login`, `/signup`, `/verify-otp`, `/forgot-password`, `/reset-password`, `/settings` | `specs/auth.spec.ts` | Đã làm: đăng nhập/validation/remember/logout, alias + OTP/đặt lại mật khẩu, refresh token. Lệch cooldown OTP được ghi `@known-bug`. |
| Protected routes và API role guard | `specs/access-control.spec.ts` | Đã làm: guest redirect, ma trận role-route, API 401/403. |
| `/staff/projects*`, `/designer/projects*`, `/homeowner/projects*` | `specs/project-survey.spec.ts` | Đã làm: tạo/sửa/gán Lead, quyền sở hữu, đặt lịch, đo đạc, ảnh, nộp/từ chối khảo sát. Xác nhận khảo sát `@known-bug` BE 500, expected failure. |
| `/projects/:id/workspace`, `/projects/:id/quotation` | `specs/design-quotation.spec.ts` | Đã làm: version LAYOUT_2D, API từ chối comment trên RENDER_3D khóa (`422 VERSION_LOCKED`), elements/options, quotation Accepted và role-denial. Upload invalid DXF **skip** vì project `QUOTING` bị chặn trước parser. |
| `/projects/:id/ai` | `specs/ai-chat.spec.ts` | Supplier bị chặn; luồng customer ghi `@known-bug`: SSE báo `AI_PROVIDER_ERROR` dù HTTP 200. Không retry OpenAI thật. |
| `/contact`, `/staff/inquiries`, `/customers`, `/staff-apartments`, `/admin-apartments`, `/homeowner-apartments`, `/reviews`, `/profile` | `specs/contact-review-misc.spec.ts` | Đã làm: inquiry, directory/apartment, profile đổi rồi khôi phục. Trang reviews `@known-bug`/expected failure do GET `/project-reviews`. |
| `/supplier-catalog`, `/admin/categories`, `/admin-master-data`, `/admin-products`, `/admin/ai-knowledge` | `specs/catalog-admin.spec.ts` | Đã làm: đọc catalog/admin, tạo/sửa sản phẩm E2E, validation và quyền API. |
| `/payments/history`, `/homeowner/payments`, `/project-contract` | `specs/contract-payment.spec.ts` | GET empty-state pass. ContractDetail/milestone/luồng sau hợp đồng **chưa kiểm chứng**, phụ thuộc bug khảo sát #1; test contract `@destructive` skip vì chưa có project DRAFT đã gắn căn hộ. |
| Các route API-backed còn thiếu theo role và trang công khai | `specs/route-smoke.spec.ts` | Smoke một test dạng bảng: 19 route theo role/public; lượt 02/12/2026 cả 19 route đều tải đúng URL/heading, không có error boundary. |
| `/messages`, `/chat-contacts`, `/conversations/:id/messages` | `specs/chat.spec.ts` | Đã làm API/UI, đọc chéo customer-staff, realtime smoke và video-call dialog với fake media; admin 403 ở access-control. |
| Duyệt layout/render, gửi/chấp nhận báo giá | `specs/destructive.spec.ts` | `@destructive` đã chạy đúng một lần ngày 02/12/2026: layout skip vì đã duyệt; bước chọn sản phẩm, duyệt RENDER_3D, gửi và chấp nhận báo giá pass. Project hiện `QUOTING`, quotation `ACCEPTED`. |
| Nhánh yêu cầu sửa quotation | `specs/destructive.spec.ts` | `@destructive-alt` chưa chạy; cần reset DB trước, không chạy trên trạng thái hiện tại. |
| ContractDetail, milestone và thanh toán sau hợp đồng | `specs/contract-payment.spec.ts` | **Chưa kiểm chứng**: hiện không có contract/milestone; POST tạo hợp đồng từng bị BE từ chối khi project `QUOTING`. Bảng milestone chỉ xuất hiện khi contract `ACTIVE` + `SIGNED`; `/payments/history` cần giao dịch. |
| PayOS tạo link/QR và thanh toán thật | README (mục PayOS) | `@manual`: không chạy tự động; cần contract có milestone `INVOICED`/`OVERDUE` và cấu hình PayOS. |
| `DesignerProjects`, `DesignerProjectDetail`, `StaffDashboard`, `StaffProjectDetail`, `StaffRequestDetail` | Không áp dụng | Loại trừ trang demo dùng `useDemoWorkspace`/`workspaceApi`, không gọi luồng API thật. |
| Khảo sát tạo danh sách phòng bằng MeasurementModal | `specs/project-survey.spec.ts` | Giới hạn FE: modal chưa có nhập phòng; test chỉ xác nhận apartment/floor. |

**Tổng lượt full mặc định ngày 02/12/2026:** 58 tests, 57 passed (gồm 3 expected failures gắn `@known-bug`), 0 unexpected failures, 1 skipped; thời gian 9m48s. `@destructive`/`@manual` bị lọc theo cấu hình.

### Cách chạy theo nhóm

| Nhóm | Lệnh | Ghi chú |
|---|---|---|
| Mặc định (không destructive/manual) | `npm run e2e` | `playwright.config.ts` loại tag `@destructive` và `@manual`. |
| Một spec hoặc một phần | `npx playwright test e2e/specs/<file>.spec.ts --reporter=list` | Có thể thêm `-g "tên test"` hoặc `--last-failed`. |
| Chỉ đọc trạng thái seed trước destructive | `npm run e2e:preflight` | GET project/quotation/contract/milestone/version/comment; không đổi dữ liệu. |
| Manual | `npm run e2e:manual` | Chỉ các bước gắn `@manual`; kiểm tra dịch vụ/thiết bị ngoài trước khi chạy. |
| Destructive acceptance path | `npm run e2e:destructive` | Chỉ chạy một lần trên DB đúng tiền điều kiện; làm đổi trạng thái seed. |
| Destructive revision path | `npm run e2e:destructive:alt` | Nhánh thay thế, cần DB reset; loại trừ acceptance path. |

## PayOS thủ công và tiền đề hợp đồng

- Không chạy trong E2E tự động: `POST /payment-milestones/:id/payments` tạo link/QR PayOS và có thể tạo giao dịch thật. Tiền đề: đăng nhập CUSTOMER sở hữu project; hợp đồng có milestone ở trạng thái `INVOICED` hoặc `OVERDUE`; PayOS credentials đã cấu hình. Milestone chưa phát hành/đã thanh toán trả `422 MILESTONE_NOT_PAYABLE`; PayOS chưa cấu hình/lỗi có thể trả `503`.
- Để hoàn tất thanh toán, người kiểm thử mở `checkoutUrl`/QR trả về, thanh toán trong PayOS sandbox/tài khoản phù hợp; PayOS gửi `POST /payments/webhooks/payos`, rồi FE có thể gọi `GET /payment-transactions/:id` để đối soát khi giao dịch còn `PENDING`. Không dùng luồng này cho test mặc định.
- Hợp đồng là bước trước thiết kế: STAFF tạo contract khi project còn `DRAFT` và đã có căn hộ (`POST /projects/:projectId/contract`), BE tạo contract `DRAFT` và chuyển project sang `CONTRACT_PENDING`; sau khi contract hoạt động, milestone DEPOSIT được thanh toán thì project sang `IN_DESIGN`. DEV-DEMO-V4 được seed thẳng `IN_DESIGN`, nên không dùng project này để test tạo hợp đồng. Hiện chưa thể dựng tiền đề vì xác nhận khảo sát đang gặp bug #1.

## Nhóm destructive

- `npm run e2e` mặc định loại mọi test có tag `@destructive`; `npm run e2e:destructive` chỉ chạy `specs/destructive.spec.ts`. Mỗi bước đọc trạng thái trước; nếu bước đã hoàn tất hoặc thiếu tiền đề, test skip với lý do để có thể tiếp tục từ trạng thái hiện tại.
- **Trước lượt destructive 02/12/2026:** homeowner đã duyệt LAYOUT_2D `06453a27-0717-4de7-a877-5b4660d165a4`; preflight thấy DEV-DEMO-V4 `PRODUCT_SELECTION`, RENDER_3D `8659ae79-7ff9-4294-bdf4-305fa2f312d4` `SUBMITTED`, 3 elements, options BED-0003: 3, SOFA-0003: 3, TABLE-01: 6, và 0 comment OPEN.
- **Các bước còn lại được kiểm chứng qua API, không mở workspace 3D:**
  - b. Designer lưu lựa chọn cho ba elements bằng `POST /design-versions/:renderVersionId/edits`, body gồm `title`, `revisionType: "MINOR"`, `selections: [{ elementId, productId }]`, `chooseAllRemaining: false`. Product phải ACTIVE/cho chọn; ít nhất một selection cần thay đổi để BE không trả `NO_CHANGES`. BE yêu cầu milestone LAYOUT_2D đã thanh toán (`422 PREVIOUS_MILESTONE_UNPAID` nếu chưa).
  - c. Customer duyệt version RENDER_3D đã chọn đủ sản phẩm qua `POST /design-versions/:id/approval`; cần không còn comment OPEN. BE chuyển project sang `QUOTING` và tạo quotation DRAFT trong transaction. UI chỉ mở `/projects/:id/quotation` để xác nhận BOM ba dòng, tổng tiền và trạng thái.
  - d. Staff gửi báo giá qua `POST /quotations/:id/sending`; customer chỉ mở trang quotation để xác nhận trạng thái “Awaiting homeowner”.
  - e. Customer chấp nhận qua `POST /quotations/:id/acceptance`; kiểm tra UI “Accepted” và tải CSV bằng `GET /quotations/:id/file?format=csv`.
- Các bước b–e đổi trạng thái hoặc thêm revision/quotation, không có rollback API; chỉ chạy **một lần** trên DEV-DEMO-V4 đã ở đúng tiền đề. Spec vẫn gắn `@destructive`; lượt tiếp tục trạng thái hiện tại không chạy trong `npm run e2e` mặc định.
- **Kết quả lượt 02/12/2026:** test layout skip đúng vì project đã `PRODUCT_SELECTION` và LAYOUT_2D đã `APPROVED`; các bước chọn sản phẩm, duyệt RENDER_3D (tạo quotation DRAFT với 3 BOM lines), gửi và chấp nhận quotation pass. Project hiện `QUOTING`, quotation `ACCEPTED`; RENDER_3D đã chốt có id `56afa7f2-fecd-4e1b-9643-9ce233bbce57`. Không chạy lại các POST này.
- Bộ test mặc định đã được điều chỉnh theo dữ liệu sau destructive: version LAYOUT_2D `APPROVED`, RENDER_3D đã chốt, quotation `Accepted`; comment mới trên RENDER_3D được kiểm tra là bị BE khóa `422 VERSION_LOCKED`.
- **Hợp đồng — vòng đời dự kiến:** contract được tạo trước thiết kế từ project `DRAFT` đã có căn hộ; `DEPOSIT` thanh toán đưa project `CONTRACT_PENDING → IN_DESIGN`. DEV-DEMO-V4 được seed ở `IN_DESIGN`, do đó không có tiền điều kiện tạo contract trên seed này. Lần thử trước ở `QUOTING` nhận 422 là đúng với tiền điều kiện lifecycle, không phân loại là bug BE.
- **GET trạng thái cuối (02/12/2026):** CUSTOMER, DESIGNER, STAFF đều GET project/quotation thành công; project `QUOTING`, quotation `ACCEPTED`; GET `/projects/:id/contract` trả 404; milestone count = 0; comment OPEN = 0. Version LAYOUT_2D `APPROVED`; RENDER_3D `8659ae79-7ff9-4294-bdf4-305fa2f312d4` `SUPERSEDED`, bản `56afa7f2-fecd-4e1b-9643-9ce233bbce57` `APPROVED`.
- **Chưa kiểm chứng:** ContractDetail với hợp đồng tồn tại, danh sách milestone sau ký, xem/đối soát giao dịch thanh toán. Luồng phụ thuộc bug khảo sát #1 vì chưa thể tạo căn hộ cho project DRAFT mới. Test contract hiện skip với lý do cần project DRAFT có căn hộ; không gửi POST.
- Sau khi sửa bug khảo sát #1, chạy kịch bản: staff tạo project → homeowner đặt lịch khảo sát → designer đo đạc/nộp → homeowner xác nhận tạo căn hộ → staff tạo hợp đồng → kiểm tra milestone → kiểm tra thanh toán. Giao dịch PayOS vẫn thuộc `@manual`.
- **Lượt chốt:** `npm run e2e` chạy 58 tests trong 9m48s: 57 passed (trong đó 3 expected failure `@known-bug`), 1 skipped (invalid DXF do project đã `QUOTING`), 0 unexpected failures. Test auth profile dùng loginApi mới có auth-pacing; option count kiểm tra mức tối thiểu nên không phụ thuộc sản phẩm E2E phát sinh. Không chạy `npm run e2e:destructive` ở lượt chốt.
- Lượt full đã thêm một sản phẩm catalog `E2E-*`, một project/site-survey `E2E-*`, và lượt destructive thêm một revision RENDER_3D cùng quotation ACCEPTED vào DEV-DEMO-V4. Không có contract/milestone E2E. Không thêm comment trên version đã khóa.
- Nhánh `@destructive-alt` yêu cầu sửa báo giá loại trừ với nhánh acceptance. Sau khi reset DB, chạy `npm run e2e:destructive:alt`; wrapper chạy các bước đến trạng thái SENT, bỏ qua `@acceptance-path`, rồi thực hiện revision request. Test nhánh này mặc định skip trong lượt destructive thông thường.
- Reset toàn bộ môi trường E2E trong thư mục BE (`E:\GFA26SE98`): `docker compose down -v`, sau đó `npm run migration:run`, `npm run seed`, `npm run seed:dev`. Lệnh `docker compose down -v` xóa volume DB, đồng nghĩa **xóa cả dữ liệu E2E, thay đổi seed và mọi dữ liệu khác trong DB đó**. Sau reset, chạy global setup lại; homeowner alias sẽ được đăng ký/xác minh OTP lại nếu không còn trong DB.

## Ghi chú vận hành

- `.env.e2e` chứa thông tin xác thực; file được gitignore. Không đưa giá trị bí mật vào log hoặc báo cáo.
- Auth BE giới hạn mặc định 10 yêu cầu/60 giây; test tuần tự, tránh chạy lặp nhanh nếu server trả 429.
- API đổi mật khẩu và login có thể thu hồi phiên cũ; mỗi spec/context đăng nhập riêng, không dùng storageState chung.
- Project/survey spec dùng một project cho mỗi lần chạy spec; các test survey dùng API thật để dựng trạng thái đầu vào. Login mỗi role một lần trong spec và tái sử dụng token.
- FE team editor gán Lead qua `PUT /projects/:id/team`; hàm API `PUT /projects/:id/designer` chưa được UI này dùng.
- UI kết quả khảo sát hiện chưa có điều khiển tạo phòng; luồng E2E kiểm tra tạo apartment/floor và ghi nhận giới hạn phòng ở giai đoạn này.
- Global setup dùng alias cố định `+owner2fixed`; lần đầu đăng ký/xác minh OTP, các lần tiếp theo đăng nhập và truyền session bằng biến môi trường runtime. Spec dùng alias cố định `+inactivefixed`, không xác minh OTP.
- Xác nhận khảo sát: UI gửi `POST /site-surveys/:id/confirmation`; BE trả HTTP 500 do giá trị `bedroom_count` null khi tạo apartment. Chi tiết và bằng chứng: `e2e/BUG-REPORT.md`.
- DXF test từng upload có `scene.rooms` rỗng dù có tường kín và TEXT; nguyên nhân chưa xác định. Xem `e2e/scripts/upload-probe.ts` và `e2e/BUG-REPORT.md`.
