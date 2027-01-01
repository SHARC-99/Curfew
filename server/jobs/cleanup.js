import { query } from '../db/index.js';
import { getCurfewStatus } from '../config.js';
import { wipeAllCurfewChats } from '../store/ephemeralStore.js';

let lastWipedSession = null;
let lastWarnedSession = null;

// Runs every minute to:
// 1. Broadcast 3:55 AM warning & execute 4:00 AM ephemeral chat wipe (ONLY chats + aliases disappear!)
// 2. Auto-expire old cabs, ended connect events, closed food stalls, expired temp bans
// 3. Auto-wipe temporary phone numbers on expired cabs & closed stalls
export function startCleanupScheduler(io) {
  const tick = async () => {
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const status = getCurfewStatus(now);

      // 3:55 AM 5-minute warning
      if (status.isOpen && status.msUntilChange <= 5 * 60 * 1000 && lastWarnedSession !== status.sessionKey) {
        lastWarnedSession = status.sessionKey;
        io.emit('curfew:warning', {
          message: '5 minutes until 4:00 AM wipe! All room chats vanish cleanly at 4 AM.',
          msLeft: status.msUntilChange,
        });
      }

      // 4:00 AM curfew close wipe (disconnects chat rooms, purges ONLY ephemeral Redis messages & aliases)
      if (!status.naturallyOpen && status.devOverride !== 'open' && lastWipedSession !== status.sessionKey) {
        lastWipedSession = status.sessionKey;
        await wipeAllCurfewChats();
        io.emit('curfew:wiped', {
          message: 'It is 4:00 AM! Tonight’s chats have vanished cleanly. See you at 7:00 PM!',
          curfew: status,
        });
      }

      // Auto-expire cabs 2 hours after departure & wipe temporary phone numbers
      const cabCutoff = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
      await query(
        `UPDATE cab_cards SET status = 'expired', creator_phone = NULL
         WHERE status IN ('open', 'full') AND departure_time <= $1`,
        [cabCutoff]
      );
      await query(
        `UPDATE cab_requests SET requester_phone = NULL
         WHERE cab_id IN (SELECT id FROM cab_cards WHERE status IN ('expired', 'closed'))
           AND requester_phone IS NOT NULL`
      );

      // Auto-close stale food stalls past their auto_close_at & wipe phone numbers
      await query(
        `UPDATE food_stalls SET is_open = 0, seller_phone = NULL
         WHERE is_open = 1 AND auto_close_at <= $1`,
        [nowIso]
      );
      await query(
        `UPDATE food_orders SET buyer_phone = NULL
         WHERE stall_id IN (SELECT id FROM food_stalls WHERE is_open = 0)
           AND buyer_phone IS NOT NULL`
      );

      // Clean up expired temporary bans
      await query(
        `DELETE FROM community_bans WHERE ban_type = 'temporary' AND expires_at IS NOT NULL AND expires_at <= $1`,
        [nowIso]
      );

      // Clean up ended connect events older than 12 hours
      const eventCutoff = new Date(now.getTime() - 12 * 60 * 60 * 1000).toISOString();
      await query(
        `DELETE FROM event_updates WHERE event_id IN (SELECT id FROM connect_events WHERE ends_at <= $1)`,
        [eventCutoff]
      );
      await query(
        `DELETE FROM event_rsvps WHERE event_id IN (SELECT id FROM connect_events WHERE ends_at <= $1)`,
        [eventCutoff]
      );
      await query(`DELETE FROM connect_events WHERE ends_at <= $1`, [eventCutoff]);
    } catch (err) {
      console.error('[Cleanup Cron] Error:', err.message);
    }
  };

  // Run once shortly after boot, then every 60s
  setTimeout(tick, 5000);
  const timer = setInterval(tick, 60_000);
  return () => clearInterval(timer);
}
