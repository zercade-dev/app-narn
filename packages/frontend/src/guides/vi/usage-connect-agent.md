# Kết nối tác tử

## Tổng quan

Nếu bạn làm việc với một tác tử AI, chẳng hạn Claude Code hoặc Codex, bạn có thể kết nối nó với NARN. Khi đó, tác tử dịch văn bản, quản lý bảng thuật ngữ và tạo dự án cho bạn, còn bạn duyệt kết quả của nó ở đây như thường lệ.

Tác tử làm việc bằng mô hình AI của riêng nó. Các khóa nhà cung cấp trong [kho bảo mật](guide:usage-vault) của bạn không được dùng đến, nên bạn không cần mở khóa kho.

## Kết nối tác tử của bạn

1. Mở **Kết nối tác tử** ở thanh bên rồi bấm **Tạo khóa**.
2. Đặt tên cho khóa, rồi chọn tác tử được phép làm gì, trong những dự án nào và khóa dùng được trong bao lâu.
3. Bấm **Tạo khóa**. NARN chỉ hiện khóa một lần duy nhất.
4. Chọn chương trình của bạn rồi làm theo các bước. Khóa đã được điền sẵn.
5. Hỏi tác tử xem bạn có những dự án nào trên NARN. Cửa sổ sẽ hiện **Đã kết nối** ngay khi yêu cầu đầu tiên đến nơi.

Hãy tạo một khóa cho mỗi chương trình để có thể xóa riêng từng khóa.

## Có thể nhờ tác tử làm gì

Cứ nói theo cách của bạn, ví dụ:

* “Cho tôi xem các dự án của tôi trên NARN và những gì còn phải dịch.”
* “Dịch các văn bản chưa dịch sang tiếng Pháp trong dự án Island Quest của tôi.”
* “Kiểm tra các bản dịch tiếng Đức trong Island Quest và sửa lỗi.”
* “Thêm tên các nhân vật của tôi vào bảng thuật ngữ của Island Quest.”

Với mỗi văn bản, tác tử nhận được bối cảnh bạn đã ghi và các thuật ngữ khớp trong những [bảng thuật ngữ](guide:usage-glossary) đang bật. Bạn điền ở đó càng nhiều thì bản dịch của tác tử càng tốt.

## Tác tử được phép làm gì

Tác tử luôn đọc được. Phần còn lại do bạn quyết định khi tạo khóa:

* **Dịch văn bản** — viết và sửa bản dịch.
* **Sửa bảng thuật ngữ và bối cảnh** — thêm thuật ngữ và ghi lại những điều cần biết về một văn bản.
* **Tạo dự án và nhập văn bản** — kể cả thay đổi cài đặt của dự án.
* **Chấp thuận bản dịch** — đánh dấu bản dịch của người khác là đã duyệt. Văn bản do tác tử viết luôn chờ con người duyệt.

Trong dự án mà người khác chia sẻ với bạn, tác tử của bạn không làm được gì hơn chính bạn.

## Kiểm tra kết quả của tác tử

* **Hoạt động** liệt kê những gì từng tác tử đã lưu, kèm tên khóa của nó. **Hoàn nguyên** đưa văn bản trở lại như trước, trừ những văn bản sau đó đã có người sửa hoặc chấp thuận.
* Mọi thứ tác tử viết đều chờ bạn ở **Duyệt thủ công**.
* Tab [Sao lưu](guide:usage-backup) có một bản sao của dự án từ trước khi tác tử nhập văn bản hoặc thay đổi bảng thuật ngữ, bối cảnh hay cài đặt.

## Gia hạn và xóa khóa

Khóa ngừng hoạt động khi hết thời hạn. **Gia hạn** cho khóa thêm thời gian, và tác tử vẫn dùng tiếp khóa đó. **Xóa** làm khóa ngừng hoạt động ngay lập tức.

## Tác tử của bạn nhìn thấy gì

Tác tử của bạn đọc văn bản của mọi dự án mà khóa của nó truy cập được và gửi chúng đến công ty vận hành mô hình của nó. Trong đó có cả những văn bản do người khác viết trong các dự án được chia sẻ.

<!-- local-only -->

## Trên máy tính của chính bạn

Chỉ những chương trình trên cùng máy tính mới truy cập được phiên bản cục bộ, nên tác tử của bạn cũng phải chạy trên máy đó. Ở đây khóa không có tác dụng bảo vệ, vì mọi chương trình trên máy tính này đều dùng được NARN mà không cần khóa.

<!-- /local-only -->
