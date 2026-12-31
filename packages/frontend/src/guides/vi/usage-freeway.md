# NARN Freeway

## Tổng quan

**NARN Freeway** là một kho dùng chung gồm các mô hình AI ở gói miễn phí mà ứng dụng tự động điều phối công việc tới — không cần thẻ tín dụng. Khóa nhà cung cấp vẫn do bạn cung cấp; thứ Freeway thêm vào là phần sổ sách. Nó theo dõi mỗi nhà cung cấp còn bao nhiêu hạn mức miễn phí, chọn mô hình cho từng lô, và chuyển sang mô hình khác khi một mô hình bị giới hạn tần suất hoặc đã hết phần trong ngày.

Trỏ điều phối tới Freeway và bạn sẽ không bao giờ phải chọn mô hình nữa: công việc qua Freeway không có thiết lập mô hình lẫn mức độ suy luận, bởi lựa chọn được đưa ra theo từng lô, từng ngôn ngữ, trong số những gì kho có thể phục vụ ngay lúc đó.

## Cách bật

Một dự án mới tinh chưa có quy tắc điều phối sẽ hiện nút **Để NARN Freeway xử lý mọi thứ** ở tab [Điều phối](guide:usage-routing) — một cú nhấn tạo ra quy tắc bao trùm trỏ tới kho miễn phí. Dù không nhấn nút đó, một dự án hoàn toàn không có quy tắc vẫn được dịch qua Freeway cho đến khi bạn chọn nhà cung cấp.

Ngoài ra, hãy chọn **NARN Freeway** như bất kỳ nhà cung cấp nào khác: ở bộ chọn đơn giản của tab Điều phối để gửi cả dự án tới đó, hoặc làm mô-đun của một quy tắc riêng trong **Nâng cao** để dùng nó cho vài ngôn ngữ và nhà cung cấp trả phí cho những ngôn ngữ còn lại.

Trước tiên cần hai thứ: ít nhất một nhà cung cấp miễn phí có khóa mà Freeway được phép dùng trong [kho bảo mật](guide:usage-vault), và kho đang mở khóa — khi kho còn khóa, mọi nhà cung cấp Freeway đều hiện ra như chưa có khóa.

## Nó dùng những nhà cung cấp nào

Freeway dựa vào gói miễn phí của những nhà cung cấp bạn đã cấu hình sẵn thành mô-đun. Hiện nó biết cách dùng:

* **Gemini** — hạn mức miễn phí lớn nhất, và là nguồn của phần lớn các mô hình mạnh nhất trong kho.
* **Groq** — nhanh, với số lượt yêu cầu mỗi ngày rộng rãi.
* **OpenRouter** — các mô hình miễn phí mà nó lưu trữ.
* **DeepL** — hạn mức ký tự hằng tháng của gói miễn phí, cho dịch máy cổ điển.

<!-- local-only -->

* **GitHub Copilot** — nếu bạn có gói đăng ký Copilot.

<!-- /local-only -->

Nhà cung cấp mà bạn chưa nhập khóa thì đơn giản là bị bỏ qua. Thêm một khóa nữa sẽ mở rộng kho và giảm khả năng một lần chạy phải chờ.

## Tránh phát sinh phí

Freeway dùng gói miễn phí của các nhà cung cấp, nhưng khóa của bạn quyết định bạn có phải trả tiền hay không. Khóa Gemini từ dự án Google Cloud đã bật tính năng thanh toán sẽ bị tính phí, và khóa Groq từ tài khoản có gói trả phí cũng vậy. Với DeepL, chỉ những khóa kết thúc bằng “:fx” mới miễn phí.

Cách an toàn nhất là một khóa miễn phí mà chỉ Freeway dùng. Bạn có thể thêm một khóa cho Gemini và một khóa cho Groq:

1. Mở [kho bảo mật](guide:usage-vault) rồi chọn **Đơn giản**.
2. Ở mục **Khóa cho NARN Freeway**, nhấn **Thêm khóa miễn phí**.
3. Dán khóa rồi nhấn **Thêm**. Sau đó nhập **mật khẩu kho bảo mật** của bạn và nhấn **Lưu**.

Từ đó, Freeway chỉ dùng khóa này cho nhà cung cấp ấy. Hãy chắc chắn rằng khóa thật sự miễn phí: NARN luôn đánh dấu khóa này là **Gói miễn phí** và không thể kiểm tra điều đó.

* Nếu bạn đã chọn một thực thể cho nhà cung cấp này trong bảng **NARN Freeway**, Freeway vẫn tiếp tục dùng thực thể đó. Hãy chọn **Tự động** ở đó trước khi thêm khóa. Cho đến khi khóa mới được lưu, Freeway có thể dùng khóa **Default** của bạn. Nếu khóa đó bị tính phí, hãy đánh dấu khóa là **Bị tính phí** trước, nếu không bạn phải trả tiền.
* Nếu NARN báo rằng Freeway chưa dùng khóa, hãy nhấn **Thử lại**. Nếu thông báo không còn nữa, hãy chọn thực thể **NARN Freeway** cho nhà cung cấp trong bảng **NARN Freeway**. Nếu không có ở đó, hãy thêm lại khóa. Cho đến khi thành công, Freeway có thể dùng một khóa khác của bạn, và nếu khóa đó bị tính phí nhưng chưa được đánh dấu, bạn phải trả tiền.
* Hãy đánh dấu cả các khóa khác của bạn là **Gói miễn phí** hoặc **Bị tính phí**. Freeway không đụng đến khóa bị tính phí, nhưng có thể dùng khóa chưa được đánh dấu. OpenRouter là ngoại lệ, vì ở đó Freeway chỉ dùng các mô hình miễn phí, dùng khóa nào cũng không mất phí.

Trong **Nâng cao**, bạn cũng có thể chọn một thực thể cho Freeway. Trong **Cấu hình chung**, nhấn **Thêm thực thể** ở nhà cung cấp, chọn khóa miễn phí ở trường **Khóa**, rồi chọn thực thể này ở menu thả xuống của nhà cung cấp trong bảng **NARN Freeway**. Từ đó, Freeway chỉ dùng thực thể này. Nếu khóa của thực thể đó bị thiếu hoặc bị từ chối, Freeway bỏ qua nhà cung cấp đó, và bảng cho bạn biết lý do.

Nếu bạn gỡ khóa của NARN Freeway, nhà cung cấp trở lại **Tự động** trên mọi thiết bị của bạn. Khi đó Freeway có thể dùng một khóa khác của bạn không được đánh dấu **Bị tính phí**, thường là **Default**. Nếu khóa đó chưa được đánh dấu nhưng bị tính phí, bạn phải trả tiền, vì vậy hãy đánh dấu các khóa của bạn trước. Nếu bạn không muốn Freeway dùng nhà cung cấp này nữa, hãy chọn **Đã tắt** trong bảng.

## Theo dõi kho

Bảng **NARN Freeway** trên màn hình cấu hình cho bạn thấy cả kho trong một cái nhìn: khóa của từng nhà cung cấp, và với mỗi mô hình là **Trạng thái**, hạn mức **Còn lại**, **Đặt lại tiếp theo**, cùng ba điểm số từ 0 đến 100 — chất lượng **Bản dịch**, **Tốc độ** và **Tổng thể** — rồi đến **Tỷ lệ đạt** gần đây theo từng ngôn ngữ. Mô hình quá chậm cho công việc theo lô sẽ hiện **Quá chậm** thay cho điểm tốc độ, còn **Chưa đo** nghĩa là NARN chưa có dữ liệu về nó.

Có hai thiết lập nằm phía trên danh sách nhà cung cấp. **Ưu tiên** chọn cách kho cân bằng giữa chất lượng và tốc độ: **Chất lượng** ưu tiên chất lượng bản dịch và chỉ dùng tốc độ để phân định khi bằng nhau, **Cân bằng** (mặc định) tránh các mô hình chậm khi có mô hình nhanh hơn mà vẫn tốt, còn **Tốc độ** ưu tiên các mô hình nhanh hơn nhưng vẫn bảo vệ chất lượng bản dịch. **Luôn tiếp tục với mô hình chất lượng thấp hơn** quyết định điều xảy ra khi chỉ còn các mô hình yếu hơn — xem bên dưới.

Hàng của mỗi nhà cung cấp hiện tên khóa mà Freeway dùng, và cho biết khóa đó là **Gói miễn phí** hay **Bị tính phí**. **Default** là khóa của mọi thực thể không có khóa khác. Freeway cũng dùng khóa chưa được đánh dấu, nên hàng đó sẽ hỏi bạn khóa thuộc loại nào. **Mở kho bảo mật** đưa bạn đến khóa đó.

Mỗi nhà cung cấp còn có một menu thả xuống bên cạnh để kiểm soát cách Freeway dùng nó. Nếu bạn chọn một thực thể, Freeway chỉ dùng thực thể đó, không dùng thực thể nào khác. **Tự động** dùng thực thể mặc định của nhà cung cấp trước, rồi đến các thực thể dùng khóa **Default**, và không bao giờ dùng thực thể khác có khóa riêng. Nếu bạn đã chọn một khóa cho thực thể mặc định và khóa đó bị thiếu, Freeway bỏ qua nhà cung cấp cho đến khi bạn thêm khóa. Nếu bạn đã thêm một khóa chỉ dành cho Freeway, thực thể **NARN Freeway** được chọn ở đây. **Đã tắt** đưa nhà cung cấp đó ra khỏi kho mô hình hoàn toàn — mà không tắt mô-đun ở bất kỳ nơi nào khác. Menu thả xuống chỉ chi phối các lựa chọn tự động của kho và là thiết lập của riêng tài khoản bạn: một quy tắc điều phối trỏ thẳng tới nhà cung cấp đó vẫn tiếp tục dùng nó, còn những người khác cùng làm việc trong dự án của bạn bằng điều phối riêng của họ thì theo thiết lập Freeway của chính họ. Một lần chạy dịch hoặc rà soát AI đang diễn ra sẽ rời khỏi nhà cung cấp vừa bị tắt ngay từ lô tiếp theo; các lần chạy khác đã bắt đầu trước đó thì có thể hoàn tất bằng chính mô hình mà chúng đã khởi đầu. Chuyển một nhà cung cấp đã tắt trở lại Tự động (hoặc một thực thể có tên) sẽ tiếp tục đúng chỗ nó dừng lại.

Ở **chế độ Đơn giản** không có bảng này. Ở đó, thẻ **Nhà cung cấp dịch** trong tab **Cấu hình** cho biết Freeway dùng những nhà cung cấp nào, và vì sao Freeway không thể dùng một khóa.

Trạng thái của một mô hình là một trong số:

* **Sẵn sàng** — dùng được ngay.
* **Đang hạ nhiệt** — bị giới hạn tần suất trong chốc lát; nó tự quay lại.
* **Hết cho hôm nay** — hạn mức trong ngày đã dùng hết, và bảng cho biết khi nào đặt lại.
* **Mô-đun đang tắt** — khóa đã lưu nhưng mô-đun bị tắt. Bảng sẽ mời bạn bật nó.
* **Đã tắt cho Freeway** — bạn đã tắt nhà cung cấp này cho kho từ menu thả xuống của nó; phần còn lại của mô-đun không bị ảnh hưởng.
* **Không có khóa** — ở đây không có khóa nào mà Freeway có thể dùng.
* **Thông tin xác thực không hợp lệ** — khóa bị từ chối. Hãy thay khóa hoặc nhấn **Thử lại**.
* **Bị bỏ qua** — Freeway không thể dùng khóa của nhà cung cấp này. Lý do nằm ở hàng của nhà cung cấp.

## Khi hạn mức miễn phí cạn

Một lần chạy làm cạn kho sẽ không thất bại. Nó chuyển sang **Đang chờ hạn mức miễn phí**, giữ lại những cặp chưa làm, và tự tiếp tục ngay khi hạn mức của một nhà cung cấp được đặt lại — bạn có thể để đó rồi quay lại sau.

Nếu không muốn chờ, hãy mở lần chạy đó ở tab [Hoạt động](guide:usage-activity) và dùng **Tiếp tục ngay với…** để hoàn tất các cặp còn lại bằng một nhà cung cấp trả phí, hoặc **Thử lại kho miễn phí** để thử lại kho ngay lập tức.

## Khi chỉ còn các mô hình yếu hơn

Một số văn bản cần mô hình mạnh hơn những mô hình vẫn còn miễn phí. Khi các mô hình còn lại thấp hơn chất lượng mà một lần chạy cần, lần chạy đó sẽ **tạm dừng** và thẻ của nó trong tab [Hoạt động](guide:usage-activity) cho biết điều này, nêu tên mô hình tốt nhất còn lại và, khi biết được, khoảng khi nào các mô hình tốt hơn sẽ rảnh. Bạn có thể tiếp tục chờ, **Hủy lần chạy**, hoặc chọn **Tiếp tục…** để hoàn tất bằng các mô hình chất lượng thấp hơn; lựa chọn này áp dụng cho phần còn lại của lần chạy đó, và các chuỗi do nó tạo ra được đánh dấu để bạn tìm và xem lại sau. Bật **Luôn tiếp tục với mô hình chất lượng thấp hơn** trong bảng Freeway để bỏ qua bước tạm dừng — các lần chạy khi đó hoàn tất mà không hỏi, và những chuỗi đó vẫn được đánh dấu.

## Bậc chất lượng, và chỉ nâng cấp phần thật sự cần

Các mô hình miễn phí không giỏi như nhau, nên mỗi mô hình mang một **bậc chất lượng** từ 1 đến 4, với 4 là mạnh nhất. Mỗi bản dịch đều ghi lại bậc của mô hình đã tạo ra nó, và điều đó biến "dịch hết miễn phí" thành một lượt đầu dùng được:

1. Bắt đầu dịch bằng Freeway với các khóa gói miễn phí đã chọn.
2. Ở tab **Bản dịch**, lọc theo **Dưới bậc** để xem phần nào do mô hình yếu hơn đảm nhận.
3. Chọn những mục đó rồi dùng **Dịch lại dưới bậc** để làm lại đúng phần ấy với một nhà cung cấp tốt hơn.

Nhờ đó, việc dịch lại có trả phí chỉ áp dụng cho những mục cần thiết.

## Freeway còn dùng được ở đâu

Freeway không chỉ dành cho dịch thuật. Nó cũng có sẵn làm mô-đun cho **rà soát AI**, **rà soát nguồn**, cùng việc tạo **bảng thuật ngữ** và **danh mục** — ở mỗi trường hợp nó tự chọn mô hình miễn phí phù hợp nhất cho công việc và ẩn đi thiết lập mô hình lẫn mức độ suy luận, vì chẳng còn gì để chọn. Nếu Freeway bỏ qua khóa cần cho việc đó, hộp thoại sẽ cho bạn biết lý do. Xem [Rà soát AI](guide:usage-ai-review), [Bảng thuật ngữ](guide:usage-glossary) và [Danh mục](guide:usage-category).
