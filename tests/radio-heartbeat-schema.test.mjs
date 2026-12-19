import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

test('heartbeat schema is idempotent and preserves existing plugin events and status',()=>{
 const source=readFileSync(new URL('../src/routes/radio-listeners.mjs',import.meta.url),'utf8');
 const statements=[...source.matchAll(/prepare\("((?:CREATE TABLE IF NOT EXISTS|INSERT OR IGNORE INTO)[^"]+)"\)/g)].map(m=>m[1]);
 assert.equal(statements.length,6);
 const db=new DatabaseSync(':memory:');
 try{
  for(const sql of statements)db.exec(sql);
  db.exec("UPDATE radio_plugin_status SET listener_count=25 WHERE id=1; UPDATE radio_listener_status SET has_listeners=0 WHERE id=1; INSERT INTO radio_plugin_events(message,created_at) VALUES ('existing',123); INSERT INTO radio_plugin_listener_events(message,created_at) VALUES ('listener',456)");
  for(const sql of statements)db.exec(sql);
  assert.equal(db.prepare('SELECT listener_count FROM radio_plugin_status WHERE id=1').get().listener_count,25);
  assert.equal(db.prepare('SELECT has_listeners FROM radio_listener_status WHERE id=1').get().has_listeners,0);
  assert.equal(db.prepare('SELECT message FROM radio_plugin_events').get().message,'existing');
  assert.equal(db.prepare('SELECT message FROM radio_plugin_listener_events').get().message,'listener');
 }finally{db.close();}
});

test('heartbeat migration works on fresh and populated SQLite databases',()=>{
 const migration=readFileSync(new URL('../migrations/0001_radio_heartbeat_schema.sql',import.meta.url),'utf8');
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(migration);
  assert.equal(db.prepare('SELECT listener_count FROM radio_plugin_status WHERE id=1').get().listener_count,0);
  assert.equal(db.prepare('SELECT has_listeners FROM radio_listener_status WHERE id=1').get().has_listeners,1);
  db.exec("UPDATE radio_plugin_status SET listener_count=15 WHERE id=1; UPDATE radio_listener_status SET has_listeners=0 WHERE id=1; INSERT INTO radio_plugin_events(message,created_at) VALUES ('old',123); INSERT INTO radio_plugin_listener_events(message,created_at) VALUES ('old listener',456)");
  db.exec(migration);
  assert.equal(db.prepare('SELECT listener_count FROM radio_plugin_status WHERE id=1').get().listener_count,15);
  assert.equal(db.prepare('SELECT has_listeners FROM radio_listener_status WHERE id=1').get().has_listeners,0);
  assert.equal(db.prepare('SELECT message FROM radio_plugin_events').get().message,'old');
  assert.equal(db.prepare('SELECT message FROM radio_plugin_listener_events').get().message,'old listener');
 }finally{db.close();}
});
