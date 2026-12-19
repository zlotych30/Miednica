-- Synthetic state, only for the disposable local native Worker test.
INSERT INTO radio_queue (id,video_id,title,status,created_at) VALUES
 (1,'abcdefghijk','Fixture A','playing',100),
 (2,'lmnopqrstuv','Fixture B','queued',101),
 (3,'12345678901','Fixture C','queued',102);
UPDATE radio_state SET current_queue_id=1,video_id='abcdefghijk',started_at=123,updated_at=123 WHERE id=1;
INSERT INTO admin_sessions (token_hash,expires_at) VALUES ('2fb6e9af013951e6781b6ebaa221cb130d27d0444ce5071d00abadbc9be9cf89', (unixepoch()+3600)*1000);
