/* Compare HRMS rules with a saved Attendance Star workbook. Read-only; nothing is stored or committed.
   Run: node tests/compare_with_workbook.js "C:\\path\\Attendance_Star.xlsm" 2026-10 */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const file=process.argv[2],month=process.argv[3];
if(!file||!/^[0-9]{4}-[0-9]{2}$/.test(month||'')){console.log('Usage: node tests/compare_with_workbook.js <Attendance_Star.xlsm> <YYYY-MM>');process.exit(2);}
const root=path.join(__dirname,'..'),XLSX=require(path.join(root,'lib/xlsx.full.min.js'));
const wb=XLSX.read(fs.readFileSync(file),{type:'buffer'}),sh=n=>XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:true,defval:null,blankrows:true});
const sb={console,Date,Math,Promise,JSON,Object,String,Number,isNaN,Array};sb.window=sb;sb.HR={};vm.createContext(sb);
const load=f=>vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),sb,{filename:f});load('js/core/utils.js');
const S=sh('Settings'),setv=label=>{const r=S.find(x=>String(x[0]||'').indexOf(label)===0);return r?r[1]:undefined;};
const DAY={mon:'Monday',tue:'Tuesday',wed:'Wednesday',thu:'Thursday',fri:'Friday',sat:'Saturday',sun:'Sunday'};
const SET={'attendance.weeklyOff':DAY[String(setv('Default weekly off')||'Sun').toLowerCase().slice(0,3)]||'Sunday','attendance.lateGrace':setv('Late grace')??5,'attendance.earlyGrace':setv('Early-out grace')??5,'attendance.trustWoFlag':'true','attendance.noPunchStatus':String(setv('Mark unresolved no-punch')||'No').toLowerCase()==='yes'?'ABSENT':'NO_PUNCH_REVIEW','attendance.flags':'PR,AB,WO,IN','eom.earlyCap':setv('Max early-arrival credit')??30,'eom.starCount':setv('Top N stars per day')??5};
sb.HR.settings={get:k=>SET[k]};sb.HR.registerModule=()=>{};
const shifts=sh('Shifts').slice(1).filter(r=>r[0]).map(r=>({code:r[0],start:r[2],end:r[3],fullMin:r[10],halfMin:r[11],night:r[12]==='Y',active:true}));
const emps=sh('Employees').slice(1).filter(r=>r[0]).map(r=>({empCode:r[0],name:r[1],shift:r[2],active:r[5]!=='N'}));
const store={shifts,holidays:[],employees:emps,leave_types:[],leave_requests:[],leave_opening:[],attendance:[]};sb.HR.data={all:n=>Promise.resolve(store[n]||[])};
['js/modules/attendance_rules.js','js/modules/attendance_upload.js','js/modules/leave_rules.js','js/modules/register.js','js/modules/eom_rules.js'].forEach(load);
(async()=>{const A=sb.HR.attendance,ctx=await A.context(),parsed=A.parseRows(sh('Report_Paste').map(r=>r.slice(0,11)));parsed.records.forEach(r=>{A.compute(r,ctx);r.active=true;});store.attendance=parsed.records;
 const m=sb.HR.eom.month(await sb.HR.register.build(month)),by={};m.rows.forEach(x=>by[x.empCode]=x);
 const cols=[['full',4],['half',5],['short',6],['absent',9],['weeklyOff',11],['expected',14],['present',15],['lateDays',16],['earlyDays',18],['stars',19]];let diffs=0,n=0;
 sh('Monthly').slice(5).filter(r=>r[0]&&by[r[0]]).forEach(r=>{n++;const x=by[r[0]],bad=[];cols.forEach(([k,i])=>{if(Number(r[i])!==Number(x[k]))bad.push(k+' workbook '+r[i]+' / HRMS '+x[k]);});
 if(r[25]===1&&Math.abs(r[36]-x.total)>0.01)bad.push('score workbook '+Number(r[36]).toFixed(2)+' / HRMS '+x.total);if((r[25]===1)!==x.eligible)bad.push('eligible workbook '+r[25]+' / HRMS '+(x.eligible?1:0));if(bad.length){diffs++;console.log(r[0]+': '+bad.join('; '));}});
 console.log(n+' employees compared, '+diffs+' with differences.');console.log('HRMS top 3: '+m.rows.filter(x=>x.eligible).slice(0,3).map(x=>x.rank+' '+x.empCode+' '+x.total).join(' | '));process.exit(0);
})().catch(e=>{console.error('ERROR',e.message);process.exit(1);});
