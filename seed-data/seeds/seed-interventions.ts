import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import * as dotenv from 'dotenv';

const ROOT_DIR = path.resolve(__dirname, '../..');

function loadEnv() {
  const candidates = [
    path.join(ROOT_DIR, 'apps/emotion-intelligence-service/.env.local'),
    path.join(ROOT_DIR, 'apps/emotion-intelligence-service/.env'),
    path.join(ROOT_DIR, '.env.local'),
    path.join(ROOT_DIR, '.env'),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

interface EmergencyHotlineSeed {
  organizationName: string;
  hotlineNumber: string;
  is247?: boolean;
  operatingHours?: string;
  operatingHoursConfig?: {
    is247?: boolean;
    startTime?: string;
    endTime?: string;
    daysOfWeek?: number[];
    timezone?: string;
    displayNote?: string;
  };
  description?: string;
  websiteUrl?: string;
  isPrimary?: boolean;
  isActive?: boolean;
  displayOrder?: number;
}

interface InterventionResourceSeed {
  title: string;
  description: string;
  targetRiskLevels: string[];
  mediaType: string;
  mediaUrl: string;
  sourceOrganization?: string;
  referenceUrl?: string;
  thumbnailUrl?: string;
  isActive?: boolean;
  priority?: number;
}

const HOTLINES_PATH = path.join(ROOT_DIR, 'seed-data/data/emergency-hotlines.json');
const RESOURCES_PATH = path.join(ROOT_DIR, 'seed-data/data/intervention-resources.json');

function readJsonArray<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Seed data file not found: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error(`Expected JSON array in ${filePath}`);
  }
  return parsed as T[];
}

function normalizeUrl(url?: string): string | undefined {
  if (!url) return url;
  return url.trim().replace(/^<+|>+$/g, '');
}

async function main() {
  loadEnv();

  const reset = process.argv.includes('--reset');
  const mongoUri =
    process.env.EMOTION_MONGO_URI ||
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    'mongodb://127.0.0.1:27017/emotion_intelligence_service?directConnection=true';

  const hotlines = readJsonArray<EmergencyHotlineSeed>(HOTLINES_PATH);
  const resources = readJsonArray<InterventionResourceSeed>(RESOURCES_PATH);

  console.log(`[seed-interventions] Connecting to MongoDB...`);
  const conn = await mongoose.createConnection(mongoUri).asPromise();

  try {
    const hotlineCol = conn.collection('emergency_hotlines');
    const resourceCol = conn.collection('intervention_resources');
    const now = new Date();

    if (reset) {
      const [hDel, rDel] = await Promise.all([
        hotlineCol.deleteMany({}),
        resourceCol.deleteMany({}),
      ]);
      console.log(
        `[--reset] Deleted ${hDel.deletedCount} emergency_hotlines and ${rDel.deletedCount} intervention_resources.`,
      );
    }

    let hotlinesUpserted = 0;
    for (const h of hotlines) {
      await hotlineCol.updateOne(
        { hotlineNumber: h.hotlineNumber },
        {
          $set: {
            organizationName: h.organizationName,
            hotlineNumber: h.hotlineNumber,
            is247: h.is247 ?? true,
            operatingHours: h.operatingHours ?? '24/7',
            operatingHoursConfig: h.operatingHoursConfig,
            description: h.description,
            websiteUrl: normalizeUrl(h.websiteUrl),
            isPrimary: h.isPrimary ?? false,
            isActive: h.isActive ?? true,
            displayOrder: h.displayOrder ?? 0,
            updatedAt: now,
          },
          $setOnInsert: {
            createdAt: now,
          },
        },
        { upsert: true },
      );
      hotlinesUpserted++;
    }

    let resourcesUpserted = 0;
    for (const r of resources) {
      const cleanMediaUrl = normalizeUrl(r.mediaUrl);
      if (!cleanMediaUrl) {
        throw new Error(`Missing mediaUrl for intervention resource "${r.title}"`);
      }
      await resourceCol.updateOne(
        { title: r.title },
        {
          $set: {
            title: r.title,
            description: r.description,
            targetRiskLevels: r.targetRiskLevels,
            mediaType: r.mediaType,
            mediaUrl: cleanMediaUrl,
            sourceOrganization: r.sourceOrganization,
            referenceUrl: normalizeUrl(r.referenceUrl),
            thumbnailUrl: normalizeUrl(r.thumbnailUrl),
            isActive: r.isActive ?? true,
            priority: r.priority ?? 0,
            updatedAt: now,
          },
          $setOnInsert: {
            createdAt: now,
          },
        },
        { upsert: true },
      );
      resourcesUpserted++;
    }

    const [totalHotlines, totalResources] = await Promise.all([
      hotlineCol.countDocuments(),
      resourceCol.countDocuments(),
    ]);

    console.log('\n================================================================');
    console.log('  SEED INTERVENTIONS HOAN TAT!');
    console.log(`  - emergency_hotlines: upserted ${hotlinesUpserted} (total: ${totalHotlines})`);
    console.log(`  - intervention_resources: upserted ${resourcesUpserted} (total: ${totalResources})`);
    console.log('================================================================');
  } finally {
    await conn.close();
  }
}

main().catch((err) => {
  console.error('[seed-interventions] Seed failed:', err);
  process.exit(1);
});
