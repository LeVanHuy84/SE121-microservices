#!/usr/bin/env node

/**
 * seed-data/seeds/group/seed-group-posts.js
 *
 * Đăng bài viết đúng chủ đề cho 12 nhóm cộng đồng mẫu thông qua API Gateway (HTTP).
 * Script tự động dùng tài khoản thật đang là thành viên của từng nhóm (qua GET /groups/my-groups),
 * tránh đăng trùng nội dung nếu chạy lại (qua GET /groups/:groupId/posts).
 *
 * Usage (chạy từ root monorepo):
 *   node seed-data/seeds/group/seed-group-posts.js [options] [csv-path]
 *
 * Options:
 *   --limit=N               Số lượng user đọc từ CSV (default: 50)
 *   --posts-per-group=N     Số bài đăng tối đa mỗi nhóm (default: 3, tối đa theo số mẫu)
 *   --reactions-per-post=N  Số reaction mô phỏng mỗi bài từ thành viên khác (default: 3)
 *   --comments-per-post=N   Số bình luận mô phỏng mỗi bài từ thành viên khác (default: 2)
 *   --no-interact           Chỉ đăng bài, không mô phỏng reaction/comment
 *   --delay-ms=N            Độ trễ giữa các request ghi (default: 300ms)
 *   --api-base=URL          API Gateway base URL (hoặc env API_BASE_URL)
 *   --dry-run               Chỉ in kế hoạch, không gọi POST thật
 */

const fs = require('node:fs/promises');
const path = require('node:path');
require('dotenv').config({
  path: path.resolve(__dirname, '../../.env.seed'),
  override: false,
});
const {
  ClerkSessionTokenPool,
  createClerkClientFromEnv,
  getClerkUserByEmail,
} = require('../../clerk/lib/clerk-session-pool');

const DEFAULT_API_BASE_URL = 'http://localhost:4000/api/v1';
const DEFAULT_CSV = path.resolve(__dirname, '../../clerk/demo-clerk-users.csv');

const GROUP_POST_TEMPLATES = {
  'Trạm Lắng Nghe & Chữa Lành': [
    'Hôm nay có ai cảm thấy hơi kiệt sức vì deadline dồn dập cuối tuần không? Mình vừa thử tạm gác máy tính 20 phút để ngồi yên uống một ly nước ấm, thấy lòng dịu lại một chút. Mọi người đang tự chăm sóc bản thân thế nào?',
    'Gửi một lời nhắn nhẹ nhàng cho những ai đang trải qua giai đoạn khó khăn: bạn không cần phải lúc nào cũng mạnh mẽ hay giải quyết hết mọi chuyện trong một ngày. Nghỉ ngơi một nhịp cũng là một cách đi tiếp.',
    'Mỗi tối mình tập viết ra 3 điều nhỏ khiến mình thấy nhẹ lòng hơn trong ngày — dù chỉ là bữa cơm ngon hay một câu hỏi thăm từ bạn bè. Thử cùng nhau chia sẻ một điều tích cực nhỏ hôm nay nhé.',
    'Áp lực học tập đôi khi khiến mình tự so sánh với người khác rồi thấy tự ti. Hôm nay mình nhắc lại bản thân: mỗi người có nhịp độ riêng, miễn là mình còn đang cố gắng từng bước nhỏ.',
  ],
  'Góc Thiền & Chánh Niệm Mỗi Ngày': [
    'Sáng nay mình thử hít thở 4-7-8 đúng 4 chu kỳ trước khi mở điện thoại. Cảm giác đầu óc tỉnh táo và ít bồn chồn hơn hẳn so với thói quen lướt mạng ngay khi thức dậy.',
    'Mọi người thường thích thiền có hướng dẫn (guided meditation) hay ngồi yên nghe tiếng mưa/nhạc nền không lời? Mình đang tập duy trì 10 phút mỗi tối trước khi ngủ.',
    'Bài tập tiếp đất 5-4-3-2-1 khá hữu ích khi tâm trí cứ xoay vòng với đủ thứ lo lắng. Chỉ mất khoảng 2 phút để đưa sự chú ý quay lại hiện tại và giảm căng thẳng rõ rệt.',
    'Chánh niệm không nhất thiết phải ngồi khoanh chân yên lặng. Mình hay tập ăn chậm, cảm nhận rõ mùi vị bữa sáng và cất điện thoại sang một bên — đơn giản mà rất dễ duy trì.',
  ],
  'Acoustic & Lofi Chill Station': [
    'Tối nay trời mát, chia sẻ với cả nhà một playlist acoustic guitar nhẹ nhàng để làm bài tập hoặc đọc sách. Ai có bài hát chữa lành nào hay nghe gần đây thì thả bình luận nhé!',
    'Mình phát hiện nhạc lofi không lời kết hợp tiếng mưa nhỏ giúp tập trung sâu khi code hoặc viết báo cáo tốt hơn hẳn. Mọi người hay nghe thể loại nào lúc cần focus?',
    'Có những bản nhạc nghe từ hồi năm nhất, giờ bật lại tự nhiên thấy bao nhiêu kỷ niệm ùa về. Âm nhạc đúng là liều thuốc xoa dịu tâm trạng rất nhanh.',
    'Cuối tuần này định tự pha một ly trà nóng rồi mở lại mấy bản indie Việt dịu nhẹ. Hy vọng cả nhà đều có những giây phút thật thư giãn sau một tuần bận rộn.',
  ],
  'UIT AI & Microservices Community': [
    'Mọi người đang dùng pattern nào để đảm bảo idempotency khi consume Kafka event trong NestJS? Bên mình dùng bảng processed_events kết hợp unique key để tránh xử lý trùng khi rebalance.',
    'Chia sẻ nhanh một kinh nghiệm tối ưu RAG tiếng Việt: kết hợp hybrid search (BM25 + vector) và giới hạn độ dài chunk hợp lý giúp tăng độ chính xác trích xuất ngữ cảnh đáng kể.',
    'Khi tách hệ thống thành microservices, observability (OpenTelemetry + Jaeger + Prometheus) gần như là bắt buộc. Chỉ cần mất traceId giữa HTTP và Kafka là debug cực kỳ mất thời gian.',
    'Hội mình có ai từng tối ưu ONNX Runtime trên CPU cho model PhoBERT chưa? Mình đang thử quantization INT8 để giảm độ trễ mà vẫn giữ độ chính xác phân loại cảm xúc ổn định.',
  ],
  'Hội Đọc Sách & Viết Nhật Ký': [
    'Tuần này mình vừa đọc xong "Hiểu về trái tim" của thầy Minh Niệm. Có rất nhiều đoạn đọc chậm lại thấy giống hệt những suy nghĩ mình từng tự dằn vặt.',
    'Mình duy trì viết nhật ký phản tư 10 phút mỗi tối được gần 2 tháng rồi. Việc viết cảm xúc ra giấy giúp mình nhìn vấn đề khách quan hơn thay vì cứ nghĩ lặp đi lặp lại trong đầu.',
    'Góc xin gợi ý sách: có cuốn tiểu thuyết nhẹ nhàng nào phù hợp đọc vào buổi tối để xả stress không ạ? Ưu tiên văn phong ấm áp, không quá nặng nề.',
    'Một mẹo nhỏ giúp đọc sách đều đặn: chỉ cần đặt mục tiêu 10 trang mỗi ngày trước khi ngủ và để điện thoại xa giường một chút.',
  ],
  'Chạy Bộ & Sống Khỏe Sài Gòn': [
    'Sáng nay 5h30 chạy nhẹ 5km ở công viên, không khí mát mẻ mà tinh thần sảng khoái suốt cả buổi sáng. Có ai ở khu vực Thủ Đức muốn lập team chạy cuối tuần không?',
    'Mình mới tập chạy lại sau một thời gian nghỉ vì deadline. Kinh nghiệm là đừng đặt mục tiêu pace nhanh quá, cứ chạy chậm đều kết hợp đi bộ để giữ thói quen và tránh chấn thương.',
    'Ngoài chạy bộ, mọi người nhớ giãn cơ kỹ sau buổi tập và ngủ đủ giấc nhé. Vận động đều đặn giúp giảm căng thẳng và cải thiện chất lượng giấc ngủ rất rõ rệt.',
    'Hôm nay thử đổi cung đường mới nhiều cây xanh hơn, cảm giác thời gian trôi nhanh hơn hẳn. Cả nhà nhớ uống đủ nước trước và sau khi chạy nha!',
  ],
  'Cùng Nhau Học IELTS & Kỹ Năng Mềm': [
    'Mẹo nhỏ giúp mình cải thiện Speaking Part 2: thay vì học thuộc bài mẫu, hãy tập lập dàn ý 3 ý chính trong 1 phút rồi tự nói lại bằng từ vựng quen thuộc để phản xạ tự nhiên hơn.',
    'Khi làm việc nhóm hay thực tập, kỹ năng giao tiếp rõ ràng và quản lý kỳ vọng còn quan trọng không kém kiến thức chuyên môn. Có ai có tips quản lý thời gian hiệu quả không?',
    'Mình đang tìm partner luyện nói tiếng Anh 20 phút mỗi tối qua call để duy trì phản xạ. Chủ đề xoay quanh đời sống, học tập và công nghệ — bạn nào quan tâm nhắn nhé!',
    'Học Reading mãi bị thiếu giờ thì thử luyện skimming lấy ý chính trước rồi mới quét từ khóa theo câu hỏi. Đừng cố dịch từng câu một nếu không thực sự cần thiết.',
  ],
  'Nhiếp Ảnh Đời Thường & Sáng Tạo': [
    'Ánh nắng tầm 4h30–5h chiều đúng là khung giờ vàng để chụp ảnh đường phố. Chỉ cần một góc ban công quen thuộc cũng có thể ra tấm hình rất có chiều sâu.',
    'Dạo này mình thích mang theo máy film chụp chậm lại từng khoảnh khắc nhỏ trong ngày — hàng cây sau mưa, ly cà phê sáng hay bóng nắng trên tường.',
    'Mọi người thường chỉnh màu bằng Lightroom mobile theo phong cách nào? Mình đang tập giữ màu tự nhiên, hơi ấm một chút để bức ảnh nhìn dịu mắt.',
    'Đôi khi đi dạo không cần mục đích gì lớn, chỉ cần quan sát ánh sáng và những chi tiết đời thường xung quanh cũng giúp mình lấy lại rất nhiều cảm hứng sáng tạo.',
  ],
  'Cộng Đồng Gaming & Esports Sinh Viên': [
    'Tối thứ 7 tuần này có team nào giao lưu custom match nhẹ nhàng giải trí không? Tiêu chí vui vẻ, không toxic để anh em xả stress sau một tuần học tập căng thẳng.',
    'Mình vừa chơi lại một tựa game indie nhẹ nhàng có nhạc nền cực chill. Đôi khi đổi gió sang game cốt truyện thay vì leo rank cũng giúp tinh thần thoải mái hơn nhiều.',
    'Kinh nghiệm giữ tinh thần tốt khi chơi game đồng đội: đừng quên đứng dậy vươn vai, uống nước sau mỗi trận và tắt máy đi ngủ đúng giờ để mai còn học.',
    'Mọi người đang chơi tựa game nào gần đây để giải trí với bạn bè? Chia sẻ để cả nhóm cùng tìm đồng đội cuối tuần nhé!',
  ],
  'Nhịp Cầu Tình Nguyện & Cộng Đồng': [
    'Cuối tuần tới tụi mình dự định tổ chức một buổi thu gom rác nhựa và trồng thêm cây xanh nhỏ quanh khu vực ký túc xá. Rất mong nhận được sự đồng hành của mọi người!',
    'Mình luôn thấy mỗi lần tham gia hoạt động tình nguyện là một lần được nạp lại năng lượng tích cực. Đôi khi chỉ một việc làm nhỏ cũng mang lại niềm vui lớn cho người khác.',
    'Có ai biết đợt hiến máu nhân đạo sắp tới ở khu vực làng đại học diễn ra vào ngày nào không ạ? Cho mình xin thông tin đăng ký với nhé.',
    'Tụi mình đang gom sách giáo khoa và truyện tranh cũ còn mới để gửi tặng thư viện nhỏ cho các em ở vùng xa. Bạn nào muốn đóng góp thì bình luận bên dưới nhé.',
  ],
  'Góc Phim Hay & Review Điện Ảnh': [
    'Tối qua xem lại mấy bộ phim của Studio Ghibli mà lòng thấy bình yên lạ. Cách kể chuyện chậm rãi cùng phần nhạc phim tinh tế đúng là liều thuốc chữa lành cho cuối tuần.',
    'Mọi người giới thiệu giúp mình một bộ phim truyền cảm hứng nhẹ nhàng về tình bạn hoặc hành trình trưởng thành của người trẻ với nhé!',
    'Có những bộ phim không có quá nhiều kịch tính nhưng lại khiến mình suy nghĩ rất lâu sau khi chạy hết credit. Gần đây cả nhà ấn tượng nhất với bộ phim nào?',
    'Mẹo xả stress cuối tuần của mình: tự chuẩn bị chút đồ ăn vặt, tắt đèn phòng rồi xem trọn vẹn một bộ phim hay mà không vừa xem vừa lướt điện thoại.',
  ],
  'Sống Tối Giản & Cafe Cuối Tuần': [
    'Hôm nay dọn lại góc bàn học theo hướng tối giản: chỉ giữ laptop, một quyển sổ tay, bút và một chậu cây nhỏ. Nhìn gọn gàng hẳn và tập trung hơn nhiều.',
    'Góc xin địa chỉ quán cafe yên tĩnh, có ánh sáng tự nhiên và ổ cắm ổn ở khu vực Thủ Đức hoặc Bình Thạnh để cuối tuần ra ngồi đọc sách và làm việc.',
    'Sống tối giản với mình không phải là vứt bỏ hết đồ đạc, mà là giữ lại những gì thực sự mang lại giá trị và bớt chạy theo những thứ không cần thiết.',
    'Sáng chủ nhật không đặt báo thức, tự pha một ly cà phê sữa rồi ngồi nghe nhạc bên cửa sổ. Chúc cả nhà một ngày cuối tuần thật nhẹ nhàng và cân bằng!',
  ],
};

const DEFAULT_REACTIONS = ['LIKE', 'LOVE', 'HAHA', 'WOW'];

const GROUP_COMMENT_TEMPLATES = {
  'Trạm Lắng Nghe & Chữa Lành': [
    'Cảm ơn bạn đã chia sẻ, đọc xong thấy nhẹ lòng hơn hẳn.',
    'Mình cũng hay áp dụng cách này mỗi tối, rất hiệu quả luôn!',
    'Cố gắng từng bước nhỏ nhé, tụi mình luôn ở đây lắng nghe bạn.',
    'Đúng thật, nghỉ ngơi một nhịp không phải là bỏ cuộc đâu.',
  ],
  'Góc Thiền & Chánh Niệm Mỗi Ngày': [
    'Mình thử thở 4-7-8 trước khi ngủ thấy dễ vào giấc hơn nhiều.',
    'Mình thích thiền có hướng dẫn tầm 10 phút, rất dễ theo dõi.',
    'Kỹ thuật 5-4-3-2-1 thực sự cứu mình mấy lần bị overthinking.',
    'Chánh niệm trong từng bữa ăn nghe hay quá, để mình tập thử!',
  ],
  'Acoustic & Lofi Chill Station': [
    'Nghe mô tả thôi đã thấy thư giãn rồi, tối nay bật nghe thử ngay.',
    'Mình hay nghe lofi kết hợp tiếng mưa lúc chạy deadline, tập trung lắm.',
    'Âm nhạc đúng là liều thuốc chữa lành nhanh nhất luôn.',
    'Cho mình xin thêm vài bài indie Việt nhẹ nhàng để lưu playlist với nhé!',
  ],
  'UIT AI & Microservices Community': [
    'Pattern processed_events kết hợp unique constraint dùng rất ổn định khi Kafka rebalance.',
    'Chuẩn luôn, mất traceId giữa HTTP với Kafka là debug cực khổ luôn.',
    'Hybrid search BM25 + vector bên mình cũng cho recall tốt hơn hẳn pure vector.',
    'Bạn thử ONNX INT8 dynamic quantization chưa? Tốc độ CPU cải thiện rõ rệt đấy.',
  ],
  'Hội Đọc Sách & Viết Nhật Ký': [
    '"Hiểu về trái tim" thực sự là cuốn sách đáng đọc chậm lại từng chương.',
    'Viết nhật ký mỗi tối giúp mình ngủ ngon hơn vì bớt nghĩ linh tinh.',
    'Mình cũng áp dụng mục tiêu 10 trang mỗi ngày, duy trì được gần 3 tháng rồi.',
    'Cảm ơn gợi ý nhé, để mình tìm đọc thử cuối tuần này.',
  ],
  'Chạy Bộ & Sống Khỏe Sài Gòn': [
    'Cho mình đăng ký một suất chạy sáng cuối tuần khu Thủ Đức nha!',
    'Chạy chậm đều kết hợp đi bộ rất hợp cho người mới quay lại tập.',
    'Giãn cơ kỹ sau khi chạy giúp đỡ mỏi chân hôm sau hẳn luôn.',
    'Cung đường nhiều cây xanh buổi sáng đúng là sạc năng lượng tuyệt vời.',
  ],
  'Cùng Nhau Học IELTS & Kỹ Năng Mềm': [
    'Cách lập dàn ý 3 ý chính cho Speaking Part 2 giúp nói tự nhiên hơn hẳn.',
    'Mình cũng đang tìm partner luyện Speaking buổi tối nè, kết nối nhé!',
    'Reading đúng là nên skimming trước chứ dịch từng câu sẽ bị cháy giờ.',
    'Quản lý kỳ vọng khi làm nhóm thực sự là kỹ năng cực kỳ hữu ích.',
  ],
  'Nhiếp Ảnh Đời Thường & Sáng Tạo': [
    'Khung giờ vàng 4h30–5h chiều chụp ánh nắng xiên đẹp mê luôn.',
    'Màu film ấm nhẹ nhìn dịu mắt và rất có cảm xúc.',
    'Chụp chậm lại giúp mình để ý nhiều góc nhỏ dễ thương xung quanh hơn.',
    'Cho mình xin preset Lightroom dịu dịu tham khảo với nha!',
  ],
  'Cộng Đồng Gaming & Esports Sinh Viên': [
    'Cuối tuần cho mình xin 1 slot giao lưu vui vẻ nha!',
    'Đổi gió sang game indie nhẹ nhàng xả stress cực ổn luôn.',
    'Đúng rồi, chơi giải trí đừng quên nghỉ tay uống nước và ngủ đúng giờ.',
    'Team mình hay tụ tập tối thứ 7, không toxic nên rất vui.',
  ],
  'Nhịp Cầu Tình Nguyện & Cộng Đồng': [
    'Cho mình đăng ký tham gia buổi thu gom rác cuối tuần này với nhé!',
    'Hoạt động ý nghĩa quá, tụi mình cùng lan tỏa điều tích cực nhé.',
    'Mình có ít truyện tranh cũ còn mới, để mình sắp xếp gửi góp cùng nhóm.',
    'Đi tình nguyện về lúc nào cũng thấy vui và ấm lòng hơn hẳn.',
  ],
  'Góc Phim Hay & Review Điện Ảnh': [
    'Phim Ghibli xem lại bao nhiêu lần vẫn thấy bình yên lạ.',
    'Combo tắt đèn + cất điện thoại + xem trọn 1 bộ phim đúng chuẩn xả stress.',
    'Cảm ơn bạn gợi ý, cuối tuần này mình sẽ xem thử!',
    'Đúng kiểu phim nhẹ nhàng mà dư âm cứ ở lại rất lâu luôn.',
  ],
  'Sống Tối Giản & Cafe Cuối Tuần': [
    'Góc bàn gọn gàng đúng là nhìn vào muốn ngồi học ngay lập tức.',
    'Mình cũng hay ra quán cafe yên tĩnh sáng chủ nhật để đọc sách.',
    'Tối giản tinh thần còn quan trọng hơn cả tối giản đồ đạc nữa.',
    'Chúc cả nhà cuối tuần thật nhẹ nhàng và nhiều năng lượng tích cực nhé!',
  ],
};

function parseCliOptions() {
  const args = process.argv.slice(2);
  let csvArg = DEFAULT_CSV;
  let limit = Number.parseInt(process.env.MAX_USERS || '50', 10);
  let postsPerGroup = 3;
  let reactionsPerPost = 3;
  let commentsPerPost = 2;
  let interact = true;
  let delayMs = 300;
  let apiBaseUrl = process.env.API_BASE_URL || DEFAULT_API_BASE_URL;
  let dryRun = false;

  for (const arg of args) {
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--no-interact') {
      interact = false;
      continue;
    }
    if (arg.startsWith('--limit=')) {
      const n = Number.parseInt(arg.slice('--limit='.length), 10);
      if (Number.isFinite(n) && n > 0) limit = n;
      continue;
    }
    if (arg.startsWith('--posts-per-group=')) {
      const n = Number.parseInt(arg.slice('--posts-per-group='.length), 10);
      if (Number.isFinite(n) && n > 0) postsPerGroup = n;
      continue;
    }
    if (arg.startsWith('--reactions-per-post=')) {
      const n = Number.parseInt(arg.slice('--reactions-per-post='.length), 10);
      if (Number.isFinite(n) && n >= 0) reactionsPerPost = n;
      continue;
    }
    if (arg.startsWith('--comments-per-post=')) {
      const n = Number.parseInt(arg.slice('--comments-per-post='.length), 10);
      if (Number.isFinite(n) && n >= 0) commentsPerPost = n;
      continue;
    }
    if (arg.startsWith('--delay-ms=')) {
      const n = Number.parseInt(arg.slice('--delay-ms='.length), 10);
      if (Number.isFinite(n) && n >= 0) delayMs = n;
      continue;
    }
    if (arg.startsWith('--api-base=')) {
      apiBaseUrl = arg.slice('--api-base='.length).trim();
      continue;
    }
    if (!arg.startsWith('--')) {
      csvArg = path.isAbsolute(arg) ? arg : path.resolve(process.cwd(), arg);
    }
  }

  return {
    csvArg,
    limit,
    postsPerGroup,
    reactionsPerPost,
    commentsPerPost,
    interact,
    delayMs,
    apiBaseUrl: apiBaseUrl.replace(/\/+$/, ''),
    dryRun,
  };
}

function parseCsv(content) {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const values = line.split(',').map((v) => v.trim());
    const row = {};
    headers.forEach((h, i) => {
      row[h] = values[i] || '';
    });
    return row;
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function apiRequest(apiBaseUrl, method, endpoint, token, body) {
  const url = `${apiBaseUrl}${endpoint}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const message =
      (data && typeof data === 'object' && (data.message || data.error)) || text;
    throw new Error(`${method} ${endpoint} -> HTTP ${res.status}: ${message}`);
  }
  return data;
}

function extractList(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object') {
    if (Array.isArray(payload.data)) return payload.data;
    if (payload.data && Array.isArray(payload.data.data)) return payload.data.data;
    if (Array.isArray(payload.items)) return payload.items;
    if (Array.isArray(payload.posts)) return payload.posts;
  }
  return [];
}

function extractPostId(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (typeof payload.data === 'string' && payload.data.length >= 20) return payload.data;
  return (
    payload.id ||
    payload.postId ||
    payload?.data?.id ||
    payload?.data?.postId ||
    payload?.post?.id ||
    payload?.post?.postId ||
    payload?.data?.post?.id ||
    payload?.data?.post?.postId ||
    payload?.item?.postId ||
    payload?.item?.id ||
    payload?.result?.id ||
    payload?.result?.postId ||
    null
  );
}

async function fetchGroupPostMap(apiBaseUrl, groupId, token) {
  const map = new Map();
  const res = await apiRequest(
    apiBaseUrl,
    'GET',
    `/groups/${groupId}/posts?limit=50`,
    token,
  );
  for (const p of extractList(res)) {
    const text = String(
      p?.content || p?.item?.content || p?.post?.content || '',
    ).trim();
    const postId = extractPostId(p);
    if (text && postId) map.set(text, postId);
  }
  return map;
}

async function simulatePostInteractions({
  opts,
  tokenPool,
  groupName,
  postId,
  authorId,
  members,
  postIndex,
}) {
  let reactionsOk = 0;
  let commentsOk = 0;
  let failed = 0;

  if (!postId || !opts.interact) {
    return { reactionsOk, commentsOk, failed };
  }

  const others = members.filter((m) => m.id !== authorId);
  const reactors = (others.length > 0 ? others : members).slice(
    0,
    opts.reactionsPerPost,
  );
  const commentPool = GROUP_COMMENT_TEMPLATES[groupName] || [];
  const commenters = (others.length > 0 ? others : members).slice(
    0,
    Math.min(opts.commentsPerPost, commentPool.length),
  );

  // Reactions
  for (let r = 0; r < reactors.length; r++) {
    const reactor = reactors[r];
    const reactionType =
      DEFAULT_REACTIONS[(postIndex + r) % DEFAULT_REACTIONS.length];
    if (opts.dryRun) {
      reactionsOk++;
      continue;
    }
    try {
      const token = await tokenPool.getTokenForUser(reactor.id);
      await apiRequest(opts.apiBaseUrl, 'POST', '/reactions', token, {
        targetId: postId,
        targetType: 'POST',
        reactionType,
      });
      reactionsOk++;
      if (opts.delayMs > 0) await sleep(Math.min(opts.delayMs, 150));
    } catch (err) {
      failed++;
      console.warn(
        `[warn] Reaction failed on post=${postId} by ${reactor.email}: ${err.message}`,
      );
    }
  }

  // Comments (skip duplicate texts if already present)
  const existingComments = new Set();
  if (!opts.dryRun && commenters.length > 0) {
    try {
      const readerToken = await tokenPool.getTokenForUser(commenters[0].id);
      const res = await apiRequest(
        opts.apiBaseUrl,
        'GET',
        `/comments?rootId=${postId}&rootType=POST&limit=20`,
        readerToken,
      );
      for (const c of extractList(res)) {
        const text = String(c.content || '').trim();
        if (text) existingComments.add(text);
      }
    } catch {
      // ignore read failure and proceed
    }
  }

  for (let c = 0; c < commenters.length; c++) {
    const commenter = commenters[c];
    const commentText =
      commentPool[(postIndex * 2 + c) % commentPool.length].trim();
    if (existingComments.has(commentText)) continue;
    if (opts.dryRun) {
      commentsOk++;
      continue;
    }
    try {
      const token = await tokenPool.getTokenForUser(commenter.id);
      await apiRequest(opts.apiBaseUrl, 'POST', '/comments', token, {
        rootId: postId,
        rootType: 'POST',
        content: commentText,
      });
      commentsOk++;
      if (opts.delayMs > 0) await sleep(Math.min(opts.delayMs, 150));
    } catch (err) {
      failed++;
      console.warn(
        `[warn] Comment failed on post=${postId} by ${commenter.email}: ${err.message}`,
      );
    }
  }

  return { reactionsOk, commentsOk, failed };
}

async function main() {
  const opts = parseCliOptions();
  console.log(`[seed-group-posts] API: ${opts.apiBaseUrl}`);
  console.log(
    `[seed-group-posts] limit=${opts.limit}, postsPerGroup=${opts.postsPerGroup}, interact=${opts.interact}, reactions/post=${opts.reactionsPerPost}, comments/post=${opts.commentsPerPost}, dryRun=${opts.dryRun}`,
  );

  const csvContent = await fs.readFile(opts.csvArg, 'utf-8');
  const rows = parseCsv(csvContent).slice(0, opts.limit);
  if (rows.length === 0) {
    throw new Error(`No users found in ${opts.csvArg}`);
  }

  const clerkClient = createClerkClientFromEnv();
  const tokenPool = new ClerkSessionTokenPool(clerkClient);

  // Resolve Clerk user IDs
  const users = [];
  for (const row of rows) {
    const email = row.email;
    if (!email) continue;
    const clerkUser = await getClerkUserByEmail(clerkClient, email);
    if (clerkUser && clerkUser.id) {
      users.push({ id: clerkUser.id, email });
    }
  }
  console.log(`[seed-group-posts] Loaded ${users.length} Clerk users.`);

  // Map target group names -> { id, name, members: [user] }
  const groupsByName = new Map();
  for (const user of users) {
    try {
      const token = await tokenPool.getTokenForUser(user.id);
      const res = await apiRequest(
        opts.apiBaseUrl,
        'GET',
        '/groups/my-groups?limit=50',
        token,
      );
      const groups = extractList(res);
      for (const g of groups) {
        const gId = g.id || g.groupId;
        const gName = (g.name || '').trim();
        if (!gId || !Object.prototype.hasOwnProperty.call(GROUP_POST_TEMPLATES, gName)) {
          continue;
        }
        let entry = groupsByName.get(gName);
        if (!entry) {
          entry = { id: gId, name: gName, members: [] };
          groupsByName.set(gName, entry);
        }
        if (!entry.members.some((m) => m.id === user.id)) {
          entry.members.push(user);
        }
      }
    } catch (err) {
      console.warn(`[warn] Cannot load groups for ${user.email}: ${err.message}`);
    }
  }

  console.log(
    `[seed-group-posts] Found ${groupsByName.size}/${Object.keys(GROUP_POST_TEMPLATES).length} target groups.`,
  );

  let createdCount = 0;
  let skippedCount = 0;
  let reactionCount = 0;
  let commentCount = 0;
  let failedCount = 0;

  for (const [groupName, templates] of Object.entries(GROUP_POST_TEMPLATES)) {
    const group = groupsByName.get(groupName);
    if (!group || group.members.length === 0) {
      console.warn(`[skip] Group "${groupName}" not found or has no members in CSV users.`);
      continue;
    }

    // Fetch existing posts to stay idempotent
    let existingByContent = new Map();
    try {
      const readerToken = await tokenPool.getTokenForUser(group.members[0].id);
      existingByContent = await fetchGroupPostMap(
        opts.apiBaseUrl,
        group.id,
        readerToken,
      );
    } catch (err) {
      console.warn(`[warn] Cannot read existing posts for "${groupName}": ${err.message}`);
    }

    const targets = templates.slice(0, opts.postsPerGroup);
    for (let i = 0; i < targets.length; i++) {
      const content = targets[i].trim();
      const author = group.members[i % group.members.length];
      let postId = existingByContent.get(content) || null;

      if (postId) {
        skippedCount++;
        console.log(`[skip] Duplicate in "${groupName}" (#${i + 1}) -> checking interactions (postId=${postId})`);
      } else if (opts.dryRun) {
        console.log(
          `[dry-run] POST /groups/${group.id}/posts as ${author.email} (${groupName} #${i + 1})`,
        );
        createdCount++;
        postId = `dry-run-${i}`;
      } else {
        try {
          const token = await tokenPool.getTokenForUser(author.id);
          const created = await apiRequest(
            opts.apiBaseUrl,
            'POST',
            `/groups/${group.id}/posts`,
            token,
            { content, audience: 'PUBLIC' },
          );
          postId = extractPostId(created);
          if (!postId) {
            try {
              const refreshed = await fetchGroupPostMap(
                opts.apiBaseUrl,
                group.id,
                token,
              );
              postId = refreshed.get(content) || null;
              existingByContent = refreshed;
            } catch {
              // ignore fallback lookup failure
            }
          }
          createdCount++;
          console.log(
            `[ok] Posted in "${groupName}" (#${i + 1}) by ${author.email} (postId=${postId || '?'})`,
          );
          if (opts.delayMs > 0) await sleep(opts.delayMs);
        } catch (err) {
          failedCount++;
          console.error(
            `[fail] "${groupName}" (#${i + 1}) by ${author.email}: ${err.message}`,
          );
          continue;
        }
      }

      const inter = await simulatePostInteractions({
        opts,
        tokenPool,
        groupName,
        postId,
        authorId: author.id,
        members: group.members,
        postIndex: i,
      });
      reactionCount += inter.reactionsOk;
      commentCount += inter.commentsOk;
      failedCount += inter.failed;
    }
  }

  console.log('\n================================================================');
  console.log('  SEED GROUP POSTS HOAN TAT!');
  console.log(`  - Posts created: ${createdCount}`);
  console.log(`  - Posts skipped (duplicate): ${skippedCount}`);
  console.log(`  - Reactions added: ${reactionCount}`);
  console.log(`  - Comments added: ${commentCount}`);
  console.log(`  - Failed ops: ${failedCount}`);
  console.log('================================================================');
}

main().catch((err) => {
  console.error('[seed-group-posts] Failed:', err);
  process.exit(1);
});
