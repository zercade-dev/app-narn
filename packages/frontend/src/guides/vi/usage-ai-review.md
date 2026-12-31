# Rà soát AI

## Tổng quan

Ngoài các kiểm tra LQA tự động, ứng dụng có thể dùng một mô hình AI để rà soát nội dung của bạn. Có hai tab rà soát AI cộng với một hàng chờ duyệt thủ công. Mọi lượt rà soát AI đều cần kho bảo mật đã mở khóa và một nhà cung cấp AI có thể rà soát (DeepL thì không). Ở **chế độ Đơn giản**, nhà cung cấp được bật khi bạn thiết lập nó; ở **chế độ Nâng cao**, bạn bật ở **Cấu hình chung**.

## Rà soát bản dịch bằng AI

Tab **Rà soát bản dịch bằng AI** cho AI **đánh giá** các bản dịch đã hoàn tất về **độ chính xác, độ trôi chảy, thuật ngữ và sắc thái**.

* Nhấn **Rà soát lần chạy gần nhất** để đánh giá lần chạy dịch đã hoàn tất mới nhất (hoặc bắt đầu một lượt rà soát từ một lần chạy cụ thể ở tab **Hoạt động**).
* Lần lượt xem qua các kết quả bị gắn cờ; mỗi kết luận hiển thị văn bản nguồn, bản dịch, một **điểm số**, và thường có cả một **đề xuất**.
* **Áp dụng** một đề xuất để thay thế bản dịch, hoặc **Áp dụng mọi đề xuất** để áp dụng tất cả trong một lượt. Một cảnh báo sẽ xuất hiện nếu đề xuất đó làm mất thẻ, phần giữ chỗ hoặc ngắt dòng.

## Kiểm tra cảnh báo bằng AI

Bản dịch đúng vẫn có thể bị cảnh báo, ví dụ khi viết một con số bằng chữ. Với **Kiểm tra bằng AI** bên dưới các cảnh báo của một bản dịch, AI cho bạn biết các cảnh báo đó có đúng không.

* **Chỉ văn bản này** kiểm tra một văn bản. **Toàn bộ bản dịch** rà soát mọi bản dịch và kiểm tra luôn tất cả cảnh báo của chúng.
* Chọn mô-đun, và chọn cả mô hình nếu bạn dùng nhà cung cấp AI của riêng mình. Sau đó nhấn **Kiểm tra**. Trước đó không có gì được gửi đi. Lượt kiểm tra dùng nhà cung cấp AI của chính bạn hoặc NARN Freeway và được tính vào giới hạn của nhà cung cấp đó, như mọi lượt rà soát AI.
* Câu trả lời nằm ở tab **Rà soát bản dịch bằng AI**: **Cảnh báo nhầm** hoặc **Cảnh báo đúng**, kèm lý do. Nếu AI tìm thấy lỗi, AI sẽ đề xuất cách sửa. Ngay cả khi không có lỗi, AI vẫn có thể đưa ra một phiên bản không có cảnh báo.
* AI chỉ đưa ra ý kiến. AI không bao giờ tự bỏ qua cảnh báo hay tự sửa văn bản, chính bạn làm việc đó bằng **Bỏ qua** hoặc **Áp dụng đề xuất**.
* Câu trả lời chỉ áp dụng cho văn bản mà AI đã xem. Nếu bạn sửa văn bản, bạn vẫn đọc được câu trả lời cũ.

Chỉ chủ dự án mới thấy nút này, và không có trên điện thoại. Nút không xuất hiện với các lỗi chặn bản dịch và với Pseudo Test. Nếu văn bản có thay đổi chưa lưu, hãy lưu trước.

## Rà soát nguồn bằng AI

Tab **Rà soát nguồn bằng AI** kiểm tra **chính văn bản nguồn** — nó chỉ mang tính báo cáo và không bao giờ thay đổi bản dịch.

1. Chọn các kiểm tra cần chạy: **lỗi chính tả**, **ngữ pháp**, **thuật ngữ**, **độ rõ ràng**, và nội dung **không an toàn**.
2. Chọn **mô-đun** và **mô hình**, và tùy chọn **ngôn ngữ trả lời** cho các phát hiện.
3. Nhấn **Bắt đầu rà soát**. Việc này chạy nền — theo dõi tiến độ ở tab **Hoạt động**.
4. Xem từng phát hiện và **Đồng ý** hoặc **Bỏ qua**; một bản viết lại nguồn được đề xuất có thể được sao chép.

## Duyệt thủ công

Tab **Duyệt thủ công** là một hàng chờ duyệt do con người thực hiện. Các bản dịch được đánh dấu **Cần duyệt** (hoặc **Đã gắn cờ**) xuất hiện ở đây, nơi bạn có thể **Chấp thuận**, **Sửa**, **Gắn cờ**, **Dịch lại**, hoặc yêu cầu một lượt **dịch ngược** về nguồn để làm tài liệu tham khảo. Phím tắt giúp thao tác nhanh hơn: `↑`/`↓` để di chuyển, `a` để chấp thuận, `e` để sửa. Ba chế độ xem chuyển đổi hàng chờ: **Cần duyệt**, **Từ mục mồ côi** (các bản dịch đến từ tab **Mục mồ côi**; chúng cũng được liệt kê trong **Cần duyệt**) và **Đã gắn cờ**.
