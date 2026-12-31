# Kho bảo mật

## Tổng quan

Khóa API của nhà cung cấp không bao giờ được giữ trong tệp cấu hình thô hay biến môi trường. Chúng nằm trong **kho bảo mật** — một kho lưu trữ đã mã hóa phải được mở khóa trước khi bất kỳ lượt dịch hay rà soát AI nào có thể dùng một thông tin xác thực. Bạn mở khóa một lần cho mỗi phiên trình duyệt; thông tin xác thực chỉ được giải mã trong bộ nhớ.

<!-- local-only -->
## Kho mật khẩu (tự lưu trữ)

Trên một bản cài đặt tự lưu trữ, kho bảo mật là một tệp cục bộ đã mã hóa. Lần mở khóa đầu tiên sẽ tạo ra nó: mật khẩu bạn chọn trở thành mật khẩu kho, và mỗi thông tin xác thực bạn lưu sẽ mã hóa lại tệp đó. Mật khẩu phải có ít nhất 12 ký tự và gồm một chữ hoa, một chữ thường, một chữ số và một ký tự đặc biệt. Bản thân mật khẩu không bao giờ được lưu trữ — không có nó, tệp không thể giải mã được. Mở khóa từ **Cấu hình chung**, hoặc từ bất kỳ thẻ *Kho bảo mật đã khóa* nào.
<!-- /local-only -->

## Kho gắn với thiết bị (đám mây)

Trên phiên bản đám mây, kho bảo mật được lưu **đã mã hóa trên máy chủ**, và việc giải mã nó cần hai yếu tố:

- **Mật khẩu** của bạn — không bao giờ được lưu ở bất cứ đâu, kể cả trên máy chủ hay thiết bị.
- Một **khóa thứ hai** — được tạo trong trình duyệt khi bạn thiết lập kho bảo mật ở đó và chỉ được giữ trong trình duyệt ấy.

Khi bạn mở khóa, cả hai yếu tố đi qua kết nối đã mã hóa và được kết hợp ở phía máy chủ để suy ra khóa giải mã **chỉ trong bộ nhớ, chỉ cho phiên của bạn**. Không yếu tố nào, cũng không khóa suy ra được, từng được ghi vào bộ lưu trữ của máy chủ — thứ được lưu chỉ là chính kho bảo mật đã mã hóa. Vì vậy, chỉ riêng dữ liệu lưu trên máy chủ không thể tiết lộ thông tin xác thực của bạn, và chỉ riêng một mật khẩu bị lộ cũng không đủ: việc mở khóa còn cần trình duyệt có khóa thứ hai.

Nếu NARN hiển thị một nút **Tới trang kho bảo mật** thay vì ô nhập mật khẩu, bạn đang dùng kho gắn với thiết bị. Trên trang kho bảo mật, bạn thiết lập và mở khóa kho, thêm, thay đổi và gỡ khóa, và đổi mật khẩu kho bảo mật.

## Đơn giản và Nâng cao

Có hai cách xem các khóa của bạn. Kho bảo mật mở ở chế độ bạn đang dùng trong NARN. Trong kho, bạn có thể chuyển giữa **Đơn giản** và **Nâng cao** bất cứ lúc nào.

- **Đơn giản** hiện một khóa cho mỗi nhà cung cấp. Với Gemini và Groq, bạn còn có thể thêm một khóa miễn phí mà chỉ [NARN Freeway](guide:usage-freeway) dùng. Như vậy là đủ cho hầu hết mọi người.
- **Nâng cao** hiện tất cả khóa của từng nhà cung cấp, kèm tên và dấu của khóa, cùng các thực thể dùng khóa đó. Bạn cần cách xem này nếu muốn có nhiều khóa cho một nhà cung cấp, ví dụ mỗi tài khoản một khóa.

<!-- local-only -->

GitHub Copilot và Generic AI chỉ hiện trong **Nâng cao**.

<!-- /local-only -->

Hãy thêm, thay đổi hoặc gỡ bao nhiêu khóa tùy ý. Sau đó nhập **mật khẩu kho bảo mật** của bạn rồi nhấn **Lưu**. Trước đó, chưa có gì được lưu.

## Thực thể dùng khóa nào

**Default** là khóa mà mọi thực thể của một nhà cung cấp dùng, trừ khi bạn chọn khóa khác cho chúng. Khóa này tên là **Default** cho đến khi bạn đặt tên khác cho nó. Nếu bạn chỉ có một khóa cho một nhà cung cấp, bạn không cần chọn gì.

Bạn chọn khóa của một thực thể trong **Cấu hình chung**, ở trường **Khóa**. Trường này có trong biểu mẫu mở ra khi bạn nhấn **Thêm thực thể**, và sau đó có trong phần cài đặt của thực thể. Nếu khóa chưa có trong kho bảo mật, hãy chọn **Thêm khóa mới**. Để làm việc này, kho bảo mật phải được mở khóa.

Nếu bạn gỡ một khóa mà một thực thể đang dùng, thực thể đó sẽ không có khóa cho đến khi bạn thêm lại khóa của nó hoặc chọn khóa khác. Nó không bao giờ tự chuyển sang **Default**.

Thực thể từ các phiên bản trước vẫn giữ khóa mà chúng đã có. Nếu một thực thể có khóa riêng, hãy chọn khóa đó một lần ở trường **Khóa**, kể cả khi khóa đã được chọn sẵn. Từ đó, thực thể chỉ dùng khóa này. Nếu không, thực thể có thể dùng **Default** ở nơi không lưu khóa riêng của nó, ví dụ trên thiết bị khác. Nếu **Default** bị tính phí, bạn phải trả tiền.

## Tên và dấu của khóa

Bạn có thể đặt tên cho từng khóa, chẳng hạn để phân biệt hai khóa của cùng một nhà cung cấp. Dấu của khóa cho biết khóa là **Gói miễn phí** hay **Bị tính phí**. Bạn chọn dấu khi thêm khóa. Nếu nhà cung cấp không có gói miễn phí, **Bị tính phí** đã được chọn sẵn. Sau này bạn có thể đổi tên và dấu của khóa mà không cần nhập lại khóa. Khóa DeepL không cần đánh dấu: khóa miễn phí kết thúc bằng “:fx”, và NARN dựa vào đó.

[NARN Freeway](guide:usage-freeway) không đụng đến khóa được đánh dấu **Bị tính phí**. OpenRouter là ngoại lệ, vì ở đó Freeway chỉ dùng các mô hình miễn phí, dùng khóa nào cũng không mất phí. Dấu này chỉ ngăn Freeway: nếu bạn chọn chính nhà cung cấp, khóa của nhà cung cấp đó sẽ được dùng, và nếu khóa bị tính phí, bạn phải trả tiền.

Khóa từ các phiên bản trước có thể chưa được đánh dấu. Freeway cũng có thể dùng những khóa này, và nếu khóa đó bị tính phí, bạn phải trả tiền. Vì vậy, hãy đánh dấu mọi khóa.

## Nhiều thiết bị (đám mây)

Trên phiên bản đám mây, mỗi trình duyệt và mỗi thiết bị có kho bảo mật riêng, với mật khẩu riêng. Một khóa chỉ được lưu trên thiết bị nơi bạn đã thêm nó. Trên thiết bị mới, bạn bắt đầu với kho trống và thêm lại các khóa ở đó. Các thực thể và lựa chọn của bạn cho NARN Freeway giống nhau trên mọi thiết bị.

Vì vậy, khóa của một thực thể có thể có trên thiết bị này nhưng không có trên thiết bị khác. Khi đó, trường **Khóa** hiện **Không có trên thiết bị này** hoặc **Chưa thêm**. Trong **Nâng cao**, trang kho bảo mật nêu tên các thực thể thiếu khóa riêng. Hãy nhấn **Thêm khóa** và nhập khóa ở đó.

Nếu bạn gỡ khóa riêng của một thực thể trên một thiết bị, thực thể đó cũng không có khóa trên các thiết bị khác của bạn, trừ khi khóa được lưu ở đó. Nó không còn dùng **Default** ở đó nữa, kể cả khi trước đây có dùng.

Nếu thiếu khóa của NARN Freeway, Freeway bỏ qua nhà cung cấp đó trên thiết bị này. Trang kho bảo mật cho bạn biết và hiện **Thêm khóa miễn phí**. Ở **Tự động**, Freeway cũng bỏ qua nhà cung cấp nếu bạn đã chọn một khóa cho thực thể mặc định và khóa đó bị thiếu trên thiết bị này.

Nếu bạn quên mật khẩu của một thiết bị, hoặc trình duyệt của thiết bị đó mất khóa thứ hai, bạn có thể bắt đầu lại từ đầu trên thiết bị đó:

- Tất cả khóa đã lưu cho thiết bị đó bị xóa, và bạn chọn mật khẩu kho bảo mật mới.
- Khóa và mật khẩu trên các thiết bị khác của bạn vẫn còn.
- Dự án và thực thể của bạn vẫn còn.
- Thực thể từ các phiên bản trước từng có khóa riêng có thể dùng **Default** kể từ đó. Hãy kiểm tra trường **Khóa** của chúng trước khi dịch. Nếu **Default** bị tính phí, bạn phải trả tiền.

Nút **Xóa tất cả khóa** trên trang kho bảo mật thì khác: nút này xóa khóa của bạn trên mọi thiết bị.

## Điều cần biết

- Không ai có thể khôi phục mật khẩu kho bảo mật đã mất. Bạn phải thiết lập lại kho và thêm lại các khóa. Trên phiên bản đám mây, điều này chỉ áp dụng cho thiết bị mà bạn mất mật khẩu.
- Mọi thứ ứng dụng ghi log đều đi qua việc ẩn thông tin nhạy cảm, nên giá trị thông tin xác thực không bao giờ xuất hiện trong log.
