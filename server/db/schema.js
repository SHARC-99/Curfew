import { execRaw, query, queryOne } from './index.js';
import { randomUUID } from 'node:crypto';

export async function runMigrations() {
  const statements = [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email_hash TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      is_globally_banned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS communities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      code_6_digit TEXT UNIQUE NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'public',
      topic TEXT NOT NULL DEFAULT 'chilling',
      emoji TEXT NOT NULL DEFAULT '🌙',
      tint TEXT NOT NULL DEFAULT 'indigo',
      max_members INTEGER NOT NULL DEFAULT 50,
      creator_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS community_members (
      community_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (community_id, user_id)
    )`,

    `CREATE TABLE IF NOT EXISTS community_bans (
      id TEXT PRIMARY KEY,
      community_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      banned_by TEXT NOT NULL,
      ban_type TEXT NOT NULL,
      alias_at_ban TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      expires_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (community_id, user_id)
    )`,

    `CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      reported_user_id TEXT,
      snapshot_text TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS cab_cards (
      id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL,
      creator_name TEXT NOT NULL,
      creator_block TEXT NOT NULL,
      creator_phone TEXT,
      direction TEXT NOT NULL,
      location_id TEXT NOT NULL,
      location_label TEXT NOT NULL,
      landmark TEXT NOT NULL DEFAULT '',
      departure_time TEXT NOT NULL,
      buffer_minutes INTEGER NOT NULL DEFAULT 30,
      seats_needed INTEGER NOT NULL,
      seats_joined INTEGER NOT NULL DEFAULT 0,
      gender_pref TEXT NOT NULL DEFAULT 'any',
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS cab_requests (
      id TEXT PRIMARY KEY,
      cab_id TEXT NOT NULL,
      requester_id TEXT NOT NULL,
      requester_name TEXT NOT NULL,
      requester_block TEXT NOT NULL,
      requester_phone TEXT,
      seats_requested INTEGER NOT NULL DEFAULT 1,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      UNIQUE (cab_id, requester_id)
    )`,

    `CREATE TABLE IF NOT EXISTS connect_events (
      id TEXT PRIMARY KEY,
      host_id TEXT NOT NULL,
      host_label TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'hangout',
      venue TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      max_spots INTEGER,
      external_link TEXT NOT NULL DEFAULT '',
      contact_info TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS event_rsvps (
      event_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (event_id, user_id)
    )`,

    `CREATE TABLE IF NOT EXISTS event_updates (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS food_stalls (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      stall_name TEXT NOT NULL,
      seller_name TEXT NOT NULL,
      seller_phone TEXT,
      delivery_blocks_json TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      is_open INTEGER NOT NULL DEFAULT 1,
      auto_close_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS food_items (
      id TEXT PRIMARY KEY,
      stall_id TEXT NOT NULL,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      in_stock INTEGER NOT NULL DEFAULT 1
    )`,

    `CREATE TABLE IF NOT EXISTS food_orders (
      id TEXT PRIMARY KEY,
      stall_id TEXT NOT NULL,
      buyer_id TEXT NOT NULL,
      buyer_name TEXT NOT NULL,
      buyer_block TEXT NOT NULL,
      buyer_phone TEXT,
      items_json TEXT NOT NULL,
      total_price INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    )`,
  ];

  for (const stmt of statements) {
    await execRaw(stmt);
  }

  await seedInitialCampusRooms();
}

// Seed a few welcoming starter public communities only on a brand-new empty DB
async function seedInitialCampusRooms() {
  const existing = await queryOne('SELECT id FROM communities LIMIT 1');
  if (existing) return;

  const now = new Date().toISOString();
  const starterRooms = [
    {
      name: 'Night Owls Lounge',
      description: 'Random 2 AM thoughts, hostel banter, and zero judgement.',
      code: '704219',
      topic: 'chilling',
      emoji: '🌙',
      tint: 'indigo',
      max: 250,
    },
    {
      name: 'Hostel Chai & Gossip',
      description: 'What is happening on campus right now? Spill responsibly.',
      code: '518392',
      topic: 'hostel',
      emoji: '🫖',
      tint: 'amber',
      max: 100,
    },
    {
      name: 'Exam Survival Club',
      description: 'All-nighter panic, last-minute doubts, and moral support.',
      code: '339104',
      topic: 'exams',
      emoji: '📚',
      tint: 'rose',
      max: 100,
    },
    {
      name: 'Late Night Gaming Lobby',
      description: 'Valorant, FIFA, Chess, BGMI — drop lobbies & find teammates.',
      code: '882410',
      topic: 'gaming',
      emoji: '🎮',
      tint: 'mint',
      max: 100,
    },
  ];

  for (const r of starterRooms) {
    await query(
      `INSERT INTO communities (id, name, description, code_6_digit, visibility, topic, emoji, tint, max_members, creator_id, created_at)
       VALUES ($1, $2, $3, $4, 'public', $5, $6, $7, $8, 'system', $9)`,
      [randomUUID(), r.name, r.description, r.code, r.topic, r.emoji, r.tint, r.max, now]
    );
  }
  console.log('[DB] Seeded 4 starter public communities');
}
