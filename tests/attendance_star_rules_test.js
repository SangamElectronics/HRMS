/* Phase 23 Attendance Star rules: dummy-data regression checks. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const sb={console,Date,Math,Promise,JSON,Object,String,Number,isNaN,Array};sb.window=sb;sb.HR={};vm.createContext(sb);
const load=f=>vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),sb,{filename:f});
load('js/core/utils.js');
const settings={'attendance.weeklyOff':'Sunday','attendance.lateGrace':5,'attendance.earlyGrace':5,'attendance.trustWoFlag':'true'};
sb.HR.settings={get:k=>settings[k]};sb.HR.registerModule=()=>{};
const employees=['A001','A002','A003'].map(empCode=>({empCode,name:empCode,shift:'GS',active:true,joinDate:'2020-01-01'}));
const store={shifts:[{code:'GS',start:'09:00',end:'18:00',fullMin:480,halfMin:240,active:true}],holidays:[],employees,leave_types:[],leave_requests:[],leave_opening:[],attendance:[]};
sb.HR.data={all:n=>Promise.resolve(store[n]||[])};
['js/modules/attendance_rules.js','js/modules/leave_rules.js','js/modules/register.js','js/modules/eom_rules.js'].forEach(load);
const A=sb.HR.attendance,E=sb.HR.eom;let failed=0;
function ok(v,label){console.log((v?'PASS ':'FAIL ')+label);if(!v)failed++;}
function rec(empCode,date,inTime,outTime){return {empCode,name:empCode,date,shift:'GS',inDate:date,inTime,outDate:date,outTime,flag1:'PR',flag2:'PR',active:true};}
(async()=>{
 const ctx=await A.context(),leave=await sb.HR.leave.load(),opts=Object.assign(E.options(),{top:2});
 const day=[rec('A001','2026-10-05','09:03','18:00'),rec('A002','2026-10-05','09:01','18:00'),rec('A003','2026-10-05','09:01','19:00')].map(r=>A.compute(r,ctx));
 ok(E.dailyStars(day,leave,opts).map(x=>x.empCode).join(',')==='A003,A002','star order uses arrival offset, then extra work');
 const sun=A.compute(rec('A001','2026-10-04','09:20','18:00'),ctx);ok(sun.status==='FULL_DAY'&&sun.lateMin===20,'weekly-off work is still late checked');
 store.holidays=[{date:'2026-10-07',type:'WAIVE',active:true}];const waive=A.compute(rec('A001','2026-10-07','09:40','17:00'),await A.context());ok(waive.lateMin===0&&waive.earlyMin===0,'WAIVE holiday still waives late and early');
 store.holidays=[];store.attendance=[];
 for(let d=1;d<=31;d++){const date='2026-10-'+String(d).padStart(2,'0');for(const emp of employees){const noPunch=emp.empCode==='A003'&&date==='2026-10-04';const x=A.compute(rec(emp.empCode,date,noPunch?'':'09:00',noPunch?'':'18:00'),ctx);x.active=true;store.attendance.push(x);}}
 const month=E.month(await sb.HR.register.build('2026-10')),a=month.rows.find(x=>x.empCode==='A001'),c=month.rows.find(x=>x.empCode==='A003');
 ok(a.weeklyOff===0&&a.full===31&&a.expected===31,'worked weekly offs count as worked days');ok(c.weeklyOff===1,'no-punch weekly off remains weekly off');
 console.log(failed?failed+' FAILED':'ALL PASSED');process.exit(failed?1:0);
})().catch(e=>{console.error(e.stack);process.exit(1);});
