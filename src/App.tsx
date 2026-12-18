import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, Linking, Modal, Platform, Pressable, ScrollView, StatusBar,
  StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { initialState } from './demo';
import { CATEGORIES, EMPTY_NOTE, filterCharacters, freshCollection, getStats, mergeRoster, noteFor, validateTargetLevel, pendingDetails, remainingDetailPause } from './model';
import type { Category, Character, Collection, Note, SavedState, Sort } from './model';
import { enrichRoster, fetchRoster, DEFAULT_RATE_PAUSE_MS } from './nexon';
import type { DetailSummary, DetailReason } from './nexon';
import { readKey, readState, removeKey, writeKey, writeState } from './storage';
import { detailsWeb, getWebSession, loginWeb, logoutWeb, refreshWeb, saveWebNote, WebApiError } from './web-api';
import { EMPTY_COLLECTION } from './model';

const light = {
  bg: '#F5F4EF', panel: '#FFFFFF', soft: '#F0F2EB', ink: '#23352C', muted: '#68786F',
  border: '#E3E7DE', accent: '#2D654E', inverse: '#FFFFFF', warm: '#F8E9D4',
  orange: '#A95B22', warning: '#9A4D28', danger: '#A34236', hero: '#214C3D', heroText: '#D5E6D9'
};
const dark = {
  bg: '#111B17', panel: '#1D2C24', soft: '#293B31', ink: '#EFF4EC', muted: '#A8B9AF',
  border: '#374B40', accent: '#A6D9AE', inverse: '#173825', warm: '#473423',
  orange: '#FFBF84', warning: '#FFC394', danger: '#FFADA0', hero: '#234C3B', heroText: '#D5E6D9'
};
type Palette = typeof light;
const SORTS: {value: Sort; label: string}[] = [
  {value: 'level-desc', label:'레벨 높은순'}, {value:'level-asc',label:'레벨 낮은순'},
  {value:'name',label:'닉네임순'}, {value:'job',label:'직업순'}
];
const CATEGORY_BG: Record<Category, string> = {
  '미분류':'#73847C','본캐':'#C78439','부캐':'#8078B8','보스돌이':'#B96D64','유니온':'#4B9B73','육성 예정':'#518BA7'
};
const formatTime = (value: string | null) => value ? new Date(value).toLocaleString('ko-KR', {dateStyle:'short', timeStyle:'short'}) : '아직 동기화하지 않음';
const REASON_TEXT:Record<DetailReason,string>={'rate-limit':'API 호출 한도','permission':'API 키 또는 권한','invalid':'조회 불가 캐릭터','preparing':'데이터 준비 중','maintenance':'넥슨 점검','network':'네트워크 오류','upstream':'넥슨 응답 오류','timeout':'요청 시간 초과'};
function syncMessage(total:number,summary:DetailSummary){
  if(!summary.failed&&!summary.deferred&&!summary.blocked)return '캐릭터 '+total+'명 연동 완료';
  const reasonList=Object.entries(summary.reasons??{}).map(([reason,count])=>REASON_TEXT[reason as DetailReason]+' '+count+'명');
  const parts=['목록 '+total+'명 완료'];
  if(summary.failed)parts.push('상세 조회 실패 '+summary.failed+'명'+(reasonList.length?' ('+reasonList.join(', ')+')':''));
  if(summary.deferred)parts.push('조회 보류 '+summary.deferred+'명');
  if(summary.blocked)parts.push(REASON_TEXT[summary.blocked]);
  if(summary.blocked==='rate-limit')parts.push('약 '+Math.max(1,Math.ceil((summary.retryAfterMs??DEFAULT_RATE_PAUSE_MS)/1000))+'초 후 다시 동기화 (일일 한도는 별도)');
  else if(summary.blocked==='permission')parts.push('API Key 확인');
  else parts.push('최근 성공한 정보는 유지됩니다');
  return parts.join(' · ');
}

function Button({label, onPress, p, secondary, disabled}: {label:string; onPress:()=>void; p:Palette; secondary?:boolean; disabled?:boolean}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({pressed})=>[styles.button, {backgroundColor: secondary ? p.soft : p.accent, opacity: disabled ? .45 : pressed ? .75 : 1}]}>
    <Text style={{fontSize:13,fontWeight:'700',color:secondary?p.ink:p.inverse}}>{label}</Text>
  </Pressable>;
}
function Chip({label, active, onPress, p}: {label:string; active:boolean; onPress:()=>void; p:Palette}) {
  return <Pressable accessibilityRole="button" accessibilityState={{selected:active}} onPress={onPress} style={[styles.chip, {backgroundColor:active?p.accent:p.panel,borderColor:active?p.accent:p.border}]}>
    <Text style={{fontSize:12,fontWeight:active?'700':'500',color:active?p.inverse:p.muted}}>{label}</Text>
  </Pressable>;
}
function Field({p, ...props}: React.ComponentProps<typeof TextInput> & {p:Palette}) {
  return <TextInput {...props} placeholderTextColor={p.muted} style={[styles.input,{backgroundColor:p.soft,borderColor:p.border,color:p.ink},props.style]}/>;
}
function Portrait({c,p,large=false}:{c:Character;p:Palette;large?:boolean}) {
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[c.basic?.image]);
  return <View style={{width:large?106:62,height:large?106:70,backgroundColor:p.soft,borderRadius:large?28:17,alignItems:'center',justifyContent:'center',overflow:'hidden'}}>
    {c.basic?.image && !failed
      ? <Image source={{uri:c.basic.image}} accessibilityLabel={c.name+' 외형'} style={{width:large?106:66,height:large?106:74}} resizeMode="contain" onError={()=>setFailed(true)}/>
      : <><Text style={{color:p.accent,fontSize:large?28:20,fontWeight:'800'}}>{c.job.slice(0,1)}</Text><Text style={{fontSize:10,color:p.muted}}>{c.job.length>6?c.job.slice(0,6)+'…':c.job}</Text></>}
  </View>;
}
function Progress({value,p}:{value:number;p:Palette}) {
  return <View style={{height:5,backgroundColor:p.border,borderRadius:8,overflow:'hidden',flex:1}}>
    <View style={{height:'100%',width:`${Math.max(0,Math.min(100,value))}%`,borderRadius:8,backgroundColor:p.accent}}/>
  </View>;
}
function CharacterCard({c,note,p,onOpen,onFavorite,accountLabel}:{c:Character;note:Note;p:Palette;onOpen:()=>void;onFavorite:()=>void;accountLabel?:string}) {
  const exp = c.basic?.expRate;
  return <View style={[styles.characterCard,{backgroundColor:p.panel,borderColor:p.border}]}>
    <Pressable accessibilityRole="button" accessibilityLabel={c.name+' 상세 정보'} onPress={onOpen} style={styles.cardMain}>
      <Portrait c={c} p={p}/>
      <View style={{flex:1,gap:4,minWidth:0}}>
        <View style={{flexDirection:'row',alignItems:'center',gap:5,flexWrap:'wrap'}}>
          <View style={{width:6,height:6,borderRadius:3,backgroundColor:CATEGORY_BG[note.category]}}/>
          <Text style={{fontSize:11,fontWeight:'600',color:p.muted}}>{note.category}</Text>
        </View>
        <Text numberOfLines={1} style={{color:p.ink,fontSize:17,fontWeight:'800'}}>{note.alias||c.name}</Text>
        {note.alias && <Text numberOfLines={1} style={{fontSize:12,color:p.muted}}>{c.name}</Text>}
        <Text numberOfLines={1} style={{fontSize:12,color:p.muted}}>{c.job} · {c.world}{accountLabel?' · '+accountLabel:''}</Text>
      </View>
      <View style={{alignItems:'flex-end',gap:2}}>
        <Text style={{fontSize:10,fontWeight:'700',color:p.muted}}>LV.</Text>
        <Text style={{color:p.accent,fontSize:27,fontWeight:'800',fontVariant:['tabular-nums']}}>{c.level}</Text>
      </View>
    </Pressable>
    <View style={{flexDirection:'row',alignItems:'center',gap:9,marginTop:12}}>
      {exp !== undefined ? <><Progress p={p} value={exp}/><Text style={{color:p.muted,fontSize:11,fontVariant:['tabular-nums']}}>{exp.toFixed(2)}%</Text></> : <Text style={{flex:1,fontSize:11,color:p.muted}}>경험치 정보 없음</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel={note.favorite?'즐겨찾기 해제':'즐겨찾기 추가'} accessibilityState={{selected:note.favorite}} onPress={onFavorite} hitSlop={7}>
        <Text style={{fontSize:20,color:note.favorite?p.orange:p.muted}}>{note.favorite?'★':'☆'}</Text>
      </Pressable>
    </View>
    {note.targetLevel !== undefined && <Text style={{fontSize:11,color:p.muted,marginTop:5}}>{c.level>=note.targetLevel?'목표 달성':'목표 Lv. '+note.targetLevel+' · '+(note.targetLevel-c.level)+'레벨 남음'}</Text>}
  </View>;
}

function Detail({character:c,note,p,onClose,onSave}:{character:Character;note:Note;p:Palette;onClose:()=>void;onSave:(n:Note)=>Promise<boolean>}) {
  const [editable,setEditable]=useState<Note>({...note});
  const [target,setTarget]=useState(note.targetLevel?.toString()??'');
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  async function save() {
    if(saving)return;
    try { setSaving(true);setError('');const ok=await onSave({...editable,alias:editable.alias.trim(),memo:editable.memo.trim(),targetLevel:validateTargetLevel(target)});if(!ok)setError('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'); }
    catch(e){setError(e instanceof Error?e.message:'저장하지 못했습니다.');}
    finally{setSaving(false);}
  }
  return <Panel p={p} onClose={onClose} title="캐릭터 상세">
    <View style={[styles.detailHero,{backgroundColor:p.soft}]}>
      <Portrait c={c} p={p} large/>
      <View style={{flex:1,gap:6}}>
        <Text style={{fontSize:25,fontWeight:'800',color:p.ink}}>{c.name}</Text>
        <Text style={{color:p.muted,fontSize:14}}>{c.world} · {c.job}</Text>
        <Text style={{fontSize:29,fontWeight:'800',color:p.accent}}>Lv. {c.level}</Text>
        {c.basic?.expRate!==undefined&&<View style={{flexDirection:'row',alignItems:'center',gap:7}}><Progress p={p} value={c.basic.expRate}/><Text style={{fontSize:12,color:p.muted}}>{c.basic.expRate.toFixed(2)}%</Text></View>}
      </View>
    </View>
    {c.basic?.guild&&<Text style={{color:p.muted,fontSize:13}}>길드 · {c.basic.guild}</Text>}
    {c.basic?.createdAt&&<Text style={{color:p.muted,fontSize:13}}>생성일 · {c.basic.createdAt.slice(0,10)}</Text>}
    <Text style={[styles.label,{color:p.ink}]}>관리용 별칭</Text>
    <Field p={p} value={editable.alias} maxLength={30} onChangeText={alias=>setEditable(n=>({...n,alias}))} placeholder="예: 보스용 비숍" accessibilityLabel="관리용 별칭"/>
    <Text style={[styles.label,{color:p.ink}]}>분류</Text>
    <View style={styles.chips}>{CATEGORIES.map(category=><Chip key={category} label={category} active={editable.category===category} p={p} onPress={()=>setEditable(n=>({...n,category}))}/>)}</View>
    <Text style={[styles.label,{color:p.ink}]}>목표 레벨</Text>
    <Field p={p} keyboardType="number-pad" value={target} maxLength={3} onChangeText={setTarget} placeholder="예: 260" accessibilityLabel="목표 레벨"/>
    <Text style={[styles.label,{color:p.ink}]}>메모</Text>
    <Field p={p} value={editable.memo} maxLength={500} onChangeText={memo=>setEditable(n=>({...n,memo}))} placeholder="육성 목적이나 기억할 내용을 기록하세요." multiline style={{minHeight:100,textAlignVertical:'top'}} accessibilityLabel="개인 메모"/>
    <Pressable accessibilityRole="checkbox" accessibilityState={{checked:editable.favorite}} style={{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:8}} onPress={()=>setEditable(n=>({...n,favorite:!n.favorite}))}>
      <Text style={{color:p.orange,fontSize:21}}>{editable.favorite?'★':'☆'}</Text><Text style={{color:p.ink,fontSize:14}}>즐겨찾기</Text>
    </Pressable>
    {!!error&&<Text style={{color:p.danger,fontSize:13}}>{error}</Text>}
    <Button p={p} label={saving?"저장 중…":"저장하기"} onPress={save} disabled={saving}/>
  </Panel>;
}
function Panel({p,title,onClose,children}:{p:Palette;title:string;onClose:()=>void;children:React.ReactNode}) {
  return <Modal visible animationType="fade" transparent onRequestClose={onClose}>
    <View style={styles.overlay}>
      <View style={[styles.modal,{backgroundColor:p.panel,borderColor:p.border}]}>
        <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:15}}>
          <Text style={{fontSize:20,fontWeight:'800',color:p.ink}}>{title}</Text>
          <Button p={p} label="닫기" secondary onPress={onClose}/>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:12,paddingBottom:12}} showsVerticalScrollIndicator={false}>{children}</ScrollView>
      </View>
    </View>
  </Modal>;
}

function Pocket() {
  const [state,setState]=useState<SavedState>(initialState);
  const [loaded,setLoaded]=useState(false);
  const [storageReady,setStorageReady]=useState(false);
  const [key,setKey]=useState<string|null>(null);
  const [keyInput,setKeyInput]=useState('');
  const [webConfigured,setWebConfigured]=useState(false);
  const [webAuthenticated,setWebAuthenticated]=useState(false);
  const [accessCode,setAccessCode]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const saveQueue=useRef(Promise.resolve());
  const [progress,setProgress]=useState('');
  const [message,setMessage]=useState('');
  const [storageError,setStorageError]=useState('');
  const [settings,setSettings]=useState(false);
  const [selected,setSelected]=useState<string|null>(null);
  const [query,setQuery]=useState('');
  const [world,setWorld]=useState('');
  const [account,setAccount]=useState('');
  const [category,setCategory]=useState<Category|'전체'>('전체');
  const [sort,setSort]=useState<Sort>('level-desc');
  const [favorites,setFavorites]=useState(false);
  const [screen,setScreen]=useState<'roster'|'goals'>('roster');
  const [confirmDisconnect,setConfirmDisconnect]=useState(false);
  const {width}=useWindowDimensions();
  const p=state.theme==='dark'?dark:light;
  const wide=width>=760;
  const narrow=width<360;
  const collection=state.mode==='demo'?state.demo:freshCollection(state.live);
  const active=collection.characters.find(c=>c.id===selected);
  const stats=getStats(collection.characters);
  const worlds=[...new Set(collection.characters.map(c=>c.world))].sort((a,b)=>a.localeCompare(b,'ko'));
  const accounts=[...new Set(collection.characters.map(c=>c.accountId))].sort();
  const visible=filterCharacters(collection,{query,world,account,category,favorites,sort});
  const goals=collection.characters.filter(c=>noteFor(collection,c.id).targetLevel!==undefined);
  const goalCount=goals.filter(c=>c.level>=(noteFor(collection,c.id).targetLevel??Infinity)).length;
  useEffect(()=>{
    let active=true;
    Promise.all([readState(),readKey(),Platform.OS==='web'?getWebSession().catch(()=>null):Promise.resolve(null)]).then(([saved,secret,session])=>{
      if(!active)return;
      if(saved) setState(Platform.OS==='web'?{...saved,mode:'demo',live:EMPTY_COLLECTION}:{...saved,live:freshCollection(saved.live)});
      if(session){setWebConfigured(session.configured);setWebAuthenticated(session.authenticated);if(session.authenticated&&session.collection)setState(s=>({...s,mode:'live',live:session.collection!}));}
      setKey(secret);
      setStorageReady(true);
    }).catch(()=>{if(active)setStorageError('저장 데이터를 불러오지 못했습니다. 앱을 다시 시작한 후 확인해 주세요.');})
      .finally(()=>{if(active)setLoaded(true);});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    if(!loaded||!storageReady)return;
    saveQueue.current=saveQueue.current.catch(()=>{}).then(()=>writeState(state)).catch(()=>setStorageError('기기 저장에 실패했습니다. 변경 내용이 보존되지 않을 수 있습니다.'));
  },[state,loaded,storageReady]);
  function resetFilters(){setQuery('');setWorld('');setAccount('');setCategory('전체');setFavorites(false);setSort('level-desc');setSelected(null);setScreen('roster');}
  function switchMode(mode:SavedState['mode']){if(lock.current)return;setState(s=>({...s,mode}));resetFilters();setMessage('');setSettings(false);}
  function clearWebSession(){setWebAuthenticated(false);setAccessCode('');setState(s=>({...s,mode:'demo',live:EMPTY_COLLECTION}));resetFilters();}
  function showWebError(e:unknown){
    if(e instanceof WebApiError&&e.status===401){clearWebSession();setSettings(true);}
    setMessage(e instanceof Error?e.message:'웹 서버 요청에 실패했습니다.');
  }
  async function updateNote(id:string,note:Note):Promise<boolean>{
    if(state.mode==='live'&&Platform.OS==='web'){
      if(lock.current)return false;
      lock.current=true;setBusy(true);
      try{const result=await saveWebNote(id,note);setState(s=>({...s,live:result.collection}));return true;}
      catch(e){showWebError(e);return false;}
      finally{lock.current=false;setBusy(false);}
    }
    setState(s=>({...s,[s.mode]:{...s[s.mode],notes:{...s[s.mode].notes,[id]:note}}}));return true;
  }
  async function signInWeb(){
    if(lock.current||!accessCode)return;
    lock.current=true;setBusy(true);setMessage('');
    try{
      const session=await loginWeb(accessCode.trim());
      if(!session.authenticated||!session.collection)throw new Error('로그인 정보를 불러오지 못했습니다.');
      setWebConfigured(session.configured);setWebAuthenticated(true);setAccessCode('');
      setState(s=>({...s,mode:'live',live:session.collection!}));resetFilters();setSettings(false);
      setMessage(session.collection.characters.length?'저장된 캐릭터를 불러왔습니다.':'로그인 완료 · 동기화 버튼을 눌러 캐릭터를 불러오세요.');
    }catch(e){setMessage(e instanceof Error?e.message:'로그인에 실패했습니다.');}
    finally{lock.current=false;setBusy(false);}
  }
  async function signOutWeb(){
    if(lock.current)return;
    lock.current=true;setBusy(true);
    try{await logoutWeb();clearWebSession();setSettings(false);setMessage('로그아웃했습니다.');}
    catch(e){showWebError(e);}
    finally{lock.current=false;setBusy(false);}
  }
  async function loadWeb(){
    if(lock.current)return;lock.current=true;setBusy(true);setMessage('');
    try{
      const session=await getWebSession();setWebConfigured(session.configured);
      if(!session.authenticated||!session.collection){clearWebSession();setSettings(true);return;}
      setWebAuthenticated(true);setState(s=>({...s,mode:'live',live:session.collection!}));resetFilters();setSettings(false);setMessage('다른 기기의 변경 내용을 불러왔습니다.');
    }catch(e){showWebError(e);}
    finally{lock.current=false;setBusy(false);}
  }
  async function syncWeb(){
    if(lock.current||!webAuthenticated)return;
    lock.current=true;setBusy(true);setMessage('');setProgress('캐릭터 목록 조회 중…');
    try{
      const result=await refreshWeb();
      let current=result.collection;
      setState(s=>({...s,mode:'live',live:current}));resetFilters();setSettings(false);
      const ids=pendingDetails(current.characters).map(c=>c.id);const syncedAt=current.syncedAt;
      const summary:DetailSummary={failed:0,deferred:0,reasons:{}};
      const pause=remainingDetailPause(current);
      if(pause>0){setMessage(syncMessage(current.characters.length,{failed:0,deferred:ids.length,blocked:'rate-limit',retryAfterMs:pause}));return;}
      let done=0;
      if(syncedAt){
        for(let i=0;i<ids.length;i+=12){
          const chunk=ids.slice(i,i+12);
          setProgress('외형과 경험치 조회 중 · '+done+'/'+ids.length+' (기존 조회 결과 유지)');
          const part=await detailsWeb(chunk,syncedAt);
          current=part.collection;
          summary.failed+=part.failed;summary.deferred=(summary.deferred??0)+(part.deferred??0);
          for(const [reason,count] of Object.entries(part.reasons??{})){const k=reason as DetailReason;summary.reasons![k]=(summary.reasons![k]??0)+count;}
          done+=chunk.length;
          const latest=current;setState(s=>({...s,live:latest}));
          if(part.blocked){
            summary.blocked=part.blocked;summary.retryAfterMs=part.retryAfterMs;
            summary.deferred+=ids.length-done;break;
          }
        }
      }
      setMessage(syncMessage(current.characters.length,summary)+(ids.length===0&&current.characters.length?' · 최근 상세 정보 재사용':''));
    }catch(e){showWebError(e);}
    finally{lock.current=false;setBusy(false);setProgress('');}
  }
  async function sync(secret:string,connect=false){
    if(lock.current||Platform.OS==='web')return;
    if(!secret.trim()){setMessage('API Key를 먼저 등록해 주세요.');setSettings(true);return;}
    const pause=remainingDetailPause(state.live);if(!connect&&pause>0){setMessage(syncMessage(state.live.characters.length,{failed:0,deferred:pendingDetails(state.live.characters).length,blocked:'rate-limit',retryAfterMs:pause}));return;}
    lock.current=true;setBusy(true);setMessage('');setProgress('캐릭터 목록 조회 중…');
    try{
      const roster=await fetchRoster(secret);
      if(connect){await writeKey(secret);setKey(secret);setKeyInput('');}
      const syncedAt=new Date().toISOString();
      const cached=mergeRoster(connect?{...state.live,detailPauseUntil:undefined}:state.live,roster,syncedAt);
      setState(s=>({...s,mode:'live',live:cached}));
      resetFilters();setSettings(false);
      const pending=pendingDetails(cached.characters);
      setProgress('외형과 경험치 조회 중…');
      const result=await enrichRoster(pending,secret,(done,total)=>setProgress(`외형과 경험치 조회 중 · ${done}/${total}`));
      setState(s=>{
        const details=new Map(result.characters.map(c=>[c.id,c.basic]));
        return {...s,live:{...s.live,...(result.blocked==='rate-limit'?{detailPauseUntil:new Date(Date.now()+(result.retryAfterMs??DEFAULT_RATE_PAUSE_MS)).toISOString()}:{}),characters:s.live.characters.map(c=>({...c,basic:details.get(c.id)??c.basic}))}};
      });
      setMessage(syncMessage(roster.length,result));
    }catch(e){setMessage(e instanceof Error?e.message:'동기화에 실패했습니다.');}
    finally{lock.current=false;setBusy(false);setProgress('');}
  }
  async function disconnect(){
    if(lock.current)return;
    lock.current=true;setBusy(true);setConfirmDisconnect(false);
    try{await removeKey();setKey(null);setKeyInput('');setState(s=>({...s,mode:'demo',live:{characters:[],notes:s.live.notes,syncedAt:null}}));resetFilters();setMessage('연동을 해제했습니다. 개인 메모는 기기에 남아 있습니다.');setSettings(false);}
    catch{setMessage('연동 해제에 실패했습니다. 다시 시도해 주세요.');}
    finally{lock.current=false;setBusy(false);}
  }
  const accountLabel=(c:Character)=>accounts.length>1?'계정 '+(accounts.indexOf(c.accountId)+1):undefined;
  const cols=wide?2:1;
  const groups=useMemo(()=>Array.from({length:Math.ceil(visible.length/cols)},(_,i)=>visible.slice(i*cols,i*cols+cols)),[visible,cols]);
  if(!loaded)return <SafeAreaView style={[styles.root,{backgroundColor:p.bg,justifyContent:'center',alignItems:'center'}]}><ActivityIndicator color={p.accent}/></SafeAreaView>;
  return <SafeAreaView style={[styles.root,{backgroundColor:p.bg}]}>
    <StatusBar barStyle={state.theme==='dark'?'light-content':'dark-content'} backgroundColor={p.bg}/>
    <View style={[styles.header,{borderBottomColor:p.border,backgroundColor:p.bg}]}>
      <View style={styles.headerInner}>
        <View style={{flexDirection:'row',alignItems:'center',gap:10,flex:1}}>
          <View style={[styles.logo,{backgroundColor:p.accent}]}><Text style={{color:p.inverse,fontSize:22,fontWeight:'900'}}>M</Text></View>
          <View><Text style={[styles.brand,{color:p.ink}]}>Maple Pocket</Text><Text style={{fontSize:11,color:p.muted}}>나의 캐릭터 보관함</Text></View>
        </View>
        <Button p={p} label={state.theme==='light'?'다크':'라이트'} secondary onPress={()=>setState(s=>({...s,theme:s.theme==='light'?'dark':'light'}))}/>
        <Button p={p} label="설정" secondary onPress={()=>setSettings(true)}/>
      </View>
    </View>
    <ScrollView contentContainerStyle={[styles.content, {paddingHorizontal:wide?28:16}]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={[styles.hero,{backgroundColor:p.hero,padding:wide?19:14}]}>
        <View style={{flex:1,gap:7}}>
          <Text style={{color:p.heroText,fontSize:12,fontWeight:'700'}}>{state.mode==='demo'?'DEMO · 예시 데이터':'MY COLLECTION · 내 캐릭터'}</Text>
          <Text style={{fontSize:wide?31:23,fontWeight:'800',color:'#FFFFFF'}}>{narrow?'내 캐릭터':'나의 캐릭터 컬렉션'}</Text>
          <Text style={{fontSize:13,color:p.heroText,lineHeight:19}}>{state.mode==='demo'?'내 계정의 캐릭터를 불러오기 전에 화면을 둘러보세요.':formatTime(state.live.syncedAt)+' 동기화'}</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={()=>state.mode==='live'?(Platform.OS==='web'?(webAuthenticated?syncWeb():setSettings(true)):(key?sync(key):setSettings(true))):setSettings(true)} disabled={busy} style={{backgroundColor:'#E6EEDC',paddingVertical:11,paddingHorizontal:13,borderRadius:12,opacity:busy?.65:1}}>
          <Text style={{fontSize:12,color:'#214C3D',fontWeight:'800'}}>{busy?'조회 중':state.mode==='demo'?'계정 연동':'동기화 ↻'}</Text>
        </Pressable>
      </View>
      <View style={[styles.stats,narrow&&{flexWrap:'wrap'}]}>
        {[['보유 캐릭터',stats.count,'명'],['최고 레벨',stats.highest,'Lv.'],['월드',stats.worlds,'개'],['200레벨 이상',stats.level200,'명']].map(([label,value,unit])=><View key={label} style={[styles.metric,{backgroundColor:p.panel,borderColor:p.border,minWidth:narrow?'46%':wide?130:70}]}>
          <Text style={{color:p.muted,fontSize:11,fontWeight:'600'}}>{label}</Text>
          <View style={{flexDirection:'row',alignItems:'baseline',gap:3}}><Text style={{fontSize:wide?32:24,fontWeight:'800',color:p.ink,fontVariant:['tabular-nums']}}>{value}</Text><Text style={{fontSize:11,color:p.muted}}>{unit}</Text></View>
        </View>)}
      </View>
      {!!(message||progress||storageError)&&<View style={[styles.banner,{backgroundColor:p.warm}]}>{busy&&<ActivityIndicator color={p.orange}/>}<Text style={{color:p.warning,fontSize:12,flex:1,lineHeight:18}} accessibilityLiveRegion="polite">{[progress,message,storageError].filter(Boolean).join('\n')}</Text></View>}
      <View style={{flexDirection:'row',gap:10,alignItems:'center'}}>
        <Chip p={p} label="캐릭터 목록" active={screen==='roster'} onPress={()=>setScreen('roster')}/>
        <Chip p={p} label="육성 목표" active={screen==='goals'} onPress={()=>setScreen('goals')}/>
      </View>
      {screen==='roster'?<>
        <View style={[styles.filters,{backgroundColor:p.panel,borderColor:p.border}]}>
          <Field p={p} value={query} onChangeText={setQuery} placeholder="닉네임, 직업, 별칭 검색" accessibilityLabel="캐릭터 검색"/>
          <View style={styles.filterRow}><Text style={[styles.label,{color:p.muted,minWidth:31}]}>월드</Text><ScrollView style={{flex:1}} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
            <Chip label="전체" active={!world} p={p} onPress={()=>setWorld('')}/>
            {worlds.map(w=><Chip key={w} label={w} active={world===w} p={p} onPress={()=>setWorld(w)}/>)}
          </ScrollView></View>
          {accounts.length>1&&<View style={styles.filterRow}><Text style={[styles.label,{color:p.muted,minWidth:31}]}>계정</Text><ScrollView style={{flex:1}} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}><Chip label="전체" active={!account} p={p} onPress={()=>setAccount('')}/>{accounts.map((a,i)=><Chip key={a} label={'계정 '+(i+1)} active={account===a} p={p} onPress={()=>setAccount(a)}/>)}</ScrollView></View>}
          <View style={styles.filterRow}><Text style={[styles.label,{color:p.muted,minWidth:31}]}>분류</Text><ScrollView style={{flex:1}} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
            {(['전체',...CATEGORIES] as const).map(c=><Chip key={c} label={c} active={category===c} p={p} onPress={()=>setCategory(c)}/>)}
          </ScrollView></View>
        </View>
        <View style={{gap:9}}>
          <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
            <Text style={{fontSize:20,fontWeight:'800',color:p.ink}}>캐릭터 <Text style={{fontSize:14,color:p.muted}}>{visible.length}명</Text></Text>
            <Pressable accessibilityRole="button" accessibilityState={{selected:favorites}} onPress={()=>setFavorites(v=>!v)}><Text style={{fontSize:13,color:favorites?p.orange:p.muted,fontWeight:'700'}}>{favorites?'★':'☆'} 즐겨찾기</Text></Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>{SORTS.map(s=><Chip key={s.value} label={s.label} p={p} active={sort===s.value} onPress={()=>setSort(s.value)}/>)}</ScrollView>
        </View>
        {groups.length?groups.map((row,i)=><View key={i} style={{flexDirection:'row',gap:12}}>
          {row.map(c=><View key={c.id} style={{flex:1,minWidth:0}}><CharacterCard c={c} note={noteFor(collection,c.id)} p={p} onOpen={()=>setSelected(c.id)} onFavorite={()=>updateNote(c.id,{...noteFor(collection,c.id),favorite:!noteFor(collection,c.id).favorite})} accountLabel={accountLabel(c)}/></View>)}
          {wide&&row.length===1&&<View style={{flex:1}}/>}
        </View>):<View style={[styles.empty,{backgroundColor:p.panel,borderColor:p.border}]}><Text style={{fontSize:17,fontWeight:'700',color:p.ink}}>{collection.characters.length?'검색 결과가 없습니다':'표시할 캐릭터가 없습니다'}</Text><Text style={{fontSize:13,color:p.muted,textAlign:'center'}}>{collection.characters.length?'검색어나 필터를 변경해 보세요.':'캐릭터를 불러오거나 30일이 지난 데이터를 동기화해 주세요.'}</Text><Button p={p} label={collection.characters.length?'필터 초기화':'설정 열기'} secondary onPress={collection.characters.length?resetFilters:()=>setSettings(true)}/></View>}
      </>:<>
        <View style={[styles.filters,{backgroundColor:p.panel,borderColor:p.border}]}>
          <Text style={{color:p.ink,fontSize:20,fontWeight:'800'}}>육성 목표 {goalCount}/{goals.length}</Text>
          <Text style={{color:p.muted,fontSize:13}}>목표 레벨을 설정한 캐릭터의 진행 현황입니다.</Text>
          <Progress p={p} value={goals.length?goalCount/goals.length*100:0}/>
        </View>
        {goals.map(c=>{const n=noteFor(collection,c.id); const target=n.targetLevel!;return <Pressable key={c.id} accessibilityRole="button" onPress={()=>setSelected(c.id)} style={[styles.characterCard,{backgroundColor:p.panel,borderColor:p.border,gap:10}]}>
          <View style={{flexDirection:'row',alignItems:'center',gap:12}}><Portrait c={c} p={p}/><View style={{flex:1,gap:5}}><Text style={{fontSize:17,fontWeight:'800',color:p.ink}}>{n.alias||c.name}</Text><Text style={{fontSize:12,color:p.muted}}>{c.job} · Lv.{c.level} → Lv.{target}</Text><Progress p={p} value={c.level/target*100}/></View><Text style={{fontWeight:'800',fontSize:12,color:p.accent}}>{c.level>=target?'달성':target-c.level+' 남음'}</Text></View>
        </Pressable>;})}
        {!goals.length&&<View style={[styles.empty,{backgroundColor:p.panel,borderColor:p.border}]}><Text style={{color:p.muted}}>캐릭터 상세에서 목표 레벨을 설정하세요.</Text><Button label="캐릭터 목록" p={p} secondary onPress={()=>setScreen('roster')}/></View>}
      </>}
      <Text style={{color:p.muted,fontSize:11,textAlign:'center',marginVertical:8}}>Maple Pocket · 개인용 비공식 도구 · Data based on NEXON Open API</Text>
    </ScrollView>
    {!!active&&<Detail key={active.id} character={active} note={noteFor(collection,active.id)} p={p} onClose={()=>setSelected(null)} onSave={async note=>{const ok=await updateNote(active.id,note);if(ok){setSelected(null);setMessage('캐릭터 정보를 저장했습니다.');}return ok;}}/>}
    {settings&&<Panel title="설정" p={p} onClose={()=>{setSettings(false);setConfirmDisconnect(false);setAccessCode('');}}>
      <Text style={[styles.label,{color:p.ink}]}>화면 모드</Text>
      <View style={styles.chips}><Chip p={p} label="예시 데이터" active={state.mode==='demo'} onPress={()=>switchMode('demo')}/>{(key||webAuthenticated)&&<Chip p={p} label="내 캐릭터" active={state.mode==='live'} onPress={()=>Platform.OS==='web'?loadWeb():switchMode('live')}/>}</View>
      <View style={{height:1,backgroundColor:p.border,marginVertical:5}}/>
      <Text style={{fontSize:18,fontWeight:'800',color:p.ink}}>NEXON Open API 연동</Text>
      <Text style={{fontSize:13,color:p.muted,lineHeight:20}}>{Platform.OS==='web'?'웹과 Android 모바일 브라우저에서 개인 접속 코드로 로그인할 수 있습니다. 넥슨 API Key는 서버에서만 관리하며 실제 정보는 브라우저에 저장하지 않습니다.':'본인 계정으로 발급받은 API Key를 등록하면 모든 계정의 캐릭터 목록을 불러옵니다. 키는 모바일 기기의 보안 저장소에만 저장됩니다.'}</Text>
      <Pressable accessibilityRole="link" onPress={()=>Linking.openURL('https://openapi.nexon.com/game/maplestory/')}><Text style={{color:p.accent,fontWeight:'700',textDecorationLine:'underline'}}>NEXON Open API 발급 및 문서 열기</Text></Pressable>
      {Platform.OS==='web'&&<>
        {!webConfigured?<Text style={{color:p.warning,fontSize:13,lineHeight:20}}>웹 서버 연결이 아직 준비되지 않았습니다. 서버 환경 변수와 비공개 저장소를 설정한 뒤 다시 접속하세요.</Text>:webAuthenticated?<>
          <Text style={{color:p.accent,fontSize:13,fontWeight:'700'}}>개인 계정 연결됨</Text>
          <Button p={p} label="넥슨 데이터 동기화" onPress={syncWeb} disabled={busy}/>
          <Button p={p} secondary label="다른 기기 변경 불러오기" onPress={loadWeb} disabled={busy}/>
          <Button p={p} secondary label="로그아웃" onPress={signOutWeb} disabled={busy}/>
        </>:<>
          <Field p={p} secureTextEntry autoCapitalize="none" autoCorrect={false} value={accessCode} onChangeText={setAccessCode} placeholder="개인 접속 코드" accessibilityLabel="개인 접속 코드"/>
          <Button p={p} label={busy?'로그인 중…':'로그인'} onPress={signInWeb} disabled={busy||!accessCode.trim()}/>
        </>}
        <Text style={{color:p.muted,fontSize:12,lineHeight:18}}>Android Chrome에서 브라우저 메뉴 → 홈 화면에 추가 또는 앱 설치를 선택하면 바로 실행할 수 있습니다.</Text>
      </>}
      {Platform.OS!=='web'&&<>
        <Text style={{fontSize:13,color:p.muted}}>{key?'API Key 등록됨 · '+formatTime(state.live.syncedAt):'API Key 미등록'}</Text>
        <Field p={p} secureTextEntry autoCapitalize="none" autoCorrect={false} value={keyInput} onChangeText={setKeyInput} placeholder={key?'새 API Key 입력 (교체 시)':'API Key 입력'} accessibilityLabel="넥슨 API 키"/>
        <Button p={p} label={busy?'조회 중…':key?'새 키로 연동':'API Key 등록 및 연동'} onPress={()=>sync(keyInput.trim(),true)} disabled={busy||!keyInput.trim()}/>
        {!!key&&<Button p={p} secondary label="등록된 키로 동기화" onPress={()=>sync(key)} disabled={busy}/>}
        {!!key&&!confirmDisconnect&&<Pressable disabled={busy} onPress={()=>setConfirmDisconnect(true)}><Text style={{fontSize:13,color:p.danger,textAlign:'center',padding:10}}>연동 해제</Text></Pressable>}
        {confirmDisconnect&&<View style={{gap:8}}><Text style={{color:p.danger,fontSize:13}}>기기에 저장된 API Key와 공식 캐릭터 캐시를 삭제합니다. 메모는 유지됩니다.</Text><Button p={p} label="연동 해제 확인" onPress={disconnect} disabled={busy}/><Button p={p} label="취소" secondary onPress={()=>setConfirmDisconnect(false)}/></View>}
      </>}
      {!!(message||progress)&&<Text accessibilityLiveRegion="polite" style={{color:p.warning,fontSize:13,lineHeight:20}}>{progress||message}</Text>}
      <View style={{height:1,backgroundColor:p.border,marginVertical:5}}/>
      <Text style={{fontSize:12,color:p.muted,lineHeight:18}}>캐릭터 정보는 넥슨 API의 반영 시점에 따라 실제 게임과 다를 수 있습니다. 30일이 지난 공식 API 캐시는 표시하지 않습니다. {Platform.OS==='web'?'웹의 메모와 즐겨찾기는 비공개 서버 저장소에 저장됩니다.':'개인 메모와 즐겨찾기는 기기에만 저장됩니다.'}</Text>
      <Text style={{fontSize:12,color:p.muted}}>Maple Pocket 0.2.0</Text>
    </Panel>}
  </SafeAreaView>;
}

export default function App(){return <SafeAreaProvider><Pocket/></SafeAreaProvider>;}
const styles=StyleSheet.create({
  root:{flex:1},
  header:{borderBottomWidth:1},
  headerInner:{maxWidth:1050,width:'100%',alignSelf:'center',paddingHorizontal:16,paddingVertical:11,flexDirection:'row',alignItems:'center',gap:8},
  logo:{width:39,height:39,borderRadius:13,alignItems:'center',justifyContent:'center'},
  brand:{fontSize:17,fontWeight:'800',letterSpacing:-.4},
  content:{maxWidth:1050,width:'100%',alignSelf:'center',gap:15,paddingTop:17,paddingBottom:25},
  hero:{borderRadius:22,padding:19,flexDirection:'row',alignItems:'center',gap:12},
  stats:{flexDirection:'row',gap:7},
  metric:{flex:1,borderWidth:1,borderRadius:15,paddingHorizontal:9,paddingVertical:12,gap:6},
  button:{paddingVertical:11,paddingHorizontal:13,borderRadius:12,alignItems:'center',justifyContent:'center'},
  chip:{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,justifyContent:'center',alignItems:'center'},
  chips:{flexDirection:'row',gap:7,flexWrap:'wrap'},
  horizontalChips:{flexDirection:'row',gap:6,alignItems:'center',paddingRight:3},
  input:{borderRadius:12,borderWidth:1,paddingHorizontal:13,paddingVertical:12,fontSize:15,minHeight:46},
  filters:{borderWidth:1,borderRadius:17,padding:13,gap:12},
  filterRow:{flexDirection:'row',alignItems:'center',gap:8},
  label:{fontSize:13,fontWeight:'700'},
  characterCard:{borderWidth:1,borderRadius:17,padding:13,minHeight:114},
  cardMain:{flexDirection:'row',alignItems:'center',gap:10},
  banner:{borderRadius:12,padding:12,flexDirection:'row',alignItems:'center',gap:10},
  empty:{borderWidth:1,borderRadius:16,padding:25,alignItems:'center',gap:10},
  overlay:{flex:1,backgroundColor:'#101D17A8',alignItems:'center',justifyContent:'center',padding:16},
  modal:{width:'100%',maxWidth:520,maxHeight:'90%',borderWidth:1,borderRadius:22,padding:19},
  detailHero:{borderRadius:18,padding:14,flexDirection:'row',alignItems:'center',gap:14},
});
