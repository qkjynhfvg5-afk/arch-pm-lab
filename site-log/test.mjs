// Run: node --test site-log/   (synthetic data only; never commit a real chat)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('index.html',import.meta.url),'utf8');
const core=/<script id="core">([\s\S]*?)<\/script>/.exec(html)[1];
const {activities,parseChat,toEntries,classify,labour,openZip,makeXlsx}=new Function(core+';return{activities,parseChat,toEntries,classify,labour,openZip,makeXlsx}')();

test('Android format, notices skipped, multi-line kept',()=>{
  const {messages:m}=parseChat('13/03/2026, 14:05 - Ada created group "Site: A"\n13/03/2026, 14:06 - Ada: first\nsecond: line\n13/03/2026, 14:07 - Ada: IMG-1.jpg (file attached)\nEast wall');
  assert.equal(m.length,2);assert.equal(m[0].date,'2026-03-13');assert.equal(m[0].text,'first\nsecond: line');
  assert.deepEqual(m[1].files,['IMG-1.jpg']);assert.equal(m[1].text,'East wall');
});
test('iPhone format with hidden characters and 12-hour clock',()=>{
  const {messages:m}=parseChat('\u200e[3/14/26, 2:05:33\u202fPM] ~\u00a0Bola: Slab cast\r\n[3/14/26, 12:01:00\u202fAM] Bola: \u200e<attached: 0001-PHOTO.jpg>');
  assert.equal(m[0].date,'2026-03-14');assert.equal(m[0].time,'14:05');assert.equal(m[1].time,'00:01');assert.deepEqual(m[1].files,['0001-PHOTO.jpg']);
});
test('ambiguous dates use the order that runs forward',()=>{
  assert.equal(parseChat('01/02/2026, 10:00 - A: x\n03/02/2026, 10:00 - A: x\n01/03/2026, 10:00 - A: x').order,'dmy');
  assert.equal(parseChat('2/1/26, 10:00 AM - A: x\n2/3/26, 10:00 AM - A: x\n3/1/26, 10:00 AM - A: x').order,'mdy');
  assert.equal(parseChat('01/02/2026, 10:00 - A: x').sure,false);
});
test('sorting',()=>{
  for(const [t,c] of [
    ['600 bags of cement delivered','Materials'],['Cement has not arrived','Delays and issues'],['Heavy rain, work stopped','Delays and issues'],
    ['It rained last night','Weather'],['Please ensure columns are cured','Instructions'],['When is the granite coming?','Queries'],
    ['Tomorrow we will cast the slab','Planned work'],['First floor slab cast','Progress'],['No accident today','Safety'],
    ['Blockwork ongoing, no delays','Progress'],['12 masons and 5 labourers','Labour'],['No diesel for the generator','Delays and issues'],
    ['Inspected columns, honeycomb at C3','Quality'],['Payment approved','Money and approvals'],['Block B','To sort']]) assert.equal(classify(t),c,t);
});
test('a report splits into sections; small talk is left out',()=>{
  const e=toEntries(parseChat('13/03/2026, 14:05 - A: *Daily report*\nWork done:\n- Lintels on Block B\n- Stairs\nChallenges:\n- Low voltage\n13/03/2026, 15:00 - B: Noted sir 👍').messages);
  assert.equal(e.length,3);assert.equal(e[0].cat,'Progress');assert.equal(e[0].text,'Lintels on Block B\nStairs');assert.equal(e[1].cat,'Delays and issues');assert.equal(e[2].skip,true);
});
const report=(d,sent,pct)=>`[${sent}/10/2026, 6:50:00\u202fPM] Kim: **Project: X **\n*Report No*: *X_ WK1/DAY${d}*\n*Date*:*[${d}*- **10 - *2026]*\n**Weather : **Rainy **\n\n **TASKS EXECUTED @Block A* \n\nInstallation of beam steel\n in 1st phase- ( ${pct}%)${' '.repeat(60)}Casting of slab - 2/4 (50%)\n${' '.repeat(80)}*@Block B*   \n\nCuring.- Ongoing\n${' '.repeat(80)}*Nextday Forecast *** \n\n*Block A*.\n\nCuring of slab`;
test('structured daily report: areas, wrapped lines, forecast, percentages',()=>{
  const e=toEntries(parseChat(report('06','06',40)+'\n'+report('07','07',30).replace('Installation of beam','Continuation of beam')).messages);
  assert.deepEqual(e.slice(0,4).map(x=>[x.cat,x.area]),[['Weather',undefined],['Progress','Block A'],['Progress','Block B'],['Planned work','Block A']]);
  assert.equal(e[1].items[0],'Installation of beam steel in 1st phase- ( 40%)');assert.equal(e[1].items.length,2);
  const a=activities(e).find(x=>/beam steel/i.test(x.name));assert.equal(a.pts.length,2);assert.equal(a.status,'Went down');assert.deepEqual([a.start,a.pct],[40,30]);
});
test('late report moves to its date; a repeated date is flagged instead',()=>{
  const late=toEntries(parseChat(report('06','07',40)).messages);assert.equal(late[0].date,'2026-10-06');
  const rep=toEntries(parseChat(report('06','06',40)+'\n'+report('06','07',50)).messages).filter(e=>e.flag);assert.equal(rep[0].date,'2026-10-07');assert.match(rep[0].flag,/dated 06\/10\/2026/);
});
test('iPhone notices are dropped, photo runs grouped, mentions ignored, prose kept whole',()=>{
  const h='[13/03/2026, 9:00:00\u202fAM] ';
  const e=toEntries(parseChat(['\u200e'+h+'Ada: \u200eAda added Bola.',h+'Ada: i’ve said it. my position has not changed','\u200e'+h+'Ada: PICS: Trimming','\u200e'+h+'Ada: \u200eimage omitted','\u200e'+h+'Ada: \u200evideo omitted',h+'Bola: Thank you @\u2068Engr. Delay Issues\u2069',h+'Bola: We met the client.\nThe slab was cast.'].join('\r\n')).messages);
  assert.equal(e.length,4);assert.equal(e[1].media,2);assert.equal(e[2].skip,true);assert.equal(e[2].text,'Thank you @Engr. Delay Issues');assert.equal(e[3].text,'We met the client.\nThe slab was cast.');
});
test('labour takes the highest per trade and does not double count totals',()=>{
  const L=(...t)=>labour(t.map(text=>({text,cat:'Labour'})));
  assert.deepEqual(L('8 masons, 12 labourers','Masons: 10','Total workers: 22'),{trades:{masons:10,labourers:12},total:22});
  assert.equal(L('Masons: 8 Labourers: 14').total,22);assert.equal(L('3 masons absent').total,0);assert.equal(L('25 workers on site').total,25);
});
test('correction keys survive a newer export and separate identical messages',()=>{
  const a='13/03/2026, 14:05 - A: same\n13/03/2026, 14:05 - A: same',k=s=>parseChat(s).messages.map(m=>m.key);
  assert.notEqual(k(a)[0],k(a)[1]);assert.deepEqual(k(a+'\n14/03/2026, 09:00 - A: new').slice(0,2),k(a));
});
test('xlsx can be opened by our own zip reader and is escaped',async()=>{
  const z=await openZip(makeXlsx([{name:'S',widths:[10],rows:[['Head'],['<a> & =1+1\u0001'],[{date:'2026-01-31'}]]}]));
  const x=await(await z.read('sheet1.xml')).text();assert.match(x,/&lt;a&gt; &amp; =1\+1</);assert.match(x,/<v>46053<\/v>/);
});
