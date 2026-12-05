#!/usr/bin/env node

/**
 * seed-data/seeds/group/simulate-group.js
 *
 * Mô phỏng hoạt động nhóm (tạo nhóm với category & tags, lấy gợi ý nhóm, gửi yêu cầu tham gia)
 * cho demo users bằng cách gọi API Gateway.
 *
 * Usage (chạy từ root monorepo):
 *   node seed-data/seeds/group/simulate-group.js [options] [csv-path]
 *
 * Options:
 *   --limit=N        Số lượng user từ CSV (default: 50)
 *   --rounds=N       Số vòng mô phỏng (default: 2)
 *   --seed=S         Seed random (default: timestamp)
 *   --api-base=URL   API Gateway base URL
 *   --create-groups  Tạo thêm bộ nhóm mẫu với category & tags (default: true nếu chưa truyền --no-create)
 *   --no-create      Bỏ qua bước tạo nhóm mẫu
 *   --dry-run        Không gọi API thật
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const {
  ClerkSessionTokenPool,
  createClerkClientFromEnv,
  getClerkUserByEmail,
} = require('../../clerk/lib/clerk-session-pool');

const DEFAULT_API_BASE_URL = 'http://localhost:4000/api/v1';
const DEFAULT_CSV = path.resolve(__dirname, '../../clerk/demo-clerk-users.csv');
const DEFAULT_LIMIT = positiveIntOrFallback(process.env.MAX_USERS, 50);
const DEFAULT_ROUNDS = positiveIntOrFallback(process.env.GROUP_ROUNDS, 2);
const DEFAULT_SEED = process.env.SEED || `${Date.now()}`;

const SAMPLE_GROUPS = [
  {
    name: 'Trạm Lắng Nghe & Chữa Lành',
    description: 'Không gian an toàn để chia sẻ cảm xúc, giải tỏa áp lực học tập và công việc.',
    category: 'MENTAL_SUPPORT',
    tags: ['tâm lý', 'chia sẻ', 'chữa lành', 'lắng nghe'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Góc Thiền & Chánh Niệm Mỗi Ngày',
    description: 'Thực hành hít thở sâu, thiền định và cân bằng tâm trí cho người trẻ.',
    category: 'MINDFULNESS',
    tags: ['thiền', 'chánh niệm', 'thư giãn', 'an yên'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Acoustic & Lofi Chill Station',
    description: 'Chia sẻ playlist nhạc nhẹ nhàng, acoustic và lofi giúp thư giãn sau giờ làm.',
    category: 'MUSIC',
    tags: ['âm nhạc', 'acoustic', 'lofi', 'chill'],
    privacy: 'PUBLIC',
  },
  {
    name: 'UIT AI & Microservices Community',
    description: 'Thảo luận về trí tuệ nhân tạo, NestJS, Python và kiến trúc hệ thống phân tán.',
    category: 'TECHNOLOGY',
    tags: ['ai', 'lập trình', 'công nghệ', 'microservices'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Hội Đọc Sách & Viết Nhật Ký',
    description: 'Review sách hay, chia sẻ thói quen viết nhật ký phản tư mỗi tối.',
    category: 'BOOKS_WRITING',
    tags: ['đọc sách', 'viết lách', 'nhật ký', 'phát triển bản thân'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Chạy Bộ & Sống Khỏe Sài Gòn',
    description: 'Kết nối những người yêu thích chạy bộ buổi sáng và rèn luyện thể chất.',
    category: 'SPORTS_HEALTH',
    tags: ['chạy bộ', 'thể thao', 'sức khỏe', 'vận động'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Cùng Nhau Học IELTS & Kỹ Năng Mềm',
    description: 'Trao đổi tài liệu học tập, luyện nói tiếng Anh và định hướng nghề nghiệp.',
    category: 'STUDY_CAREER',
    tags: ['học tập', 'ielts', 'kỹ năng', 'nghề nghiệp'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Nhiếp Ảnh Đời Thường & Sáng Tạo',
    description: 'Góc chia sẻ ảnh chụp cuộc sống, màu film và cảm hứng nghệ thuật.',
    category: 'ART_CREATIVE',
    tags: ['nhiếp ảnh', 'nghệ thuật', 'sáng tạo', 'film'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Cộng Đồng Gaming & Esports Sinh Viên',
    description: 'Giao lưu, tìm đồng đội chơi game giải trí cuối tuần và chia sẻ highlight.',
    category: 'GAMING',
    tags: ['gaming', 'esports', 'giải trí', 'đồng đội'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Nhịp Cầu Tình Nguyện & Cộng Đồng',
    description: 'Kết nối các hoạt động thiện nguyện, bảo vệ môi trường và lan tỏa điều tích cực.',
    category: 'VOLUNTEER',
    tags: ['tình nguyện', 'cộng đồng', 'thiện nguyện', 'lan tỏa'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Góc Phim Hay & Review Điện Ảnh',
    description: 'Bình luận phim chiếu rạp, anime chữa lành và các bộ phim truyền cảm hứng.',
    category: 'ENTERTAINMENT',
    tags: ['phim ảnh', 'review phim', 'anime', 'thư giãn'],
    privacy: 'PUBLIC',
  },
  {
    name: 'Sống Tối Giản & Cafe Cuối Tuần',
    description: 'Chia sẻ góc làm việc tối giản, quán cafe yên tĩnh và thói quen sống cân bằng.',
    category: 'LIFESTYLE',
    tags: ['đời sống', 'tối giản', 'cafe', 'cân bằng'],
    privacy: 'PUBLIC',
  },
];

function positiveIntOrFallback(value, fallback) {
  const parsed = Number.parseInt(`${value ?? ''}`, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBooleanFlag(value) {
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

function parseCliOptions() {
  const args = process.argv.slice(2);
  const options = {
    csvArg: DEFAULT_CSV,
    limit: DEFAULT_LIMIT,
    rounds: DEFAULT_ROUNDS,
    seed: DEFAULT_SEED,
    dryRun: parseBooleanFlag(process.env.DRY_RUN),
    createGroups: true,
    apiBaseUrl: process.env.API_BASE_URL || DEFAULT_API_BASE_URL,
  };

  for (const arg of args) {
    if (arg.startsWith('--limit=')) {
      options.limit = positiveIntOrFallback(arg.slice('--limit='.length), options.limit);
    } else if (arg.startsWith('--rounds=')) {
      options.rounds = positiveIntOrFallback(arg.slice('--rounds='.length), options.rounds);
    } else if (arg.startsWith('--seed=')) {
      const value = arg.slice('--seed='.length).trim();
      options.seed = value || options.seed;
    } else if (arg.startsWith('--api-base=')) {
      const value = arg.slice('--api-base='.length).trim();
      options.apiBaseUrl = value || options.apiBaseUrl;
    } else if (arg === '--no-create') {
      options.createGroups = false;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (!arg.startsWith('--')) {
      options.csvArg = path.isAbsolute(arg) ? arg : path.resolve(process.cwd(), arg);
    }
  }

  return options;
}

function parseCsv(content) {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length <= 1) return [];

  const header = lines[0].split(',').map((item) => item.trim());
  const rows = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',').map((item) => item.trim());
    const record = {};
    for (let j = 0; j < header.length; j += 1) {
      record[header[j]] = cols[j] ?? '';
    }
    rows.push(record);
  }
  return rows;
}

function createSeededRandom(seedInput) {
  let state = 0;
  const seedStr = String(seedInput);
  for (let i = 0; i < seedStr.length; i += 1) {
    state = (state * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  if (state === 0) state = 0x6d2b79f5;

  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function extractArrayData(payload) {
  if (!payload || typeof payload !== 'object') return [];
  if (Array.isArray(payload.data)) return payload.data;
  if (payload.data && Array.isArray(payload.data.data)) return payload.data.data;
  if (Array.isArray(payload.items)) return payload.items;
  return [];
}

async function apiRequestForUser(tokenPool, apiBaseUrl, userId, method, endpoint, body) {
  const token = await tokenPool.getTokenForUser(userId);
  const url = `${apiBaseUrl.replace(/\/$/, '')}${endpoint}`;
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const rawText = await response.text();
  let payload = null;
  if (rawText) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = rawText;
    }
  }

  return { ok: response.ok, status: response.status, payload };
}

async function simulateCreateSampleGroups({ users, tokenPool, random, counters, apiBaseUrl }) {
  console.log(`Creating ${SAMPLE_GROUPS.length} sample groups with category & tags...`);
  for (const groupDef of SAMPLE_GROUPS) {
    const owner = users[Math.floor(random() * users.length)];
    try {
      const res = await apiRequestForUser(
        tokenPool,
        apiBaseUrl,
        owner.userId,
        'POST',
        '/groups',
        groupDef,
      );
      if (res.ok) {
        counters.groupsCreated += 1;
        console.log(`[OK] POST /groups -> "${groupDef.name}" (${groupDef.category}) by ${owner.email}`);
      } else {
        counters.errors += 1;
        console.warn(`[FAIL ${res.status}] POST /groups -> "${groupDef.name}":`, res.payload);
      }
    } catch (err) {
      counters.errors += 1;
      console.error(`[ERROR] POST /groups -> "${groupDef.name}":`, err.message);
    }
  }
}

async function simulateGroupRecommendationsRound({ users, tokenPool, random, counters, apiBaseUrl }) {
  for (const user of users) {
    if (random() < 0.4) continue;

    const recEndpoint = '/groups/recommendations?limit=5';
    try {
      const recResult = await apiRequestForUser(
        tokenPool,
        apiBaseUrl,
        user.userId,
        'GET',
        recEndpoint,
      );

      if (!recResult.ok) {
        counters.errors += 1;
        console.warn(`[FAIL ${recResult.status}] GET ${recEndpoint} | actor=${user.email}`);
        continue;
      }

      counters.recommendationsQueried += 1;
      const groups = extractArrayData(recResult.payload);
      if (groups.length === 0) continue;

      const topGroup = groups[0];
      const reasons = Array.isArray(topGroup.recommendationReasons)
        ? topGroup.recommendationReasons.join(', ')
        : 'n/a';
      console.log(
        `[REC] actor=${user.email} top="${topGroup.name}" (${topGroup.category || 'OTHER'}) reasons=[${reasons}]`,
      );

      if (topGroup.id && random() < 0.5) {
        const joinEndpoint = `/groups/${topGroup.id}/join-requests`;
        const joinRes = await apiRequestForUser(
          tokenPool,
          apiBaseUrl,
          user.userId,
          'POST',
          joinEndpoint,
        );
        if (joinRes.ok) {
          counters.joinRequestsSent += 1;
        } else {
          counters.errors += 1;
        }
      }
    } catch (err) {
      counters.errors += 1;
      console.error(`[ERROR] ${recEndpoint} | actor=${user.email}:`, err.message);
    }
  }
}

async function run() {
  const options = parseCliOptions();
  const csvContent = await fs.readFile(options.csvArg, 'utf8');
  const csvRows = parseCsv(csvContent).slice(0, options.limit);

  if (options.dryRun) {
    console.log('=== DRY RUN PLAN (simulate-group) ===');
    console.log(`- Users from CSV: ${csvRows.length}`);
    console.log(`- Create sample groups: ${options.createGroups}`);
    console.log(`- Rounds: ${options.rounds}`);
    return;
  }

  const clerkClient = await createClerkClientFromEnv();
  const users = [];

  for (const row of csvRows) {
    if (!row.email) continue;
    const clerkUser = await getClerkUserByEmail(clerkClient, row.email);
    if (clerkUser?.id) {
      users.push({ email: row.email, userId: clerkUser.id });
    }
  }

  if (users.length === 0) {
    throw new Error('No matching Clerk users found from CSV.');
  }

  const random = createSeededRandom(options.seed);
  const counters = {
    groupsCreated: 0,
    recommendationsQueried: 0,
    joinRequestsSent: 0,
    errors: 0,
  };
  const tokenPool = new ClerkSessionTokenPool(clerkClient);

  try {
    if (options.createGroups) {
      await simulateCreateSampleGroups({
        users,
        tokenPool,
        random,
        counters,
        apiBaseUrl: options.apiBaseUrl,
      });
    }

    for (let round = 0; round < options.rounds; round += 1) {
      console.log(`Starting group recommendation round ${round + 1}/${options.rounds}`);
      await simulateGroupRecommendationsRound({
        users,
        tokenPool,
        random,
        counters,
        apiBaseUrl: options.apiBaseUrl,
      });
    }
  } finally {
    await tokenPool.revokeAll();
  }

  console.log('\n=== Group Simulation Summary ===');
  console.log(`- Sample groups created:       ${counters.groupsCreated}`);
  console.log(`- Group recs queried:          ${counters.recommendationsQueried}`);
  console.log(`- Group join requests sent:    ${counters.joinRequestsSent}`);
  console.log(`- Errors:                      ${counters.errors}`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
