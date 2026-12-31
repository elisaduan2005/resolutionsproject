import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { progressWorkbook } from './public/workbook.js';
import { scheduleEvents } from './calendar-sync.mjs';
import { parseDate, addDays } from './public/schedule.js';

const goal = { id:'walk', title:'Walk', start:'2025-12-29', duration:'week', repeat:'flex', category:'Health' };

test('sync includes historical check-ins off schedule without repeating scheduled dates', () => {
  const tracker = { goals:[goal], checks:{ walk:{
    'day:2025-12-29':1, 'day:2025-12-30':1, 'day:2025-12-31':0,
    '2025-12-29':'2026-01-01', 'day:2026-01-08':1
  } } };
  const events = scheduleEvents(tracker);
  assert.deepEqual([...events.values()].map(event => event.start.date).sort(),
    ['2025-12-29','2025-12-30','2026-01-01','2026-01-08']);
  assert.deepEqual(scheduleEvents(tracker),events);
  const daily = scheduleEvents({ ...tracker, goals:[{ ...goal, repeat:'daily' }] });
  assert.equal(daily.size,2);
  assert.ok([...daily.values()].some(event => event.recurrence[0]?.includes('COUNT=7')));
});

test('Excel opens on a Monday-first calendar with the check-in table preserved', async () => {
  const start = parseDate(goal.start);
  const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const days = weekdays.map((_,i) => ({ day:addDays(start,i), completed:i === 3 ? [goal] : [] }));
  const book = progressWorkbook(ExcelJS, [{ start, weekly:true, title:'New Year', weekdays, days }],
    { Health:['#2caf85','#ddf8ee'] }, 'All resolutions');
  const copy = new ExcelJS.Workbook();
  await copy.xlsx.load(await book.xlsx.writeBuffer());
  const [week, list] = copy.worksheets;
  assert.equal(week.getCell('G4').value,'Thu');
  assert.equal(week.getCell('G5').value,1);
  assert.equal(week.getCell('G6').value,'✓  Walk');
  assert.equal(week.getCell('G6').fill.fgColor.argb,'FFDDF8EE');
  assert.equal(list.autoFilter,'A3:D4');
  assert.equal(list.getCell('C4').value,'Walk');
});

test('manual sync restores a cancelled instance only for a managed series and verifies the result', async t => {
  const { openDatabase } = await import('./database.mjs');
  const { createCalendarSync } = await import('./calendar-sync.mjs');
  const db = openDatabase(':memory:');
  await db.exec('CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT)');
  const tracker = { goals:[{ ...goal, repeat:'daily' }] };
  await db.prepare('INSERT INTO accounts VALUES(1,?)').run(JSON.stringify(tracker));
  const [series] = scheduleEvents(tracker).values();
  const items = [
    { ...series, id:'series', htmlLink:'https://www.google.com/calendar/event?eid=test' },
    { id:'cancelled-day', recurringEventId:'series', status:'cancelled', originalStartTime:{ date:goal.start } },
    { id:'unrelated', recurringEventId:'other', status:'cancelled', originalStartTime:{ date:goal.start } }
  ];
  const writes = [];
  const selections = [];
  t.mock.method(globalThis,'fetch',async (url, options) => {
    if (options.method === 'GET') return Response.json({ items });
    if (url.endsWith('/users/me/calendarList/calendar')) {
      selections.push([options.method, JSON.parse(options.body)]);
      return Response.json({ selected:true });
    }
    if (options.method === 'DELETE') {
      writes.push(['DELETE',url]);
      items.splice(items.findIndex(item => url.endsWith('/'+item.id)),1);
      return new Response(null,{status:204});
    }
    writes.push([options.method,url,JSON.parse(options.body)]);
    items[1].status = 'confirmed';
    return Response.json(items[1]);
  });
  const sync = await createCalendarSync(db, {
    enabled:true, openCalendarToken:x=>x, sealCalendarToken:x=>x,
    exchangeGoogleToken:async () => Response.json({ access_token:'mock' })
  });
  await sync.configure(1,'subject','mock');
  await db.exec("UPDATE calendar_exports SET calendar_id='calendar'");
  async function run(restore) {
    await sync.toggle(1,true,restore);
    for (let attempt=0; attempt<60; attempt++) {
      await new Promise(resolve=>setTimeout(resolve,20));
      const state = await sync.status(1);
      assert.equal(state.error,'');
      if (!state.pending) return state.receipt;
    }
    assert.fail('Sync did not finish');
  }
  assert.equal((await run(false)).restored,0);
  assert.equal(writes.length,0);
  assert.deepEqual(selections, [['PATCH', { selected:true, hidden:false }]]);
  await db.prepare('UPDATE accounts SET tracker=? WHERE id=1').run(JSON.stringify({ ...tracker, checks:{} }));
  sync.kick();
  for (let i=0; i<60 && (await sync.status(1)).pending; i++) await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal((await sync.status(1)).pending,false);
  assert.equal(selections.length,1);
  const receipt = await run(true);
  assert.equal(receipt.restored,1);
  assert.equal(receipt.count,1);
  assert.equal(writes.length,1);
  assert.equal(writes[0][0],'PATCH');
  assert.match(writes[0][1],/events\/cancelled-day$/);
  assert.equal(writes[0][2].start.date,goal.start);
  assert.equal(writes[0][2].status,'confirmed');
  await db.prepare('UPDATE accounts SET tracker=? WHERE id=1').run(JSON.stringify({goals:[],checks:{}}));
  sync.kick();
  for (let i=0; i<60 && (await sync.status(1)).pending; i++) await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal((await sync.status(1)).pending,false);
  assert.equal(writes.length,2);
  assert.equal(writes[1][0],'DELETE');
  assert.match(writes[1][1],/events\/series$/);
  assert.ok(items.some(item => item.id === 'unrelated'));
});

test('previously hidden completed goals are removed from existing synced calendars', async t => {
  const {openDatabase} = await import('./database.mjs');
  const {createCalendarSync} = await import('./calendar-sync.mjs');
  const {createFriends} = await import('./friends.mjs');
  const db = openDatabase(':memory:');
  await db.exec('CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT)');
  const tracker = {goals:[{...goal,repeat:'daily'}],checks:{}};
  await db.prepare('INSERT INTO accounts VALUES(1,?)').run(JSON.stringify(tracker));
  const friends = await createFriends(db);
  const options = {openCalendarToken:x=>x,sealCalendarToken:x=>x,
    exchangeGoogleToken:async()=>Response.json({access_token:'test'})};
  const old = await createCalendarSync(db,{...options,enabled:false});
  await old.configure(1,'subject','mock');
  await old.toggle(1,true,false);
  await db.exec("UPDATE calendar_exports SET calendar_id='calendar',synced_revision=revision");
  await db.prepare('INSERT INTO hidden_completions VALUES(1,?)').run(JSON.stringify([1,goal.id,'2026-01-04']));
  const items = [{...scheduleEvents(tracker).values().next().value,id:'old-series'}];
  const deleted = [];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if (options.method === 'GET') return Response.json({items});
    if (options.method === 'DELETE') {
      deleted.push(url);
      items.pop();
      return new Response(null,{status:204});
    }
    return Response.json({selected:true});
  });
  const sync = await createCalendarSync(db,{...options,enabled:true,hiddenPersonal:friends.hiddenPersonal});
  for (let i=0; i<60 && (await sync.status(1)).pending; i++) await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(deleted.length,1);
  assert.match(deleted[0],/events\/old-series$/);
  assert.equal((await sync.status(1)).pending,false);
});
