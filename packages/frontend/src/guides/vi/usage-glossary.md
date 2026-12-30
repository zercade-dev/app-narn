# Tab Bảng thuật ngữ

## Tổng quan

Tab **Bảng thuật ngữ** giữ cho thuật ngữ luôn nhất quán. Một dự án có thể chứa nhiều bảng thuật ngữ; mỗi bảng là một danh sách thuật ngữ nguồn kèm một bản dịch cho mỗi ngôn ngữ đích. Bảng thuật ngữ được tự động khớp với các mục, và những thuật ngữ khớp được sẽ được gửi cho mô hình trong lúc dịch.

## Bảng thuật ngữ và thuật ngữ

* Tạo một bảng thuật ngữ bằng **Bảng thuật ngữ mới**; đổi tên hoặc xóa sau đó.
* **Bật** hoặc **tắt** một bảng thuật ngữ — một bảng đã tắt sẽ bị bỏ qua khi nhập và khi dịch.
* Thêm thuật ngữ với một **nguồn**, một **bản dịch cho mỗi ngôn ngữ**, và **ghi chú** tùy chọn.
* Đánh dấu một thuật ngữ là **cố định** khi nó phải ra đúng như viết trong bảng thuật ngữ, như tên nhân vật hay thương hiệu — xem *Thuật ngữ cố định* bên dưới.
* Bảng thuật ngữ có hai thẻ: **Thuật ngữ** liệt kê các thuật ngữ, còn **Chỗ khớp** liệt kê các mục chứa chúng, nơi bạn có thể gán bảng thuật ngữ cho các mục hoặc gỡ bỏ.

Một số bảng thuật ngữ là **chỉ đọc** (được quản lý ở cấp chung) và chỉ đóng góp thuật ngữ mà không thể sửa ở đây.

## Thuật ngữ cố định

* Thuật ngữ cố định **không bao giờ được gửi đến công cụ dịch**. NARN thay nó bằng một ký hiệu giữ chỗ trước khi dịch, rồi đặt bản dịch trong bảng thuật ngữ vào chỗ đó, nên tên nhân vật như *Diluc* luôn ra đúng như viết trong bảng thuật ngữ.
* **Chữ hoa và chữ thường có phân biệt.** Chỉ văn bản viết đúng y như thuật ngữ mới được bảo vệ: *Venti* (nhân vật) được bảo vệ, *a venti latte* thì không. Viết toàn chữ hoa được tính là cùng một cách viết: *VENTI* trong tiêu đề cũng được bảo vệ, và bản dịch được viết bằng chữ hoa. Cách viết khác được gửi đến công cụ như một gợi ý thuật ngữ thông thường, có đánh dấu là tên, để nó phân biệt tên với từ thông thường.
* **Công cụ dịch không thể thay đổi từ đó.** Vì không nhìn thấy thuật ngữ, nó không thể biến cách hay làm các từ khác hợp với nó: trong các ngôn ngữ như tiếng Nga, tiếng Hàn hay tiếng Thổ Nhĩ Kỳ, tên cố định luôn ở dạng gốc. Chỉ dùng cố định cho tên và mã phải giữ nguyên.
* Hãy để các tên đồng thời là từ thông thường ở dạng thuật ngữ bình thường, vì tiêu đề và nhãn thường viết hoa chúng (*Gaming Settings*). Trong các bảng thuật ngữ có sẵn, tên nhân vật, tên quốc gia và tên sản phẩm Genshin Impact, Miliastra Sandbox và Miliastra Wonderland (Thiên Tinh Kỳ Vực) đều cố định, trừ Gaming, Amber, Razor, Sucrose, Prune, Traveler và Wanderer.

## Nhập và xuất

Nhập thuật ngữ từ **CSV** hoặc **TBX** — một bản xem trước cho biết bao nhiêu thuật ngữ được thêm, cập nhật, hoặc xung đột trước khi bạn áp dụng. Xuất bảng thuật ngữ trở lại **CSV** hoặc **TBX**.

## Sinh bằng AI

* **Sinh bảng thuật ngữ** quét văn bản nguồn và đề xuất các bảng thuật ngữ gồm những tên riêng và thuật ngữ tùy chỉnh lặp lại. Việc này chạy nền — theo dõi ở tab **Hoạt động** và duyệt các đề xuất trước khi tạo chúng. Bạn có thể truyền các bảng thuật ngữ đã có vào như “đã biết” để mô hình không lặp lại chúng.
* **Sinh bản dịch** điền các bản dịch đích còn thiếu cho những thuật ngữ chưa có.

## DeepL

Nếu bạn dịch bằng DeepL, dùng **Đẩy lên DeepL** để tải các thuật ngữ trong bảng lên. Sau khi sửa một bảng thuật ngữ đã đẩy lên, tab sẽ hiển thị *Cần đẩy lại* — hãy đẩy lại để cập nhật DeepL.

## Kiểm soát theo từng mục

Từ tab Bản dịch, bạn có thể chọn những bảng thuật ngữ nào được **bật** cho một mục riêng lẻ.
