# Tab Mục mồ côi

## Tổng quan

Tab **Mục mồ côi** là nơi bạn duyệt các mục đã rơi ra khỏi lần nhập gần nhất. Chúng thường xuất hiện sau một lần nhập lại, khi một hàng bị xóa hoặc văn bản nguồn của nó thay đổi: văn bản đã đổi được nhập thành một mục mới, còn mục cũ chờ ở đây cùng các bản dịch của nó, nên không có công sức nào bị mất.

Mỗi mục mồ côi được ghép với mục mà nhiều khả năng nó đã trở thành, và hàng đợi bên trái nhóm các mục mồ côi theo nội dung đã đổi:

* **Chỉ đổi con số**: chỉ có con số thay đổi, và hàng cho thấy thay đổi đó, ví dụ **25 → 30**. Văn bản chỉ khác về dấu câu, khoảng trắng hoặc chữ hoa chữ thường cũng được liệt kê ở đây.
* **Văn bản đã đổi**: cách diễn đạt đã thay đổi. Mục mồ côi được ghép với mục giống nhất, và hàng cho biết mức độ giống nhau.
* **Không có mục khớp**: không có mục nào đủ giống.
* **Chưa ghép cặp**: chỉ hiện khi có mục mồ côi không ghép được, vì có quá nhiều mục cho một lượt hoặc tính năng so sánh độ giống văn bản không dùng được trên cơ sở dữ liệu này. Hãy tự chọn mục cho chúng, hoặc quay lại sau khi đã xử lý xong các mục khác.

Văn bản tập lệnh máy khách được ghép theo Text Mapping ID trước, và các hàng đó có huy hiệu **cùng khóa**.

Bản thân lần nhập không thay đổi gì ở đây: mọi cặp ghép và mọi bản dịch được đề xuất đều chờ cho đến khi bạn chấp nhận.

## Bạn có thể làm gì

Chọn một mục mồ côi để xem cặp ghép của nó: thay đổi ở văn bản nguồn, mục mà nó đã trở thành, kèm **đổi** để chọn mục khác, và mỗi ngôn ngữ một hàng. Mỗi hàng cho thấy văn bản mà ngôn ngữ đó sẽ có sau khi bạn chấp nhận, được đánh dấu so với bản dịch của mục mồ côi giống như thay đổi ở văn bản nguồn. Màu của huy hiệu ngôn ngữ cho biết điều sẽ xảy ra với bản dịch; di chuột lên huy hiệu để đọc, kèm lý do nếu có:

* **đã thay số** (xanh lá): con số mới được ghi vào bản dịch hiện có, theo đúng cách viết mà bản dịch đó đang dùng.
* **cần AI** (xanh dương): bản dịch cần AI, vì cách diễn đạt đã đổi hoặc việc chỉ thay con số có thể sai, ví dụ vì con số được viết bằng chữ hoặc con số mới cần một dạng số nhiều khác. **Tạo bằng AI** soạn bản nháp cho nó; nếu không có bản nháp, khi chấp nhận bản dịch cũ được chuyển sang nguyên văn và gắn cờ cần duyệt. Trong lúc tạo bản nháp, hàng hiện biểu tượng đang tải, và nếu thất bại thì biểu tượng thông tin cho biết lý do.
* **bản nháp AI** (xanh dương): AI đã soạn nháp bản dịch cập nhật, được đánh dấu so với bản cũ giống các hàng khác. Di chuột lên huy hiệu để xem mô-đun và mô hình nào đã viết. Khi chấp nhận, bản nháp được lưu thành bản dịch AI và, trừ khi tắt **Gửi các bản nháp AI đã chấp nhận sang duyệt thủ công**, được gửi sang **Duyệt thủ công**; bản nháp nào viết lại nhiều hơn hẳn mức mà chỉnh sửa nguồn cần sẽ kèm cảnh báo và vẫn được gửi sang đó dù cài đặt này đã tắt. Nếu bạn sửa nó bằng bút chì, nó được lưu thành bản dịch thủ công của bạn. Hàng bạn đã đánh dấu sẽ hiện bản nháp dù trước đó có màu gì; nút mũi tên cạnh bút chì gác bản nháp lại và quay về đề xuất của chính hàng đó.
* **chuyển sang nguyên văn** (xám): bản dịch được chuyển sang mà không thay đổi.
* **giữ theo lần nhập** (viền): mục mà nó đã trở thành đã có bản dịch riêng, khác với bản này, và bản đó được giữ lại. Di chuột lên văn bản để thấy nó đến từ lần nhập. Nút đồng hồ cạnh bút chì chuyển hàng sang bản dịch của mục mồ côi, được cập nhật theo số mới giống các hàng khác, hoặc để chờ bản nháp AI khi việc thay số có thể sai.
* **cần duyệt** (vàng): không thể chạy AI cho ngôn ngữ này (không có mô-đun AI nào được bật, hoặc mục được đánh dấu là không cần dịch), nên bản dịch của mục mồ côi được chuyển sang nguyên văn và được đánh dấu cần duyệt. Khi chỉ dạng số nhiều là chưa chắc, số mới đã được điền sẵn, bạn chỉ cần sửa câu chữ xung quanh. Biểu tượng thông tin cạnh huy hiệu cho biết vì sao một hàng cần xem lại.
* **đã cập nhật trong lần nhập** (viền): mục mà nó đã trở thành đã có bản dịch được cập nhật.
* **đã sửa**: bạn đã tự sửa văn bản.

Dùng biểu tượng bút chì ở bất kỳ hàng nào để sửa văn bản trước khi chấp nhận, kể cả bản dịch giữ theo lần nhập; `Escape` hủy chỉnh sửa, và nội dung bạn sửa được tính là bản dịch thủ công. Văn bản đã thay số và văn bản chuyển sang nguyên văn giữ thẻ của người đã viết nó: bản dịch thủ công vẫn là thủ công, bản dịch AI vẫn là AI, và bản dịch đã duyệt vẫn là đã duyệt. Nút chuyển cạnh **Bản dịch** hiển thị mỗi thay đổi trên cùng dòng hoặc đặt bản dịch cũ trên một dòng riêng phía trên bản mới; trình duyệt này ghi nhớ lựa chọn của bạn. Khi chưa bật mô-đun AI nào, một ghi chú phía trên các bản dịch cho biết điều đó và dẫn đến **Cấu hình chung**.

* **Chấp nhận** (`Enter`) áp dụng các đề xuất và gỡ mục mồ côi. Danh mục, giọng điệu và các thông tin khác của mục mồ côi được sao chép sang mục mà nó đã trở thành ở những chỗ mục đó còn trống, và văn bản cũ vẫn nằm trong lịch sử phiên bản của mục đó, nơi bạn có thể khôi phục nó.
* **Tạo bằng AI** (`R`) biến các hàng thành danh sách để chọn, các hàng cần AI đã được đánh dấu sẵn. Đánh dấu thêm bất kỳ hàng nào khác có bản dịch cũ để AI làm lại, kể cả hàng đã thay số hay đã sửa, rồi nhấn **Tạo** (`R`) để soạn nháp các hàng đã đánh dấu, hoặc **Hủy** (`Escape`). **Chấp nhận** chờ đến khi bạn xong. Chưa có gì được lưu cho đến khi bạn chấp nhận, và bản nháp bị bỏ khi mục mồ côi hoặc các văn bản dùng để tạo nó thay đổi.
* **Xem sau** (`S`) để mục mồ côi lại sau. `J` và `K`, hoặc các phím mũi tên, di chuyển trong hàng đợi.
* **Xóa mục mồ côi** (`Delete`) xóa vĩnh viễn mục mồ côi cùng các bản dịch của nó, sau khi bạn xác nhận.
* **Chấp nhận mọi thay đổi số** chấp nhận toàn bộ nhóm Chỉ đổi con số cùng lúc. Chú thích của nút cho biết bao nhiêu bản dịch sẽ được thay số, bao nhiêu bản nháp AI sẽ được lưu và bao nhiêu ngôn ngữ được chuyển sang để duyệt.
* **Tạo bản nháp AI** soạn nháp các hàng cần AI và chưa có bản nháp, cho mọi mục mồ côi hoặc chỉ những mục đã đánh dấu.
* **Xóa tất cả mục không khớp** xóa nhóm Không có mục khớp sau khi bạn xác nhận. Các mục mồ côi chưa ghép cặp không bao giờ bị tính vào.
* Đánh dấu các mục mồ côi để dùng **Xóa mục đã chọn**, hoặc **Làm mới** hàng đợi. Các nút ở đầu chỉ hiện biểu tượng: di chuột lên một nút để xem tên.
* **Tùy chọn AI** đặt mô-đun, mô hình và mức độ suy luận cho các bản nháp AI và lượt rà soát bằng AI bắt đầu từ đây. Nút này hiện mô-đun và mô hình đang dùng, và lựa chọn của bạn được lưu cho dự án. Khi bạn chưa chọn, mô-đun AI rẻ nhất sẽ được dùng; NARN Freeway được đưa vào danh sách khi có mô hình miễn phí sẵn sàng, và khi đó nó tự chọn một mô hình cho mỗi lượt chạy. Nút bánh răng có ba cài đặt: **Rà soát bằng AI các bản dịch đã thay số** để AI rà soát các bản dịch đã thay số mỗi khi bạn chấp nhận, **Mặc định ưu tiên văn bản của mục mồ côi** để mỗi hàng giữ theo lần nhập bắt đầu bằng bản dịch của mục mồ côi, và **Gửi các bản nháp AI đã chấp nhận sang duyệt thủ công** để gửi các bản nháp AI bạn chấp nhận sang **Duyệt thủ công**. Cài đặt này bật theo mặc định và được lưu theo từng dự án trong trình duyệt này.

AI giữ cách diễn đạt và giọng điệu của bản dịch hiện có và chỉ thay đổi những gì văn bản nguồn mới đòi hỏi. Bản nháp chạy ở chế độ nền, hiện trong tab **Hoạt động** và xuất hiện trong hàng của nó khi xong. Bản nháp được lưu cùng mục mồ côi nên vẫn còn sau khi tải lại trang, và không có gì được ghi vào mục đích cho đến khi bạn chấp nhận. **Dừng tạo bản nháp** dừng các bản nháp của mục mồ côi đang mở và của các mục mồ côi được tạo cùng với nó (khi đó nút sẽ hiện số lượng), và đưa các hàng về như cũ; khi bản nháp thất bại, một thông báo sẽ cho biết lý do.

## Quy trình

1. Nhập lại tệp CSV nguồn của bạn từ tab **Dữ liệu**. Kết quả nhập cho biết có bao nhiêu mục bị mồ côi, kèm bảng phân loại ngắn, và **Duyệt mục mồ côi** mở tab này. Khi còn mục mồ côi đang chờ, tab Mục mồ côi hiện số lượng của chúng ở thanh bên.
2. Bắt đầu với **Chỉ đổi con số**: kiểm tra một hai cặp ghép, rồi dùng **Chấp nhận mọi thay đổi số**.
3. Duyệt qua **Văn bản đã đổi**: kiểm tra từng mục mồ côi đã được ghép đúng mục chưa, dùng **đổi** nếu chưa đúng, rồi bấm **Tạo bằng AI**, kiểm tra bản nháp và **Chấp nhận**.
4. Trong **Không có mục khớp**, chọn một mục bằng **đổi** khi văn bản vẫn còn ở dạng khác, và gỡ phần còn lại bằng **Xóa tất cả mục không khớp**.
5. Kiểm tra các bản nháp AI đã chấp nhận và các bản dịch được chuyển sang ở trạng thái cần duyệt trong **Duyệt thủ công**, ở mục **Từ mục mồ côi**.

Khi hàng đợi trống, mọi mục đã nhập đều khớp với dự án hiện tại — không có gì bị mồ côi.
