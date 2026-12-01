# Tab Mục mồ côi

## Tổng quan

Tab **Mục mồ côi** là nơi bạn duyệt các mục đã rơi ra khỏi lần nhập gần nhất. Chúng thường xuất hiện sau một lần nhập lại, khi một hàng bị xóa hoặc văn bản nguồn của nó thay đổi: văn bản đã đổi được nhập thành một mục mới, còn mục cũ chờ ở đây cùng các bản dịch của nó, nên không có công sức nào bị mất.

Mỗi mục mồ côi được ghép với mục mà nhiều khả năng nó đã trở thành, và hàng đợi bên trái nhóm các mục mồ côi theo nội dung đã đổi:

* **Chỉ đổi con số**: chỉ có con số thay đổi, và hàng cho thấy thay đổi đó, ví dụ **25 → 30**. Văn bản chỉ khác về dấu câu, khoảng trắng hoặc chữ hoa chữ thường cũng được liệt kê ở đây.
* **Văn bản đã đổi**: cách diễn đạt đã thay đổi. Mục mồ côi được ghép với mục giống nhất, và hàng cho biết mức độ giống nhau.
* **Không có mục khớp**: không có mục nào đủ giống.
* **Chưa ghép cặp**: chỉ hiện khi có mục mồ côi không ghép được, vì có quá nhiều mục cho một lượt hoặc tính năng so sánh độ giống văn bản không dùng được trên cơ sở dữ liệu này. Hãy tự chọn mục cho chúng, hoặc quay lại sau khi đã xử lý xong các mục khác.

Văn bản tập lệnh máy khách được ghép theo Text Mapping ID trước, và các hàng đó có huy hiệu **cùng khóa**. Mỗi hàng cũng cho biết mục mồ côi có bao nhiêu bản dịch.

Bản thân lần nhập không thay đổi gì ở đây: mọi cặp ghép và mọi bản dịch được đề xuất đều chờ cho đến khi bạn chấp nhận.

## Bạn có thể làm gì

Chọn một mục mồ côi để xem cặp ghép của nó: thay đổi ở văn bản nguồn, mục mà nó đã trở thành, kèm **đổi** để chọn mục khác, và mỗi ngôn ngữ một hàng với bản dịch của mục mồ côi, văn bản được đề xuất và điều sẽ xảy ra với nó:

* **đã thay số**: con số mới được ghi vào bản dịch hiện có, theo đúng cách viết mà bản dịch đó đang dùng.
* **lượt AI**: AI cập nhật bản dịch khi bạn chấp nhận. Điều này xảy ra khi cách diễn đạt đã đổi, và khi việc chỉ thay con số có thể sai, ví dụ vì con số được viết bằng chữ hoặc con số mới cần một dạng số nhiều khác.
* **chuyển sang nguyên văn**: bản dịch được chuyển sang mà không thay đổi.
* **giữ theo lần nhập**: mục mà nó đã trở thành đã có bản dịch riêng, khác với bản này, và bản đó được giữ lại. Bạn có thể chuyển hàng sang dùng bản dịch của mục mồ côi thay thế.
* **cần duyệt**: không thể chạy AI cho ngôn ngữ này (không có mô-đun AI nào được bật, hoặc mục được đánh dấu là không cần dịch), nên bản dịch của mục mồ côi được chuyển sang nguyên văn và được đánh dấu cần duyệt.
* **đã cập nhật trong lần nhập**: mục mà nó đã trở thành đã có bản dịch được cập nhật.

Khi văn bản được đề xuất có thể sửa, bạn có thể thay đổi nó trước khi chấp nhận; nội dung bạn sửa được tính là bản dịch thủ công. Văn bản đã thay số và văn bản chuyển sang nguyên văn giữ thẻ của người đã viết nó: bản dịch thủ công vẫn là thủ công, bản dịch AI vẫn là AI, và bản dịch đã duyệt vẫn là đã duyệt.

* **Chấp nhận** (`Enter`) áp dụng các đề xuất và gỡ mục mồ côi. Danh mục, giọng điệu và các thông tin khác của mục mồ côi được sao chép sang mục mà nó đã trở thành ở những chỗ mục đó còn trống, và văn bản cũ vẫn nằm trong lịch sử phiên bản của mục đó, nơi bạn có thể khôi phục nó.
* **Dịch lại tất cả bằng AI** (`R`) gửi mọi ngôn ngữ cho AI thay vào đó.
* **Xem sau** (`S`) để mục mồ côi lại sau. `J` và `K`, hoặc các phím mũi tên, di chuyển trong hàng đợi.
* **Xóa mục mồ côi** (`Delete`) xóa vĩnh viễn mục mồ côi cùng các bản dịch của nó, sau khi bạn xác nhận.
* **Chấp nhận mọi thay đổi số** chấp nhận toàn bộ nhóm Chỉ đổi con số cùng lúc. Dòng bên dưới cho biết bao nhiêu bản dịch sẽ được thay số và bao nhiêu bản được gửi cho AI.
* **Xóa tất cả mục không khớp** xóa nhóm Không có mục khớp sau khi bạn xác nhận. Các mục mồ côi chưa ghép cặp không bao giờ bị tính vào.
* Đánh dấu các mục mồ côi để dùng **Xóa mục đã chọn**, hoặc **Làm mới** hàng đợi.
* **Tùy chọn AI** đặt mô-đun, mô hình và mức độ suy luận cho mọi lượt AI bắt đầu từ đây. Bật **Rà soát bằng AI các bản dịch đã thay số** để AI rà soát các bản dịch đã thay số mỗi khi bạn chấp nhận.

AI giữ cách diễn đạt và giọng điệu của bản dịch hiện có và chỉ thay đổi những gì văn bản nguồn mới đòi hỏi. Nó chạy ở chế độ nền và hiện trong tab **Hoạt động**. Kết quả của nó được đánh dấu cần duyệt, và kết quả nào viết lại nhiều hơn mức cần thiết còn kèm một cảnh báo.

## Quy trình

1. Nhập lại tệp CSV nguồn của bạn từ tab **Dữ liệu**. Kết quả nhập cho biết có bao nhiêu mục bị mồ côi, kèm bảng phân loại ngắn, và **Duyệt mục mồ côi** mở tab này. Khi còn mục mồ côi đang chờ, tab Mục mồ côi hiện số lượng của chúng ở thanh bên.
2. Bắt đầu với **Chỉ đổi con số**: kiểm tra một hai cặp ghép, rồi dùng **Chấp nhận mọi thay đổi số**.
3. Duyệt qua **Văn bản đã đổi**: kiểm tra từng mục mồ côi đã được ghép đúng mục chưa, dùng **đổi** nếu chưa đúng, rồi **Chấp nhận**.
4. Trong **Không có mục khớp**, chọn một mục bằng **đổi** khi văn bản vẫn còn ở dạng khác, và gỡ phần còn lại bằng **Xóa tất cả mục không khớp**.
5. Khi lượt AI xong, lọc tab **Bản dịch** theo **Cần duyệt** để kiểm tra những gì nó đã thay đổi.

Khi hàng đợi trống, mọi mục đã nhập đều khớp với dự án hiện tại — không có gì bị mồ côi.
