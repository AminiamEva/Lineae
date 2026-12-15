import {packageDeclarations,readOptionList} from './packages.mjs';

// Date and time packages are evaluated from their declared options, not from
// the browser locale. The compile clock is the same set of TeX registers the
// packages read: \year, \month, \day and \time (minutes since midnight).

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS_DE = ['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
const WEEKDAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const WEEKDAYS_EUK = ['Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday','Friday'];

const DATE_PACKAGES = new Set(['isodate','eukdate','datetime2','datetime2-calc','time','scrtime']);
const DATE_MACROS = /^\\(?:today|Today|weekday|monthname|now|thistime|printdate|printdateTeX|daterange|DTM(?:today|Today|now|Now|currenttime|currentzone|date|Date|time|weekdayname|Weekdayname|monthname|Monthname))\b/;

export const DATE_TIME_TOKEN_PREFIX = '@@lineae-date:';
const tokenPattern = /@@lineae-date:([^@]*)@@/g;
let ambientProfile = emptyProfile();

export function setDateTimeProfile(profile){
  ambientProfile = profile?.packages ? profile : emptyProfile();
}

export function dateTimePreview(source){
  return expandDateTimeMacros(source,ambientProfile,normalizeClock());
}

function unescapeToken(value){
  try{return decodeURIComponent(value);}catch{return value;}
}
function escapeToken(value){
  return encodeURIComponent(String(value ?? ''));
}

export function isDateTimeToken(value){
  return typeof value === 'string' && value.startsWith(DATE_TIME_TOKEN_PREFIX);
}

export function encodeDateTimeToken(source){
  return DATE_TIME_TOKEN_PREFIX + escapeToken(source) + '@@';
}

// Preserve a macro through the preview string while still allowing the
// renderer to substitute a labelled sample. Decoding always returns the exact
// source spelling, so export never writes a sampled date.
export function decodeDateTimeToken(token){
  if(!isDateTimeToken(token))return null;
  const match = /^@@lineae-date:([\s\S]*)@@$/.exec(token);
  return match ? unescapeToken(match[1]) : null;
}

export function decodeDateTimeTokens(value){
  return String(value ?? '').replace(tokenPattern, (_,encoded) => unescapeToken(encoded));
}

export function hasDateTimeMacros(value){
  return DATE_MACROS.test(String(value ?? '').trim()) || /\\DTM(?:date|Date|time|weekdayname|Weekdayname|monthname|Monthname|printdate)/.test(String(value ?? ''));
}

function pad2(value){
  const number = Math.trunc(Number(value));
  return String(number).padStart(2,'0');
}
function ordinalSuffix(day){
  const n = Math.trunc(Number(day));
  if(n % 100 >= 11 && n % 100 <= 13)return 'th';
  return ({1:'st',2:'nd',3:'rd'}[n % 10]) ?? 'th';
}
function ordinal(day){
  return String(Math.trunc(Number(day))) + ordinalSuffix(day);
}
// Monday = 0, Sunday = 6, matching datetime2-calc and the English modules.
export function weekdayIndex(year,month,day){
  const date = new Date(Date.UTC(Math.trunc(year),Math.trunc(month)-1,Math.trunc(day)));
  return (date.getUTCDay() + 6) % 7;
}
// eukdate's weekday counter uses Saturday=0..Friday=6 (Zeller-style).
function eukdateWeekday(year,month,day){
  const sundayFirst = (new Date(Date.UTC(year,month-1,day)).getUTCDay() + 1) % 7;
  return WEEKDAYS_EUK[sundayFirst];
}
function germanLanguage(language){
  return ['german','ngerman','austrian','naustrian'].includes(language);
}
function americanLanguage(language){
  return ['american','USenglish'].includes(language);
}
function englishLanguage(language){
  return ['english','british','UKenglish'].includes(language);
}

export function normalizeClock(clock = {}){
  const now = new Date();
  const year = Number.isFinite(Number(clock.year)) ? Number(clock.year) : now.getFullYear();
  const month = Number.isFinite(Number(clock.month)) ? Number(clock.month) : now.getMonth()+1;
  const day = Number.isFinite(Number(clock.day)) ? Number(clock.day) : now.getDate();
  const minutes = Number.isFinite(Number(clock.minutes)) ? Number(clock.minutes)
    : Number.isFinite(Number(clock.hour)) ? Number(clock.hour)*60 + Number(clock.minute ?? 0)
    : now.getHours()*60 + now.getMinutes();
  return {
    year,month,day,
    hour: Math.floor(((minutes % 1440) + 1440) % 1440 / 60),
    minute: ((minutes % 60) + 60) % 60,
    second: Number.isFinite(Number(clock.second)) ? Number(clock.second) : 0,
    minutes,
    zoneHour: Number.isFinite(Number(clock.zoneHour)) ? Number(clock.zoneHour) : 0,
    zoneMinute: Number.isFinite(Number(clock.zoneMinute)) ? Number(clock.zoneMinute) : 0,
  };
}

function emptyProfile(){
  return {
    packages: {isodate:false,eukdate:false,datetime2:false,calc:false,time:false,scrtime:false},
    order: [],
    today: 'latex',
    isodate: {
      active:false, language:null, format:'orig', printDay:true, printYear:true,
      cleanlook:false, inputFormat:'english', twodigit:'twodigitarabic',
    },
    eukdate: {active:false, weekday:true, usdate:false, julian:false},
    scrtime: {twelveHour:false},
    datetime2: {
      active:false, style:'default', explicitStyle:null, regional:'none', dialect:null,
      datesep:'-', datesepExplicit:false, yearmonthsep:'-', monthdaysep:'-', dayyearsep:'-',
      timesep:':', hourminsep:':', minsecsep:':', datetimesep:' ', timezonesep:'',
      showdate:true, showseconds:false, showzone:false, showisoZ:true,
      showzoneminutes:true, showdow:false, abbr:false, mapzone:true,
      zoneHour:0, zoneMinute:0,
    },
    diagnostics: [],
  };
}

function applyDatetime2Option(profile, key, value){
  const target = profile.datetime2;
  const truthy = value === undefined || value === null || value === '' || value === true || value === 'true';
  const keyName = String(key ?? '').trim();
  const lower = keyName.toLowerCase();
  if(lower==='datesep'){target.datesep=value??'-';target.datesepExplicit=true;target.yearmonthsep=target.datesep;target.monthdaysep=target.datesep;target.dayyearsep=target.datesep;}
  else if(lower==='yearmonthsep')target.yearmonthsep=value??'-';
  else if(lower==='monthdaysep')target.monthdaysep=value??'-';
  else if(lower==='dayyearsep')target.dayyearsep=value??'-';
  else if(lower==='timesep'){target.timesep=value??':';target.hourminsep=target.timesep;target.minsecsep=target.timesep;}
  else if(lower==='hourminsep')target.hourminsep=value??':';
  else if(lower==='minsecsep')target.minsecsep=value??':';
  else if(lower==='datetimesep')target.datetimesep=value??' ';
  else if(lower==='timezonesep')target.timezonesep=value??'';
  else if(lower==='showdate')target.showdate=truthy;
  else if(lower==='showseconds')target.showseconds=truthy;
  else if(lower==='showzone')target.showzone=truthy;
  else if(lower==='showisoz')target.showisoZ=truthy;
  else if(lower==='showzoneminutes')target.showzoneminutes=truthy;
  else if(lower==='showdow')target.showdow=truthy;
  else if(lower==='abbr')target.abbr=truthy;
  else if(lower==='mapzone')target.mapzone=truthy;
  else if(lower==='useregional')target.regional=String(value??'text').toLowerCase();
  else if(lower==='style'){
    target.explicitStyle=value||null;
    target.style=value||'default';
    target.regional='none';
  }
  else if(lower==='calc')profile.packages.calc=true;
  else if(keyName){
    // A bare dialect such as en-GB enables that regional style by default.
    target.dialect=keyName;
    target.regional='text';
  }
}

function applySetup(profile, raw){
  for(const option of readOptionList(String(raw ?? ''))){
    if(!option.semantic)continue;
    applyDatetime2Option(profile, option.key, option.value);
  }
}

export function readDateTimeProfile(preamble = ''){
  const profile = emptyProfile();
  const source = String(preamble ?? '');
  const records = packageDeclarations(source);
  for(const record of records){
    if(record.opaque || !DATE_PACKAGES.has(record.name))continue;
    const options = record.optionsRaw == null ? [] : readOptionList(record.optionsRaw);
    profile.order.push(record.name);
    if(record.name==='time')profile.packages.time=true;
    if(record.name==='scrtime'){
      profile.packages.scrtime=true;
      // shortcut: \settime overrides are not modeled, upgrade when the corpus
      // uses them. 12h keeps 12 as 12 and subtracts only above it (scrtime.sty).
      for(const option of options){
        if(option.key==='12h')profile.scrtime.twelveHour=!(option.value!==undefined&&/^(?:false|no|off|0)$/i.test(option.value));
        else if(option.key==='24h')profile.scrtime.twelveHour=false;
      }
      continue;
    }
    if(record.name==='datetime2-calc'){
      profile.packages.calc=true;
      profile.datetime2.active=true;
      continue;
    }
    if(record.name==='datetime2'){
      profile.packages.datetime2=true;
      profile.datetime2.active=true;
      profile.today='datetime2';
      for(const option of options)applyDatetime2Option(profile, option.key, option.value);
      continue;
    }
    if(record.name==='eukdate'){
      profile.packages.eukdate=true;
      profile.eukdate.active=true;
      profile.today='eukdate';
      for(const option of options){
        if(option.key==='no-weekday')profile.eukdate.weekday=false;
        else if(option.key==='usdate')profile.eukdate.usdate=true;
        else if(option.key==='ukdate')profile.eukdate.usdate=false;
        else if(option.key==='julian')profile.eukdate.julian=true;
        else if(option.key==='gregorian')profile.eukdate.julian=false;
      }
      continue;
    }
    if(record.name==='isodate'){
      profile.packages.isodate=true;
      const languageOptions = new Set(['american','australian','austrian','danish','english','british','french','frenchb','german','italian','naustrian','newzealand','ngerman','norsk','norwegian','swedish','UKenglish','USenglish']);
      const formatOptions = new Set(['iso','num','short','TeX','orig','shortorig','Roman','roman','shortRoman','shortroman']);
      for(const option of options){
        if(option.key==='cleanlook')profile.isodate.cleanlook=true;
        else if(option.key==='nocleanlook')profile.isodate.cleanlook=false;
        else if(option.key==='printdayon')profile.isodate.printDay=true;
        else if(option.key==='printdayoff')profile.isodate.printDay=false;
        else if(option.key==='inputenglish'||option.key==='inputbritish'||option.key==='inputUKenglish')profile.isodate.inputFormat='english';
        else if(option.key==='inputamerican'||option.key==='inputUSenglish')profile.isodate.inputFormat='american';
        else if(option.key==='inputtex'||option.key==='inputTeX'||option.key==='inputlatex'||option.key==='inputLaTeX')profile.isodate.inputFormat='tex';
        else if(formatOptions.has(option.key))profile.isodate.format=option.key;
        else if(languageOptions.has(option.key)){
          profile.isodate.active=true;
          profile.isodate.language=option.key;
        }
      }
      continue;
    }
  }
  // isodate installs its \today in \AtBeginDocument, after package loading.
  if(profile.isodate.active){
    profile.today='isodate';
  }
  if(!profile.datetime2.active && /\\(?:documentclass|usepackage|RequirePackage)(?:\[[^\]]*\])?\{[^}]*(?:ctexart|ctexrep|ctexbook|ctex)\b/.test(source.replace(/%[^\r\n]*/g,''))){
    if(profile.today==='latex')profile.today='ctex';
  }
  // Runtime preamble state used by the package's own macros.
  for(const match of source.matchAll(/\\DTMsetcurrentzone\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g)){
    profile.datetime2.zoneHour=Number(match[1]);
    profile.datetime2.zoneMinute=Number(match[2]);
  }
  for(const match of source.matchAll(/\\DTMsetup\s*\{([^{}]*)\}/g))applySetup(profile, match[1]);
  for(const match of source.matchAll(/\\DTMsetstyle\s*\{([^{}]*)\}/g)){
    profile.datetime2.style=match[1].trim()||'default';
    profile.datetime2.explicitStyle=profile.datetime2.style;
  }
  if(profile.datetime2.active && profile.datetime2.showdow && !profile.packages.calc){
    profile.diagnostics.push('datetime2-showdow-requires-calc');
  }
  return profile;
}

function formatIsodate(profile, clock){
  const {language,format,printDay,printYear,cleanlook} = profile.isodate;
  const german = germanLanguage(language);
  const american = americanLanguage(language);
  const months = german ? MONTHS_DE : MONTHS;
  const day = printDay ? clock.day : null;
  const year = clock.year;
  const month = clock.month;
  const twoYear = String(Math.abs(year) % 100).padStart(2,'0');
  if(format==='iso')return `${printYear?year+'-':''}${pad2(month)}${printDay?'-'+pad2(day):''}`;
  if(format==='TeX')return `${printYear?year+'/':''}${pad2(month)}${printDay?'/'+pad2(day):''}`;
  if(format==='num'||format==='short'){
    const y = format==='num' ? String(year) : twoYear;
    const dayPart = printDay ? `${pad2(day)}${german?'.':''}${german?' ':american?'/':'/'}` : '';
    if(american)return `${printDay?pad2(month)+'/':pad2(month)}${printDay?pad2(day):''}${printYear?'/'+y:''}`;
    return `${dayPart}${pad2(month)}${printYear?(german?'. ':'/')+y:''}`;
  }
  if(format==='Roman'||format==='roman'||format==='shortRoman'||format==='shortroman'){
    const roman = ['','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][month] ?? String(month);
    const value = /^short/.test(format) ? roman.toLowerCase() : roman;
    const y = /^short/.test(format) ? twoYear : String(year);
    if(american)return `${printDay?value+'/':value}${printDay?pad2(day):''}${printYear?'/'+y:''}`;
    return `${printDay?pad2(day)+'. ':''}${value}${printYear?(german?'. ':'/')+y:''}`;
  }
  // orig and shortorig use month names; English orig includes the ordinal day.
  const y = format==='shortorig' ? twoYear : String(year);
  if(american){
    return `${months[month-1]}${printDay?' '+ordinal(day)+',':''}${printYear?' '+y:''}`;
  }
  if(german){
    return `${printDay?`${day}. `:''}${months[month-1]}${printYear?' '+y:''}`;
  }
  const dayText = printDay ? `${cleanlook?day:ordinal(day)} ` : '';
  return `${dayText}${months[month-1]}${printYear?' '+y:''}`;
}

function parseIsodateInput(value, inputFormat){
  const raw = String(value ?? '').trim();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if(match)return {year:+match[1],month:+match[2],day:+match[3]};
  match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(raw);
  if(match)return {year:+match[3],month:+match[2],day:+match[1]};
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  if(match){
    if(inputFormat==='american')return {year:+match[3],month:+match[1],day:+match[2]};
    if(inputFormat==='tex')return {year:+match[1],month:+match[2],day:+match[3]};
    return {year:+match[3],month:+match[2],day:+match[1]};
  }
  return null;
}

function formatEukdateToday(profile, clock){
  const weekday = profile.eukdate.weekday ? eukdateWeekday(clock.year,clock.month,clock.day)+', ' : '';
  if(profile.eukdate.usdate)return `${weekday}${MONTHS[clock.month-1]} ${clock.day}, ${clock.year}`;
  return `${weekday}${clock.day} ${MONTHS[clock.month-1]} ${clock.year}`;
}

function datetime2Style(profile){
  const target = profile.datetime2;
  if(target.regional!=='none' && target.dialect){
    if(/^en-GB$/i.test(target.dialect))return target.regional==='numeric'||target.regional==='num'?'en-GB-numeric':'en-GB';
  }
  if(target.explicitStyle)return target.explicitStyle==='iso'?'iso':target.explicitStyle==='en-GB'?'en-GB':target.explicitStyle==='en-GB-numeric'?'en-GB-numeric':'default';
  return 'default';
}

function datetime2Date(profile, clock, date = clock){
  const target = profile.datetime2;
  const style = datetime2Style(profile);
  const month = date.month, day = date.day, year = date.year;
  const dow = weekdayIndex(year,month,day);
  if(style==='iso')return `${year}-${pad2(month)}-${pad2(day)}`;
  if(style==='en-GB'){
    let value='';
    if(target.showdow && profile.packages.calc && dow>=0){
      value += (target.abbr?WEEKDAYS[dow].slice(0,3):WEEKDAYS[dow]) + ' ';
    }
    value += `${ordinal(day)} `;
    value += MONTHS[month-1];
    value += ` ${year}`;
    return value;
  }
  if(style==='en-GB-numeric'){
    const sep = target.datesepExplicit ? target.datesep : '/';
    return `${day}${sep}${month}${sep}${year}`;
  }
  return `${year}${target.yearmonthsep}${pad2(month)}${target.monthdaysep}${pad2(day)}`;
}

function englishTime(hour,minute,second,timesep){
  if(minute===0 && second===0){
    if(hour===12)return 'noon';
    if(hour===0||hour===24)return 'midnight';
  }
  if(hour<13){
    const shown = hour===0?'12':String(hour);
    return `${shown}${timesep}${pad2(minute)}${hour===12?'pm':'am'}`;
  }
  return `${hour-12}${timesep}${pad2(minute)}${hour===24?'am':'pm'}`;
}

function datetime2Time(profile, clock){
  const target = profile.datetime2;
  const style = datetime2Style(profile);
  if(style==='iso')return `${pad2(clock.hour)}:${pad2(clock.minute)}${target.showseconds?':'+pad2(clock.second):''}`;
  if(style==='en-GB'||style==='en-GB-numeric')return englishTime(clock.hour,clock.minute,clock.second,target.hourminsep);
  return `${pad2(clock.hour)}${target.hourminsep}${pad2(clock.minute)}${target.showseconds?target.minsecsep+pad2(clock.second):''}`;
}

function datetime2Zone(profile, clock = profile.datetime2){
  const target = profile.datetime2;
  const style = datetime2Style(profile);
  const hour = style==='iso'?clock.zoneHour:(target.zoneHour ?? clock.zoneHour);
  const minute = style==='iso'?clock.zoneMinute:(target.zoneMinute ?? clock.zoneMinute);
  if((style==='en-GB'||style==='en-GB-numeric') && target.mapzone){
    if(hour===0&&minute===0)return 'GMT';
    if(hour===1&&minute===0)return 'BST';
  }
  if(target.showisoZ && hour===0 && minute===0)return 'Z';
  const sign = hour<0?'-':'+';
  const minutes = target.showzoneminutes ? (style==='iso'?':':target.hourminsep)+pad2(minute) : '';
  return `${sign}${pad2(Math.abs(hour))}${minutes}`;
}

function datetime2Full(profile, clock, date = clock){
  const target = profile.datetime2;
  const style = datetime2Style(profile);
  const value = [];
  if(target.showdate)value.push(datetime2Date(profile,clock,date));
  if(target.showdate){
    if(style==='iso')value.push('T');
    else if(style==='en-GB'||style==='en-GB-numeric')value.push(' ');
    else value.push(target.datetimesep);
  }
  value.push(datetime2Time(profile,clock));
  if(target.showzone){
    if(style!=='iso')value.push(style==='en-GB'||style==='en-GB-numeric'?' ':target.timezonesep);
    value.push(datetime2Zone(profile,clock));
  }
  return value.join('');
}

function parseDatetime2Date(value){
  const match = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(String(value ?? '').trim());
  return match ? {year:+match[1],month:+match[2],day:+match[3]} : null;
}
function parseDatetime2Time(value){
  const match = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(String(value ?? '').trim());
  return match ? {hour:+match[1],minute:+match[2],second:+(match[3]??0)} : null;
}

function englishMonthName(index){
  const number = Math.trunc(Number(index));
  return number>=1&&number<=12?MONTHS[number-1]:null;
}
function englishWeekdayName(index){
  const number = Math.trunc(Number(index));
  return number>=0&&number<=6?WEEKDAYS[number]:null;
}

function timePackageNow(clock){
  let minutes = clock.minutes;
  if(minutes===0)minutes=1440;
  let hour = Math.floor(minutes/60);
  const minute = minutes - hour*60;
  if(hour===0)hour=12;
  else if(hour>12)hour-=12;
  return `${hour}:${pad2(minute)}${minutes>720?'pm':'am'}`;
}

function renderToday(profile, clock){
  if(profile.today==='isodate')return formatIsodate(profile,clock);
  if(profile.today==='datetime2')return datetime2Date(profile,clock);
  if(profile.today==='eukdate')return formatEukdateToday(profile,clock);
  if(profile.today==='ctex')return `${clock.year} 年 ${clock.month} 月 ${clock.day} 日`;
  return `${MONTHS[clock.month-1]} ${clock.day}, ${clock.year}`;
}

function expandOne(name,args,profile,clock,starred=false){
  if(name==='today'||name==='Today'||name==='DTMtoday'||name==='DTMToday'){
    if(name==='DTMtoday'||name==='DTMToday')return datetime2Date(profile,clock);
    return renderToday(profile,clock);
  }
  if(name==='thistime'){
    if(!profile.packages.scrtime)return null;
    const hour = profile.scrtime.twelveHour && clock.hour>12 ? clock.hour-12 : clock.hour;
    return `${hour}:${starred?clock.minute:pad2(clock.minute)}`;
  }
  if(name==='DTMnow'||name==='DTMNow')return datetime2Full(profile,clock);
  if(name==='DTMcurrenttime')return datetime2Time(profile,clock);
  if(name==='DTMcurrentzone')return datetime2Zone(profile,clock);
  if(name==='DTMdate'||name==='DTMDate'){
    const date = parseDatetime2Date(args[0]);
    return date ? datetime2Date(profile,{...clock,...date}) : null;
  }
  if(name==='DTMtime'){
    const time = parseDatetime2Time(args[0]);
    return time ? datetime2Time(profile,{...clock,...time}) : null;
  }
  if(name==='DTMweekdayname'||name==='DTMWeekdayname'){
    if(!profile.packages.calc)return null;
    return englishWeekdayName(args[0]);
  }
  if(name==='DTMmonthname'||name==='DTMMonthname'){
    if(!profile.packages.calc)return null;
    return englishMonthName(args[0]);
  }
  if(name==='weekday'||name==='monthname'){
    if(!profile.eukdate.active)return null;
    return name==='weekday'?eukdateWeekday(clock.year,clock.month,clock.day):MONTHS[clock.month-1];
  }
  if(name==='now'){
    if(!profile.packages.time)return null;
    return timePackageNow(clock);
  }
  if(name==='printdate'||name==='printdateTeX'){
    if(!profile.packages.isodate)return null;
    const date = parseIsodateInput(args[0],profile.isodate.inputFormat);
    return date ? formatIsodate(profile,{...clock,...date}) : null;
  }
  return null;
}

const macroPattern = /\\(today|Today|weekday|monthname|now|thistime|printdateTeX|printdate|daterange|DTM(?:today|Today|now|Now|currenttime|currentzone|date|Date|time|weekdayname|Weekdayname|monthname|Monthname))\b(\*)?/g;

// Replace only the date/time macros whose behaviour is fully determined by the
// package options. Any other macro stays in place rather than being guessed.
export function expandDateTimeMacros(value, profile = emptyProfile(), clock = normalizeClock()){
  const text = String(value ?? '');
  let result = '';
  let cursor = 0;
  for(const match of text.matchAll(macroPattern)){
    if(match.index < cursor)continue;
    let preceding = 0;
    for(let at=match.index-1;at>=0&&text[at]==='\\';at--)preceding++;
    if(preceding % 2)continue;
    const name = match[1];
    const starred = Boolean(match[2]);
    let at = match.index + match[0].length;
    let end = at;
    const args = [];
    if(name==='DTMdate'||name==='DTMDate'||name==='DTMtime'||name==='DTMweekdayname'||name==='DTMWeekdayname'||name==='DTMmonthname'||name==='DTMMonthname'||name==='printdate'||name==='printdateTeX'){
      const trivia = /^\s*/.exec(text.slice(end))?.[0]??'';
      const open = end + trivia.length;
      if(text[open]==='{') {
        const close = balancedGroupEnd(text,open);
        if(close<0)continue;
        args.push(text.slice(open+1,close-1));
        end = close;
      } else continue;
    } else if(name==='daterange'){
      // Datum ranges are two dates with a separator; leave them to TeX.
      continue;
    }
    const rendered = expandOne(name,args,profile,clock,starred);
    if(rendered==null)continue;
    result += text.slice(cursor,match.index);
    result += rendered;
    cursor = end;
  }
  return result + text.slice(cursor);
}

function balancedGroupEnd(text,index){
  let depth=0;
  for(let at=index;at<text.length;at++){
    if(text[at]==='\\'){at++;continue;}
    if(text[at]==='{')depth++;
    else if(text[at]==='}' && --depth===0)return at+1;
  }
  return -1;
}

// Return the first date/time macro at the start of source, preserving its
// exact spelling and balanced arguments.
export function dateTimeCommandAt(source){
  const text = String(source ?? '');
  const match = /^\\(today|Today|weekday|monthname|now|thistime|printdateTeX|printdate|DTM(?:today|Today|now|Now|currenttime|currentzone|date|Date|time|weekdayname|Weekdayname|monthname|Monthname))\b(\*)?/.exec(text);
  if(!match)return null;
  let end = match[0].length;
  if(match[2])end = match[0].length;
  if(['DTMdate','DTMDate','DTMtime','DTMweekdayname','DTMWeekdayname','DTMmonthname','DTMMonthname','printdate','printdateTeX'].includes(match[1])){
    const trivia = /^\s*/.exec(text.slice(end))?.[0]??'';
    const open = end + trivia.length;
    if(text[open]!=='{')return null;
    const close = balancedGroupEnd(text,open);
    if(close<0)return null;
    end = close;
  }
  return {name:match[1],raw:text.slice(0,end),end};
}

// Tokenize recognised macros so page furniture and preview strings keep the
// command while the visible text remains a labelled sample.
export function tokenizeDateTimeMacros(value){
  const text = String(value ?? '');
  let result = '';
  let cursor = 0;
  while(cursor < text.length){
    const slash = text.indexOf('\\',cursor);
    if(slash<0){result += text.slice(cursor);break;}
    if(text[slash+1]==='\\'){
      result += text.slice(cursor,slash+2);
      cursor = slash+2;
      continue;
    }
    const command = dateTimeCommandAt(text.slice(slash));
    if(!command){result += text.slice(cursor,slash+1);cursor=slash+1;continue;}
    result += text.slice(cursor,slash) + encodeDateTimeToken(command.raw);
    cursor = slash + command.end;
  }
  return result;
}
