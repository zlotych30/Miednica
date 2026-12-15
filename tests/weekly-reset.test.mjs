import test from 'node:test';
import assert from 'node:assert/strict';
import {handleWeeklyReset} from '../src/routes/weekly-reset.mjs';
test('weekly reset requires admin before database writes',async()=>{
 const url=new URL('https://example.test/api/admin/clan/weekly-reset');
 const r=await handleWeeklyReset(new Request(url,{method:'POST',body:'{}'}),{},url);
 assert.equal(r.status,401);
 assert.equal(await handleWeeklyReset(new Request(url),{},url),null);
});
