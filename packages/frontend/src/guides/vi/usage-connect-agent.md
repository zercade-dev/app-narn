# Kết nối tác tử

## Tổng quan

Nếu bạn làm việc với một tác tử AI, chẳng hạn Claude Code hoặc Codex, bạn có thể kết nối nó với NARN. Khi đó, tác tử nhập và dịch văn bản, quản lý bảng thuật ngữ và tạo dự án cho bạn, còn bạn duyệt kết quả của nó như thường lệ.

Tác tử làm việc bằng mô hình AI của riêng nó. Các khóa nhà cung cấp trong [kho bảo mật](guide:usage-vault) của bạn không được dùng đến, nên bạn không cần mở khóa kho.

Ai dịch là do bạn quyết định. Tác tử có thể dịch, hoặc bạn tự dịch trong NARN còn tác tử chỉ cập nhật văn bản nguồn. Cả hai cách đều đúng, hãy xem phần **Hai cách dịch** bên dưới.

Tác tử của bạn làm việc trong phiên bản cục bộ của NARN, trên máy tính của chính bạn. Nếu dự án của bạn nằm trong phiên bản web, phiên bản cục bộ giữ bản sao của chúng và đồng bộ hai bên, nên mọi người vẫn làm việc tiếp được trong phiên bản web.

## Kết nối tác tử của bạn

Tác tử có thể làm giúp bạn hầu hết các bước dưới đây. Hãy nói với nó:

“Đọc https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md và thiết lập NARN cho tôi theo từng bước.”

Tác tử cài NARN, tự kết nối và cho bạn biết bạn phải tự làm gì. Nếu bạn muốn tự làm tất cả, hãy làm theo các bước sau:

1. Cài NARN trên máy tính nơi tác tử của bạn chạy. Cách làm có trong hướng dẫn [Sử dụng Docker](guide:usage-docker).
2. Mở NARN đó rồi chọn **Kết nối tác tử** ở thanh bên.
3. Trong phần **Thiết lập tác tử của bạn**, chọn chương trình của bạn rồi làm theo các bước. Không cần khóa.
4. Hỏi tác tử xem bạn có những dự án nào trên NARN.

## Dự án từ phiên bản web

1. Trong phiên bản web, mở **Kết nối tác tử** rồi nhấn **Tạo khóa**.
2. Đặt tên cho khóa, rồi chọn khóa cho phép làm gì, trong những dự án nào và dùng được trong bao lâu.
3. Nhấn **Tạo khóa** rồi chép liên kết. NARN chỉ hiện liên kết một lần duy nhất.
4. Trong NARN trên máy tính của bạn, mở **Kết nối tác tử**, dán liên kết vào phần **Dự án từ phiên bản web** rồi nhấn **Kết nối**.

Giờ thì tác tử của bạn cũng thấy các dự án này, và nhận được bản sao của một dự án ngay khi bắt đầu làm việc với nó. Bạn cũng có thể tự lấy bằng nút **Lấy bản sao**.

Hãy tạo một khóa cho mỗi máy tính để có thể xóa riêng từng khóa.

## Khóa cho phép làm gì

Khóa luôn cho phép đọc. Phần còn lại do bạn quyết định khi tạo khóa:

* **Dịch văn bản**: viết và sửa bản dịch.
* **Sửa bảng thuật ngữ và bối cảnh**: thêm thuật ngữ và ghi lại những điều cần biết về một văn bản.
* **Tạo dự án và nhập văn bản**: kể cả thay đổi cài đặt của dự án.
* **Chấp thuận bản dịch**: dành cho những văn bản bạn duyệt trên máy tính của mình. Các công cụ của NARN không bao giờ cho phép tác tử chấp thuận văn bản do tác tử viết.

Trong dự án mà người khác chia sẻ với bạn, khóa không cho phép làm gì hơn những việc chính bạn làm được ở đó.

Khóa ngừng hoạt động khi hết thời hạn. **Gia hạn** cho khóa thêm thời gian, và bạn không phải đổi gì trên máy tính của mình. **Xóa** làm khóa ngừng hoạt động ngay lập tức.

## Luôn đồng bộ

* Bản dịch từ máy tính của bạn có mặt trong phiên bản web chỉ sau vài giây. NARN cũng nhận về những gì người khác đã sửa ở đó.
* Trong bản sao, bạn sửa được bản dịch. Bảng thuật ngữ, bối cảnh và cài đặt chỉ sửa được trong phiên bản web. Tác tử có thể làm việc đó giúp bạn nếu khóa cho phép.
* Khi không có kết nối internet, bạn vẫn có thể tiếp tục làm việc. NARN sẽ gửi mọi thứ ngay khi có thể.
* Với **Ngừng đồng bộ**, bạn có thể xóa bản sao hoặc giữ lại làm một dự án riêng.

## Khi người khác sửa cùng một văn bản

Có thể có người sửa một bản dịch trong phiên bản web đúng lúc bạn hoặc tác tử của bạn sửa nó trên máy tính của bạn. Không bản nào bị mất: NARN tạm thời dùng bản trong phiên bản web, còn bản của bạn được giữ lại bên cạnh dưới dạng xung đột.

* Dòng phía trên dự án cho biết có bao nhiêu xung đột. Hãy nhấn vào số đó để xem cả hai bản, ai đã sửa bản trong phiên bản web và sửa lúc nào. Sau đó chọn bản bạn muốn giữ.
* Tác tử cũng có thể giúp bạn việc này. Nó cho bạn xem các xung đột và làm theo quyết định của bạn.

## Hai cách dịch

Cách nào cũng được. Hãy chọn cách phù hợp với bạn, hoặc dùng cả hai, ví dụ cho các ngôn ngữ khác nhau.

### Tác tử của bạn dịch

Hãy nhờ nó dịch. Nó dùng mô hình AI của riêng nó, bối cảnh bạn đã ghi và các bảng thuật ngữ của bạn, còn bạn duyệt kết quả.

### Bạn dịch trong NARN

Tác tử chỉ cập nhật văn bản nguồn. Hãy nhờ nó nhập các văn bản mới và đã thay đổi, rồi bạn tự dịch:

* **Bằng nhà cung cấp bạn đã thiết lập**: mở **Bản dịch**, chọn các văn bản rồi nhấn **Dịch mục đã chọn**. Trong dự án mới, NARN Freeway dịch bằng các khóa gói miễn phí của bạn. Để dùng nhà cung cấp khác, hãy nhấn **Thay đổi** trong cửa sổ vừa mở. Ở chế độ **Nâng cao**, bạn chọn nhà cung cấp trong tab [Điều phối](guide:usage-routing). Tác tử không dùng được các nhà cung cấp này, nên bạn phải tự bắt đầu việc dịch.
* **Cùng với người khác**: [chia sẻ dự án](guide:usage-share-project) trong phiên bản web và chọn những ngôn ngữ mà mỗi người được phép sửa.
* **Thủ công**: mở **Bản dịch**, nhấn vào một ô, gõ văn bản rồi lưu lại.

Khi dịch xong, hãy báo cho tác tử. Nó lấy các bản dịch, kiểm tra lại nếu bạn muốn, rồi lưu thành tệp cho trò chơi.

Nếu dự án nằm trong phiên bản web, bạn cũng có thể dịch ở đó. Để nhập văn bản, khóa của tác tử phải cho phép **Tạo dự án và nhập văn bản**.

## Có thể nhờ tác tử làm gì

Cứ nói theo cách của bạn, ví dụ:

* “Cho tôi xem các dự án của tôi trên NARN và những gì còn phải dịch.”
* “Dịch các văn bản chưa dịch sang tiếng Pháp trong dự án Island Quest của tôi.”
* “Nhập texts.csv vào Island Quest. Tôi sẽ tự dịch các văn bản mới.”
* “Kiểm tra các bản dịch tiếng Đức trong Island Quest và sửa lỗi.”
* “Thêm tên các nhân vật của tôi vào bảng thuật ngữ của Island Quest.”
* “Trong Island Quest có xung đột nào không? Cho tôi xem cả hai bản.”

Với mỗi văn bản, tác tử nhận được bối cảnh bạn đã ghi và các thuật ngữ khớp trong những [bảng thuật ngữ](guide:usage-glossary) đang bật. Bạn điền ở đó càng nhiều thì bản dịch của tác tử càng tốt.

## Kiểm tra kết quả của tác tử

* **Hoạt động** liệt kê những gì từng tác tử đã làm. **Hoàn nguyên** đưa văn bản trở lại như trước và hủy những chấp thuận của tác tử, trừ những văn bản sau đó đã có người sửa hoặc chấp thuận.
* Mọi thứ tác tử viết đều chờ bạn ở **Duyệt thủ công**, trên máy tính của bạn và trong phiên bản web. Nếu không thấy tab đó, trước tiên hãy chuyển sang **Nâng cao**.
* Trong phiên bản web, biểu tượng chuông cho bạn biết khi tác tử của bạn đã đồng bộ một dự án và khi có người lấy bản sao của một dự án bằng khóa của bạn.
* Trước khi tác tử nhập văn bản hoặc thay đổi bảng thuật ngữ, bối cảnh hay cài đặt, NARN tạo một [bản sao lưu](guide:usage-backup). Bản sao lưu của dự án từ phiên bản web nằm ngay trong phiên bản web.

## Chia sẻ dự án chỉ có trên máy tính của bạn

Người khác chỉ mở được các dự án trong phiên bản web. Vì vậy, trước tiên bạn cần đưa dự án của mình lên đó:

1. Trên máy tính của bạn, mở tab **Sao lưu** của dự án, nhấn **Tạo bản sao lưu** rồi tải tệp xuống. NARN sẽ hỏi mật khẩu [kho bảo mật](guide:usage-vault) của bạn. Nếu chưa có mật khẩu, hãy đặt một mật khẩu.
2. Trong phiên bản web, mở tab **Sao lưu**, chọn tệp đó ở phần **Khôi phục từ bản sao lưu** rồi nhấn **Khôi phục**. Nếu không thấy phần đó, trước tiên hãy chuyển sang **Nâng cao**. Ở đó bạn có thể [chia sẻ dự án](guide:usage-share-project).
3. Trên máy tính của bạn, nhấn **Lấy bản sao** ở trang **Kết nối tác tử** để có bản sao của dự án.

Từ đó trở đi, hãy làm việc trong bản sao. Bên cạnh tên của bản sao có hình đám mây nhỏ. Dự án cũ vẫn còn trên máy tính của bạn với cùng tên. Hãy xóa nó nếu bạn không cần nữa.

## Tác tử của bạn nhìn thấy gì

Tác tử của bạn có thể đọc văn bản của mọi dự án trong NARN trên máy tính của bạn và của những dự án mà khóa của bạn mở được trong phiên bản web. Nó gửi những gì đọc được đến công ty vận hành mô hình của nó. Trong đó có cả những văn bản do người khác viết trong các dự án được chia sẻ. Nếu một văn bản bị xung đột, nó cũng biết ai đã sửa văn bản đó trong phiên bản web và sửa khi nào.
