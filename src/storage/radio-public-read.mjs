// Public fields already exposed by GET /api/radio. No identity, wallet,
// per-client flags or listener count; those remain authoritative per request.
export async function readPublicRadioSnapshot(db){
  const state=await db.prepare("SELECT s.current_queue_id, s.video_id, s.started_at, q.title, q.thumbnail_url, q.requested_by FROM radio_state s LEFT JOIN radio_queue q ON q.id = s.current_queue_id WHERE s.id = 1").first();
  const {results:queue}=await db.prepare("SELECT q.id, q.video_id AS videoId, q.title, q.thumbnail_url AS thumbnailUrl, q.requested_by AS requestedBy, q.created_at AS createdAt, (SELECT COUNT(*) FROM radio_queue_skip_votes v WHERE v.queue_id = q.id) AS skipVoteCount FROM radio_queue q WHERE q.status = 'queued' AND NOT EXISTS (SELECT 1 FROM radio_banned_tracks b WHERE b.video_id = q.video_id) ORDER BY COALESCE(q.queue_position, q.id) ASC, q.id ASC LIMIT 30").all();
  const skipVotes=state?.video_id?await db.prepare("SELECT COUNT(*) AS count FROM radio_skip_votes WHERE video_id = ? AND started_at = ?").bind(state.video_id,state.started_at).first():null;
  return {state:state||null,queue,skipVotes};
}
