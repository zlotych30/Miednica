import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {ensureRadioBanTables} from '../src/storage/radio-moderation.mjs';

const names=['0001_radio_heartbeat_schema','0002_radio_moderation_schema','0003_radio_skip_schema','0004_radio_pairing_schema','0005_clue_wallet_schema'];
test('combined migrations preserve populated legacy data and are repeatable',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE radio_queue(id INTEGER PRIMARY KEY); CREATE TABLE clue_skip_balances(token_hash TEXT PRIMARY KEY,balance INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL); INSERT INTO radio_queue VALUES(1); INSERT INTO clue_skip_balances VALUES(\'wallet\',3,100)');
  const apply=()=>{for(const name of names)db.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));};
  apply();
  const DB={prepare(sql){let args=[];return {bind(...values){args=values;return this;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:db.prepare(sql).run(...args)};}};}};
  await ensureRadioBanTables({DB});
  if(!db.prepare('PRAGMA table_info(clue_skip_balances)').all().some(c=>c.name==='hard_balance'))db.exec('ALTER TABLE clue_skip_balances ADD COLUMN hard_balance INTEGER NOT NULL DEFAULT 0');
  db.exec("UPDATE radio_queue SET queue_position=42; UPDATE clue_skip_balances SET hard_balance=1; UPDATE radio_plugin_status SET listener_count=5; UPDATE radio_listener_status SET has_listeners=0; INSERT INTO radio_plugin_events(message,created_at) VALUES ('event',100); INSERT INTO radio_plugin_listener_events(message,created_at) VALUES ('listener',100); INSERT INTO radio_plugin_pairings VALUES ('hash','client-test-123',100); INSERT INTO radio_plugin_nicks VALUES ('hash','Player One'); INSERT INTO radio_plugin_revocations VALUES ('revoked',100); INSERT INTO radio_skip_votes VALUES ('client-test-123','abcdefghijk',100,101); INSERT INTO radio_banned_tracks VALUES ('abcdefghijk','Track',NULL,'admin',100); INSERT INTO radio_ban_history(video_id,title,action,actor_role,created_at) VALUES ('abcdefghijk','Track','ban','admin',100)");
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name);
  const snapshot=()=>tables.map(name=>[name,db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]);
  const before=snapshot();
  apply();
  assert.deepEqual(snapshot(),before);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.equal(db.prepare('SELECT queue_position FROM radio_queue').get().queue_position,42);
  assert.equal(db.prepare('SELECT balance FROM clue_skip_balances').get().balance,3);
  assert.equal(db.prepare('SELECT hard_balance FROM clue_skip_balances').get().hard_balance,1);
  for(const name of ['idx_radio_ban_history_created','idx_radio_skip_votes_track'])assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name=?").get(name));
  console.log('COMBINED_D1_MIGRATION_AUDIT',JSON.stringify({migrations:names.length,tables:tables.length,integrity:'ok',dataPreserved:true}));
 }finally{db.close();}
});
