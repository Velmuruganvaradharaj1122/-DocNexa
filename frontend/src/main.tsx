import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Provider,useDispatch,useSelector} from 'react-redux';
import {api,store,RootState,navigate,User} from './store';
import Scene from './Scene';
import {BotDrawer} from './Bot';
import {DocumentDetail} from './DocumentDetail';
import {AdministrationPage,WorkflowsPage} from './AdminPages';
import {ArrowRight,Bell,Bot,Check,ChevronDown,ChevronLeft,ChevronRight,ClipboardCheck,CircleAlert,Clock,Database,Download,Eye,EyeOff,Files,GitBranch,History,LayoutDashboard,LoaderCircle,LogOut,Menu,Search,Settings,Star,Trash2,UploadCloud,X} from 'lucide-react';
import './style.css';
import './dms.css';
const DocNexaLogo = new URL('./Image/LOGO_RED.jpg', import.meta.url).href;
function errorText(e:any){return e?.data?.detail||'Request failed. Check server logs.'}
type UploadedDocument={id:number;title:string};
type UploadTask={id:number;files:string[];documents?:UploadedDocument[];progress:number;status:'uploading'|'processing'|'complete'|'error';error?:string};
type PortalNotification={id:number;message:string;key:string;read:boolean;created:string;document_id?:number;document_title?:string};
function uploadError(xhr:XMLHttpRequest){try{const body=JSON.parse(xhr.responseText);if(typeof body.detail==='string')return body.detail}catch{}return xhr.statusText||`Upload failed (HTTP ${xhr.status})`}
function parseUploadedDocuments(responseText:string):UploadedDocument[]{const response:unknown=JSON.parse(responseText);if(!Array.isArray(response))throw new Error('The server response did not contain document details.');return response.map((item:unknown)=>{if(typeof item!=='object'||item===null||!('id'in item)||!('title'in item)||typeof item.id!=='number'||typeof item.title!=='string')throw new Error('The server response did not contain valid document details.');return{id:item.id,title:item.title}})}
function relativeTime(value:string){const minutes=Math.max(0,Math.floor((Date.now()-new Date(value).getTime())/60000));if(!Number.isFinite(minutes))return'Recently';if(minutes<1)return'Just now';if(minutes<60)return`${minutes} min ago`;const hours=Math.floor(minutes/60);if(hours<24)return`${hours} hr ago`;const days=Math.floor(hours/24);return days===1?'Yesterday':`${days} days ago`}
function Login(){
 const [username,setUsername]=useState('');
 const [password,setPassword]=useState('');
 const [showPassword,setShowPassword]=useState(false);
 const [error,setError]=useState('');
 const csrf=api.useCsrfQuery();
 const [login,{isLoading}]=api.useLoginMutation();
 return <main className="login"><section className="login-hero"><div className="brand"><img src={DocNexaLogo} alt="DocNexa"/></div><Scene/><h1>Documents.<br/>Organized. Secure.</h1></section><section className="login-form"><form onSubmit={async event=>{event.preventDefault();try{await csrf.refetch().unwrap();await login({username,password}).unwrap()}catch(error){setError(errorText(error))}}}><h2>Welcome back</h2><label>Username<input required value={username} onChange={event=>setUsername(event.target.value)}/></label><label>Password<div className="password-input"><input type={showPassword?'text':'password'} required value={password} onChange={event=>setPassword(event.target.value)}/><button className="password-toggle" type="button" aria-label={showPassword?'Hide password':'Show password'} aria-pressed={showPassword} onClick={()=>setShowPassword(visible=>!visible)}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>{error&&<p className="error">{error}</p>}<button disabled={isLoading}>Sign in</button></form></section></main>
}
function useAction(){const [write]=api.useWriteMutation();const [msg,M]=useState('');return {msg,run:async(url:string,body?:any,method='POST')=>{try{const result=await write({url,body,method}).unwrap();M('Saved successfully');return result}catch(e){M(errorText(e));return null}}}}
function MasterConfigCell({master}:{master:{kind:string;name:string;config?:Record<string,unknown>|null}}){
 const config=master.config&&typeof master.config==='object'&&!Array.isArray(master.config)?master.config:{};
 if(master.kind==='tag'){
  const color=typeof config.color==='string'&&config.color.trim()?config.color:'#13766f';
  return <span className="master-config-color"><i style={{backgroundColor:color}}/>{color}</span>;
 }
 if(master.kind==='custom_field'){
  if(!Array.isArray(config.keywords))return <span className="master-config-summary">Matches field name: {master.name}</span>;
  const keywords=config.keywords.map(String).filter(Boolean);
  return <span className="master-config-summary">{keywords.length?`Keywords: ${keywords.join(', ')}`:'No keywords configured'}</span>;
 }
 const entries=Object.entries(config);
 if(!entries.length)return <span className="master-config-empty">No additional settings</span>;
 return <span className="master-config-summary">{entries.map(([key,value])=>`${key}: ${typeof value==='object'?JSON.stringify(value):String(value)}`).join(', ')}</span>;
}
function Table({rows}:{rows:any[]}){if(!rows?.length)return <p>No records.</p>;const cols=Object.keys(rows[0]);return <div className="tablewrap"><table><thead><tr>{cols.map(k=><th key={k}>{k==='config'?'Configuration':k.replaceAll('_',' ')}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{cols.map(k=><td key={k}>{k==='config'&&typeof r.kind==='string'&&typeof r.name==='string'?<MasterConfigCell master={r}/>:typeof r[k]==='object'?JSON.stringify(r[k]):String(r[k]??'')}</td>)}</tr>)}</tbody></table></div>}
function Detail({id,close,onAskAi}:{id:number;close:()=>void;onAskAi?:(doc:{id:number;title:string})=>void}){const q=api.useReadQuery(`documents/${id}/`),m=api.useReadQuery('masters/'),u=api.useReadQuery('users/');const a=useAction();const d=q.data;const [title,T]=useState<string|null>(null),[expiry,X]=useState<string|null>(null),[meta,M]=useState<string|null>(null),[type,Y]=useState<string|null>(null),[tags,G]=useState<string[]|null>(null),[note,N]=useState(''),[review,R]=useState(''),[share,S]=useState(''),[preview,V]=useState('');React.useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview)},[preview]);if(!d)return <section><button onClick={close}>Back</button><p>{q.isError?'Cannot load document':'Loading...'}</p></section>;const v=d.versions.at(-1);const url=`documents/${id}/`;const ids=(s:string)=>s.split(',').map(x=>Number(x.trim())).filter(x=>x>0);return <section><button onClick={close}>Back to documents</button><h2>{d.title}</h2><p>{d.status} · {d.processing} · {d.error}</p><p>{a.msg}</p><div className="actions">{onAskAi&&<button onClick={()=>onAskAi({id:d.id,title:d.title})}><Bot size={15}/> Ask Bijili</button>}<button onClick={()=>a.run(url,{action:'favorite'})}>Toggle favorite</button>{v&&<a href={`/api/v1/${url}versions/${v.id}/`}>Download original</a>}{v&&<a href={`/api/v1/${url}versions/${v.id}/?archive=1`}>Download PDF</a>}</div><div className="detailgrid"><article className="panel"><h3>PDF preview</h3>{v&&<button onClick={async()=>{try{const r=await fetch(`/api/v1/${url}versions/${v.id}/?archive=1`);if(!r.ok)throw Error();V(URL.createObjectURL(new Blob([await r.arrayBuffer()],{type:'application/pdf'})))}catch{alert('Processed PDF is not available')}}}>Load preview</button>}{preview&&<iframe title="PDF preview" src={preview} style={{width:'100%',height:450,border:0}}/>}<h3>Extracted content</h3><pre className="ocr">{d.text||'No extracted text yet'}</pre><h3>Version history</h3>{d.versions.map((x:any)=><p key={x.id}><a href={`/api/v1/${url}versions/${x.id}/`}>{x.filename}</a> · {x.created}</p>)}<h3>Notes</h3><Table rows={d.notes}/><textarea value={note} onChange={e=>N(e.target.value)} placeholder="Add note"/><button onClick={async()=>{if(await a.run(url,{action:'note',body:note}))N('')}}>Add note</button><h3>Approval history</h3><Table rows={d.approvals}/></article><article className="panel"><h3>Metadata</h3>{d.can_edit?<><label>Title<input value={title??d.title} onChange={e=>T(e.target.value)}/></label><label>Expiry<input type="date" value={expiry??d.expiry??''} onChange={e=>X(e.target.value)}/></label><label>Document type<select value={type??String(d.document_type??'')} onChange={e=>Y(e.target.value)}><option value="">None</option>{m.data?.filter((x:any)=>x.kind==='type').map((x:any)=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Tags<select multiple value={tags??d.tags.map(String)} onChange={e=>G(Array.from(e.target.selectedOptions,x=>x.value))}>{m.data?.filter((x:any)=>x.kind==='tag').map((x:any)=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Custom metadata (JSON)<textarea value={meta??JSON.stringify(d.metadata,null,2)} onChange={e=>M(e.target.value)}/></label><button onClick={()=>{try{void a.run(url,{title:title??d.title,expiry:expiry??d.expiry,metadata:JSON.parse(meta??JSON.stringify(d.metadata)),document_type:Number(type??d.document_type)||null,tags:(tags??d.tags).map(Number)},'PATCH')}catch{alert('Invalid JSON')}}}>Save metadata</button><h3>Processing</h3><button onClick={()=>a.run(url,{action:'retry'})}>Retry OCR</button><label>Upload new version<input type="file" onChange={e=>{const f=e.target.files?.[0];if(f){const b=new FormData();b.append('action','version');b.append('file',f);void a.run(url,b)}}}/></label><h3>Sharing & approvals</h3><p>Available users: {u.data?.map((x:any)=>`${x.id}: ${x.username}`).join(', ')}</p><input placeholder="Viewer IDs, comma separated" value={share} onChange={e=>S(e.target.value)}/><button onClick={()=>a.run(url,{action:'share',users:ids(share)})}>Replace sharing list</button><input placeholder="Reviewer IDs in approval order" value={review} onChange={e=>R(e.target.value)}/><button onClick={()=>a.run(url,{action:'submit',reviewers:ids(review)})}>Submit for approval</button><hr/><button onClick={async()=>{if(d.deleted){if(await a.run(url,{action:'restore'}))close()}else if(confirm('Move document to recycle bin?')){if(await a.run(url,undefined,'DELETE'))close()}}}>{d.deleted?'Restore':'Move to recycle bin'}</button></>:<pre>{JSON.stringify(d.metadata,null,2)}</pre>}</article></div></section>}
type DocumentFilterState={tags:string[];tagMode:'any'|'all';correspondent:string;documentType:string;storagePath:string;metadataField:string;metadataValue:string;dateField:'created'|'expiry';dateFrom:string;dateTo:string;permission:'all'|'owned'|'shared'};
type MasterOption={id:number;kind:string;name:string;config?:{color?:string}};
const emptyDocumentFilters:DocumentFilterState={tags:[],tagMode:'any',correspondent:'',documentType:'',storagePath:'',metadataField:'',metadataValue:'',dateField:'created',dateFrom:'',dateTo:'',permission:'all'};
function FilterMenu({label,active,open,onToggle,children}:{label:string;active?:boolean;open:boolean;onToggle:()=>void;children:React.ReactNode}){
 return <details open={open} className={'filter-menu'+(active?' is-active':'')}><summary onClick={e=>{e.preventDefault();onToggle()}}>{label}{active&&<span className="filter-active-mark"/>}<ChevronDown size={14}/></summary><div className="filter-menu-panel">{children}</div></details>;
}
function DocumentFilterBar({filters,onChange,masters}:{filters:DocumentFilterState;onChange:(filters:DocumentFilterState)=>void;masters:MasterOption[]}){
 const [tagSearch,setTagSearch]=useState('');
 const [openMenu,setOpenMenu]=useState<string|null>(null);
 const barRef=React.useRef<HTMLDivElement>(null);
 React.useEffect(()=>{
  const onDown=(e:MouseEvent)=>{if(barRef.current&&!barRef.current.contains(e.target as Node))setOpenMenu(null)};
  document.addEventListener('mousedown',onDown);
  return ()=>document.removeEventListener('mousedown',onDown);
 },[]);
 const toggle=(name:string)=>setOpenMenu(cur=>cur===name?null:name);
 const update=<K extends keyof DocumentFilterState,>(key:K,value:DocumentFilterState[K])=>onChange({...filters,[key]:value});
 const updateTag=(id:string,checked:boolean)=>{if(!checked)return update('tags',filters.tags.filter(tag=>tag!==id));if(filters.tagMode==='all')return update('tags',id==='none'?['none']:[...filters.tags.filter(tag=>tag!=='none'),id]);update('tags',[...filters.tags,id])};
 const options=(kind:string)=>masters.filter(master=>master.kind===kind);
 const filteredTags=options('tag').filter(tag=>tag.name.toLowerCase().includes(tagSearch.toLowerCase()));
 const hasFilters=filters.tags.length>0||!!filters.correspondent||!!filters.documentType||!!filters.storagePath||!!filters.metadataField||!!filters.dateFrom||!!filters.dateTo||filters.permission!=='all';
 return <div className="document-filter-area" ref={barRef}>
  <div className="document-filters">
   <FilterMenu label="Tags" active={filters.tags.length>0} open={openMenu==='Tags'} onToggle={()=>toggle('Tags')}>
    <label className="filter-search"><Search size={15}/><input aria-label="Search tags" placeholder="Filter tags" value={tagSearch} onChange={event=>setTagSearch(event.target.value)}/></label>
    <div className="tag-match-options"><label><input type="radio" name="tag-match" checked={filters.tagMode==='any'} onChange={()=>update('tagMode','any')}/>Match any</label><label><input type="radio" name="tag-match" checked={filters.tagMode==='all'} onChange={()=>onChange({...filters,tagMode:'all',tags:filters.tags.filter(tag=>tag!=='none').length?filters.tags.filter(tag=>tag!=='none'):filters.tags})}/>Match all</label><button type="button" className="tag-clear-selection" aria-label="Clear selected tags" disabled={filters.tags.length===0} onClick={()=>update('tags',[])}>Clear</button></div>
    <div className="filter-check-list"><label><input type="checkbox" checked={filters.tags.includes('none')} onChange={event=>updateTag('none',event.target.checked)}/><span>Not assigned</span></label>{filteredTags.map(tag=><label key={tag.id}><input type="checkbox" checked={filters.tags.includes(String(tag.id))} onChange={event=>updateTag(String(tag.id),event.target.checked)}/><span className="tag-pill" style={{background:tag.config?.color||'#13766f'}}>{tag.name}</span></label>)}{filteredTags.length===0&&<p className="filter-no-options">{options('tag').length?'No matching tags':'No tags configured'}</p>}</div>
   </FilterMenu>
   <FilterMenu label="Correspondent" active={!!filters.correspondent} open={openMenu==='Correspondent'} onToggle={()=>toggle('Correspondent')}><select aria-label="Filter by correspondent" value={filters.correspondent} onChange={event=>update('correspondent',event.target.value)}><option value="">All correspondents</option>{options('correspondent').map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></FilterMenu>
   <FilterMenu label="Document type" active={!!filters.documentType} open={openMenu==='Document type'} onToggle={()=>toggle('Document type')}><select aria-label="Filter by document type" value={filters.documentType} onChange={event=>update('documentType',event.target.value)}><option value="">All document types</option>{options('type').map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></FilterMenu>
   <FilterMenu label="Storage path" active={!!filters.storagePath} open={openMenu==='Storage path'} onToggle={()=>toggle('Storage path')}><select aria-label="Filter by storage path" value={filters.storagePath} onChange={event=>update('storagePath',event.target.value)}><option value="">All storage paths</option>{options('storage_path').map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></FilterMenu>
   <FilterMenu label="Additional fields" active={!!filters.metadataField&&!!filters.metadataValue} open={openMenu==='Additional fields'} onToggle={()=>toggle('Additional fields')}><select aria-label="Additional field name" value={filters.metadataField} onChange={event=>update('metadataField',event.target.value)}><option value="">Choose a field</option>{options('custom_field').map(item=><option key={item.id} value={item.name}>{item.name}</option>)}</select><input aria-label="Additional field value" placeholder="Value contains…" value={filters.metadataValue} onChange={event=>update('metadataValue',event.target.value)}/>{options('custom_field').length===0&&<p className="filter-hint">Add custom fields in Master data to filter them here.</p>}</FilterMenu>
   <FilterMenu label="Date" active={!!filters.dateFrom||!!filters.dateTo} open={openMenu==='Date'} onToggle={()=>toggle('Date')}><label className="filter-field-label">Date field<select aria-label="Date field" value={filters.dateField} onChange={event=>update('dateField',event.target.value as 'created'|'expiry')}><option value="created">Created date</option><option value="expiry">Expiry date</option></select></label><div className="filter-date-range"><label className="filter-field-label">From<input aria-label="Date from" type="date" value={filters.dateFrom} onChange={event=>update('dateFrom',event.target.value)}/></label><label className="filter-field-label">To<input aria-label="Date to" type="date" value={filters.dateTo} onChange={event=>update('dateTo',event.target.value)}/></label></div></FilterMenu>
   <FilterMenu label="Permissions" active={filters.permission!=='all'} open={openMenu==='Permissions'} onToggle={()=>toggle('Permissions')}><select aria-label="Filter by permissions" value={filters.permission} onChange={event=>update('permission',event.target.value as DocumentFilterState['permission'])}><option value="all">All accessible documents</option><option value="owned">Owned by me</option><option value="shared">Shared with me</option></select></FilterMenu>
  </div>
  {hasFilters&&<button type="button" className="filter-reset" onClick={()=>{onChange({...emptyDocumentFilters});setOpenMenu(null)}}>× Reset filters</button>}
 </div>;
}
function Documents({mode,onUpload,selectedDocumentId,onOpenDocument,onCloseDocument,onAskAi}:{mode:string;onUpload:(files:File[])=>void;selectedDocumentId:number|null;onOpenDocument:(document:UploadedDocument)=>void;onCloseDocument:(id:number)=>void;onAskAi:(doc:{id:number;title:string})=>void}){
 const [term,setTerm]=useState('');
 const [filters,setFilters]=useState<DocumentFilterState>({...emptyDocumentFilters});
 const [page,setPage]=useState(1);
 const [name,setName]=useState('');
 const actions=useAction();
 const params=new URLSearchParams({q:term,page:String(page),trash:mode==='Recycle bin'?'1':'0',favorites:mode==='Favorites'?'1':'0'});
 if(filters.tags.length){params.set('tags',filters.tags.join(','));params.set('tag_mode',filters.tagMode);}
 if(filters.correspondent)params.set('correspondent',filters.correspondent);
 if(filters.documentType)params.set('document_type',filters.documentType);
 if(filters.storagePath)params.set('storage_path',filters.storagePath);
 if(filters.metadataField&&filters.metadataValue.trim()){params.set('metadata_field',filters.metadataField);params.set('metadata_value',filters.metadataValue.trim());}
 if(filters.dateFrom||filters.dateTo){params.set('date_field',filters.dateField);if(filters.dateFrom)params.set('date_from',filters.dateFrom);if(filters.dateTo)params.set('date_to',filters.dateTo);}
 if(filters.permission!=='all')params.set('permission',filters.permission);
 const query=api.useReadQuery(`documents/?${params.toString()}`,{pollingInterval:5000});
 const saved=api.useReadQuery('saved/');
 const mastersQuery=api.useReadQuery('masters/');
 const masters:MasterOption[]=mastersQuery.data||[];
 const isFiltered=!!term.trim()||filters.tags.length>0||!!filters.correspondent||!!filters.documentType||!!filters.storagePath||!!filters.metadataField||!!filters.dateFrom||!!filters.dateTo||filters.permission!=='all';
 if(selectedDocumentId!==null)return <DocumentDetail key={selectedDocumentId} id={selectedDocumentId} onClose={()=>onCloseDocument(selectedDocumentId)} onAskAi={onAskAi} onOpenDocument={onOpenDocument}/>;
 return <section className="documents-page">
  <div className="actions document-actions">
   <label className="search-field"><Search size={17}/><input aria-label="Search title, content or metadata" placeholder="Search title, content or metadata" value={term} onChange={event=>{setTerm(event.target.value);setPage(1)}}/></label>
   {mode==='Documents'&&<label className="upload"><UploadCloud size={17}/><span>Upload files</span><input aria-label="Upload files" type="file" multiple onChange={event=>{const files=Array.from(event.target.files||[]);if(files.length)onUpload(files);event.currentTarget.value='';}}/></label>}
   <a className="toolbar-link" href="/api/v1/report/"><Download size={16}/>Export CSV</a>
   <span className="record-count">{query.data?.count??0} documents</span>
  </div>
  <DocumentFilterBar filters={filters} onChange={next=>{setFilters(next);setPage(1)}} masters={masters}/>
  <p className="action-message">{actions.msg}</p>
  <div className="actions saved-search-actions"><input aria-label="Saved search name" placeholder="Saved search name" value={name} onChange={event=>setName(event.target.value)}/><button onClick={()=>actions.run('saved/',{name,query:term})}>Save search</button><select aria-label="Saved searches" onChange={event=>{setTerm(event.target.value);setFilters({...emptyDocumentFilters});setPage(1)}}><option value="">Saved searches</option>{saved.data?.map((search:any)=><option key={search.id} value={search.query}>{search.name}</option>)}</select></div>
  {query.isError&&<p className="error">Could not load documents.</p>}
  <div className="tablewrap"><table><thead><tr><th>Title</th><th>Correspondent</th><th>Document type</th><th>Storage path</th><th>Tags</th><th>Owner</th><th>Status</th><th>OCR</th><th>Expiry</th></tr></thead><tbody>{query.data?.items.map((document:any)=><tr key={document.id}><td><button className="link" onClick={()=>onOpenDocument({id:document.id,title:document.title})}>{document.favorite?'★ ':''}{document.title}</button></td><td>{document.correspondent_name||'—'}</td><td>{document.document_type_name||'—'}</td><td>{document.can_edit&&!document.deleted?<select className="table-storage-path" aria-label={`Storage path for ${document.title}`} value={document.storage_path||''} onChange={event=>void actions.run(`documents/${document.id}/`,{storage_path:event.target.value||null},'PATCH')}><option value="">Not assigned</option>{masters.filter(master=>master.kind==='storage_path').map(master=><option key={master.id} value={master.id}>{master.name}</option>)}</select>:document.storage_path_name||'—'}</td><td>{document.tag_items?.length?document.tag_items.map((tag:any)=><span key={tag.id} className="tag-pill" style={{background:tag.color}}>{tag.name}</span>):'—'}</td><td>{document.owner}</td><td><span className="status">{document.status}</span></td><td>{document.processing}</td><td>{document.expiry||'—'}</td></tr>)}{query.data&&query.data.items.length===0&&<tr><td className="empty-state" colSpan={9}><strong>{isFiltered||mode!=='Documents'?'No documents match these filters':'No documents yet'}</strong><span>{isFiltered?'Change or reset a filter to see more results.':'Upload a file to start building your archive.'}</span></td></tr>}</tbody></table></div>
  <div className="actions pagination"><button disabled={page<=1} onClick={()=>setPage(page-1)}><ChevronLeft size={16}/>Previous</button><span>Page {page} <span className="pagination-divider">/</span> {Math.max(1,Math.ceil((query.data?.count??0)/25))}</span><button disabled={page*25>=(query.data?.count??0)} onClick={()=>setPage(page+1)}>Next<ChevronRight size={16}/></button></div>
 </section>
}
function Masters(){const q=api.useReadQuery('masters/'),a=useAction();const [kind,K]=useState('department'),[name,N]=useState('');return <><h1>Master data</h1><form className="actions" onSubmit={e=>{e.preventDefault();void a.run('masters/',{kind,name})}}><select value={kind} onChange={e=>K(e.target.value)}>{['department','company','location','category','type','correspondent','tag','custom_field','retention','storage_path'].map(k=><option key={k}>{k}</option>)}</select><input required value={name} onChange={e=>N(e.target.value)} placeholder="Name"/><button>Create</button></form><p>{a.msg}</p><Table rows={q.data||[]}/><a href="/admin/core/master/">Edit masters in administration</a></>}
function Approvals(){const q=api.useReadQuery('approvals/'),a=useAction();const [id,I]=useState<number|null>(null),[remarks,R]=useState('');if(id!==null)return <Detail id={id} close={()=>I(null)}/>;return <><h1>Pending approvals</h1><p>{a.msg}</p><textarea placeholder="Remarks (required for return/reject)" value={remarks} onChange={e=>R(e.target.value)}/>{q.data?.map((x:any)=><article className="panel" key={x.id}><button className="link" onClick={()=>I(x.document_id)}>{x.document__title}</button><p>Stage {x.stage+1}</p><div className="actions">{['approved','returned','rejected'].map(decision=><button key={decision} onClick={()=>a.run('approvals/',{id:x.id,decision,remarks})}>{decision}</button>)}</div></article>)}</>}
function Notifications(){const q=api.useReadQuery('notifications/',{pollingInterval:10000}),a=useAction();return <><h1>Notifications</h1>{q.data?.map((x:any)=><article className="panel" key={x.id}>{x.message} {!x.read&&<button onClick={()=>a.run('notifications/',{id:x.id})}>Mark read</button>}</article>)}<p>{a.msg}</p></>}
function Dashboard({onUpload,onOpenDocument}:{onUpload:(files:File[])=>void;onOpenDocument:(document:UploadedDocument)=>void}){
 const dispatch=useDispatch();
 const uploadInput=React.useRef<HTMLInputElement>(null);
 const q=api.useReadQuery('dashboard/',{pollingInterval:5000});
 const docs=api.useReadQuery('documents/?page=1',{pollingInterval:10000});
 const latest=(docs.data?.items||[]).slice(0,5);
 const uploadActivity=q.data?.upload_activity||[];
 const maxUploads=Math.max(1,...uploadActivity.map((day:any)=>day.count));
 const processingTotal=q.data?.documents||0;
 const processingMetrics=[
  {key:'queued',label:'Queued',tone:'queued'},
  {key:'processing',label:'In progress',tone:'processing'},
  {key:'ready',label:'Ready',tone:'ready'},
  {key:'failed',label:'Failed',tone:'failed'}
 ];
 const metrics=[
  {key:'documents',label:'Total documents',icon:Files,tone:'teal'},
  {key:'pending_approvals',label:'Awaiting review',icon:ClipboardCheck,tone:'amber'},
  {key:'queued',label:'Processing',icon:LoaderCircle,tone:'blue'},
  {key:'failed',label:'Needs attention',icon:CircleAlert,tone:'rose'}
 ];
 return <section className="dashboard-page">
  <div className="dashboard-heading"><div><p className="dashboard-kicker">YOUR WORKSPACE</p><h1>Good to have you back</h1><p className="dashboard-intro">Here’s what’s happening across your document archive.</p></div><button className="dashboard-primary" onClick={()=>uploadInput.current?.click()}><UploadCloud size={17}/>Upload documents</button><input ref={uploadInput} type="file" multiple hidden aria-label="Choose documents to upload" onChange={event=>{const files=Array.from(event.target.files||[]);if(files.length)onUpload(files);event.currentTarget.value='';}}/></div>
  <div className="dashboard-metrics">{metrics.map(({key,label,icon:Icon,tone})=><article className="dashboard-metric" key={key}><span className={'dashboard-metric-icon '+tone}><Icon size={19}/></span><div><span>{label}</span><strong>{q.data?.[key]??'—'}</strong></div></article>)}</div>
  <div className="dashboard-analytics" aria-label="Document analytics">
   <section className="dashboard-section analytics-card"><div className="dashboard-section-head"><div><h2>Upload activity</h2><p>Documents added over the last 7 days</p></div><span className="analytics-period">Last 7 days</span></div>
    {q.isError?<p className="analytics-empty">Couldn’t load upload activity.</p>:<div className="activity-chart" role="img" aria-label="Daily document uploads over the last seven days">{uploadActivity.map((day:any)=>{const count=Number(day.count)||0;const height=count?Math.max(8,count/maxUploads*100):3;return <div className="activity-column" key={day.date} aria-label={`${day.date}: ${count} uploads`}><span className="activity-count">{count}</span><div className="activity-track"><span className="activity-bar" style={{height:`${height}%`}}/></div><small>{new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined,{weekday:'short'})}</small></div>})}</div>}
   </section>
   <section className="dashboard-section analytics-card"><div className="dashboard-section-head"><div><h2>Processing overview</h2><p>Current state of documents in your archive</p></div><span className="analytics-total">{processingTotal} total</span></div>
    <div className="processing-list">{processingMetrics.map(({key,label,tone})=>{const count=Number(q.data?.processing_breakdown?.[key])||0;const share=processingTotal?Math.round(count/processingTotal*100):0;return <div className="processing-item" key={key}><div className="processing-item-label"><span className={'processing-dot '+tone}/><span>{label}</span><strong>{count}</strong></div><div className="processing-track" aria-hidden="true"><span className={tone} style={{width:`${share}%`}}/></div></div>})}</div>
   </section>
  </div>
  <div className="dashboard-grid">
   <section className="dashboard-section recent-section"><div className="dashboard-section-head"><div><h2>Recently added</h2><p>Your latest files in the archive</p></div><button className="dashboard-text-button" onClick={()=>dispatch(navigate('Documents'))}>View all <ArrowRight size={15}/></button></div>
    {docs.isError?<p className="dashboard-empty">Couldn’t load recent documents. Try again in a moment.</p>:latest.length?<div className="recent-list">{latest.map((doc:any)=><button className="recent-row" key={doc.id} onClick={()=>onOpenDocument({id:doc.id,title:doc.title})}><span className="recent-file-icon"><Files size={18}/></span><span className="recent-file-copy"><strong>{doc.title}</strong><small>{doc.owner||'Document'} · {doc.processing||doc.status||'In archive'}</small></span><span className={'recent-status '+(doc.processing==='failed'?'is-failed':doc.processing==='queued'?'is-queued':'')}>{doc.processing||doc.status||'Ready'}</span><ArrowRight className="recent-chevron" size={16}/></button>)}</div>:<div className="dashboard-empty"><span className="empty-file-icon"><Files size={22}/></span><strong>Your archive is ready</strong><p>Upload your first document to keep important files together.</p><button onClick={()=>uploadInput.current?.click()}><UploadCloud size={15}/>Upload a document</button></div>}
   </section>
   <aside className="dashboard-side">
    <section className="dashboard-section attention-section"><div className="dashboard-section-head"><div><h2>Needs your attention</h2><p>Items that may need a next step</p></div></div>
     <button className="attention-link" onClick={()=>dispatch(navigate('Approvals'))}><span className="attention-icon amber"><ClipboardCheck size={18}/></span><span><strong>Pending approvals</strong><small>Review documents waiting for you</small></span><b>{q.data?.pending_approvals??'—'}</b><ArrowRight size={15}/></button>
     <button className="attention-link" onClick={()=>dispatch(navigate('Documents'))}><span className="attention-icon rose"><CircleAlert size={18}/></span><span><strong>Failed processing</strong><small>Check files that need attention</small></span><b>{q.data?.failed??'—'}</b><ArrowRight size={15}/></button>
    </section>
    <section className="dashboard-tip"><span><Clock size={17}/></span><div><strong>Keep work moving</strong><p>Review approvals and check processing items regularly to keep your archive up to date.</p></div></section>
   </aside>
  </div>
 </section>
}
function UploadPanel({uploads,onDismiss,onClose,onOpenDocument}:{uploads:UploadTask[];onDismiss:(id:number)=>void;onClose:()=>void;onOpenDocument:(document:UploadedDocument)=>void}){
 return <section className="upload-panel" aria-label="Upload progress">
  <div className="upload-panel-head"><div><strong>Uploads</strong><span>{uploads.filter(task=>task.status==='uploading'||task.status==='processing').length} in progress</span></div><button className="upload-panel-close" aria-label="Hide upload progress" onClick={onClose}><X size={17}/></button></div>
  <div className="upload-task-list">{[...uploads].reverse().map(task=>{
   const active=task.status==='uploading'||task.status==='processing';
   const filename=task.files[0];
   return <article className="upload-task" key={task.id}>
    <div className="upload-task-heading"><span className="upload-task-name" title={task.files.join(', ')}>{filename}{task.files.length>1?` + ${task.files.length-1} more`:''}</span>{!active&&<button className="upload-dismiss" aria-label={`Dismiss ${filename}`} onClick={()=>onDismiss(task.id)}><X size={15}/></button>}</div>
    <div className={'upload-task-status '+task.status}>{task.status==='uploading'?`Uploading · ${task.progress}%`:task.status==='processing'?'Finishing upload…':task.status==='complete'?<><Check size={14}/>Upload complete</>:`Upload failed: ${task.error}`}</div>
    {(active||task.status==='complete')&&<progress className="upload-progress" value={task.progress} max={100} aria-label={`Upload progress for ${filename}`}/>}
    {task.status==='complete'&&task.documents?.map(document=><button className="upload-open-document" key={document.id} onClick={()=>onOpenDocument(document)}>Open document<ArrowRight size={14}/></button>)}
   </article>
  })}</div>
 </section>
}
function NotificationPanel({items,isLoading,isError,actionError,onRemove,onRemoveAll,onOpenDocument}:{items:PortalNotification[];isLoading:boolean;isError:boolean;actionError:string;onRemove:(id:number)=>void;onRemoveAll:()=>void;onOpenDocument:(notification:PortalNotification)=>void}){
 return <section className="notification-panel" role="dialog" aria-label="Notifications">
  <div className="notification-panel-heading"><strong>Notifications</strong><button disabled={items.length===0} onClick={onRemoveAll}><Check size={14}/>Remove all</button></div>
  {actionError&&<p className="notification-error" role="alert">{actionError}</p>}
  {isLoading&&items.length===0&&<p className="notification-empty">Loading notifications…</p>}
  {isError&&<p className="notification-error" role="alert">Could not load notifications.</p>}
  {!isLoading&&!isError&&items.length===0&&<p className="notification-empty">You’re all caught up.</p>}
  <div className="notification-list">{items.map(notification=><article className={'notification-card '+(!notification.read?'unread':'')} key={notification.id}>
   <Check className="notification-check" size={15}/>
   <div className="notification-content"><p>{notification.message}</p>{notification.document_id&&notification.document_title&&<button className="notification-open-document" onClick={()=>onOpenDocument(notification)}>Open document</button>}</div>
   <time>{relativeTime(notification.created)}</time>
   {!notification.read&&<span className="notification-unread-dot" aria-label="Unread"/>}
   <button className="notification-remove" aria-label="Remove notification" onClick={()=>onRemove(notification.id)}><X size={15}/></button>
  </article>)}</div>
 </section>
}
function Workspace({user}:{user:User}){
 const dispatch=useDispatch(),page=useSelector((s:RootState)=>s.ui.page);
 const [logout]=api.useLogoutMutation();
 const [write]=api.useWriteMutation();
 const [uploads,setUploads]=useState<UploadTask[]>([]);
 const [openDocuments,setOpenDocuments]=useState<UploadedDocument[]>([]);
 const [selectedDocumentId,setSelectedDocumentId]=useState<number|null>(null);
 const [uploadTrayOpen,setUploadTrayOpen]=useState(false);
 const [notificationPanelOpen,setNotificationPanelOpen]=useState(false);
 const [notificationActionError,setNotificationActionError]=useState('');
 const [botOpen,setBotOpen]=useState(false);
 const [botDoc,setBotDoc]=useState<{id:number;title:string}|null>(null);
 const [sidebarOpen,setSidebarOpen]=useState(true);
 const uploadId=React.useRef(0);
 const uploadRequests=React.useRef(new Map<number,XMLHttpRequest>());
 const audit=api.useReadQuery('audit/',{skip:page!=='Audit'});
 const notificationQuery=api.useReadQuery('notifications/',{pollingInterval:10000});
 const notificationItems:PortalNotification[]=notificationQuery.data||[];
 const menus=[{label:'Dashboard',icon:LayoutDashboard},{label:'Documents',icon:Files},{label:'Favorites',icon:Star},{label:'Recycle bin',icon:Trash2},{label:'Approvals',icon:ClipboardCheck},{label:'Notifications',icon:Bell},...(user.is_superuser?[{label:'Masters',icon:Database},{label:'Audit',icon:History}]:[])];
 React.useEffect(()=>()=>{uploadRequests.current.forEach(request=>request.abort());uploadRequests.current.clear()},[]);
 const updateUpload=(id:number,updates:Partial<UploadTask>)=>setUploads(current=>current.map(task=>task.id===id?{...task,...updates}:task));
 const addOpenDocuments=(documents:UploadedDocument[])=>setOpenDocuments(current=>[...documents,...current.filter(open=>!documents.some(document=>document.id===open.id))].slice(0,6));
 const openDocument=(document:UploadedDocument)=>{addOpenDocuments([document]);setSelectedDocumentId(document.id);setUploadTrayOpen(false);window.scrollTo({top:0,behavior:'auto'});dispatch(navigate('Documents'))};
 const closeDocument=(id:number)=>{setSelectedDocumentId(null);setOpenDocuments(current=>current.filter(document=>document.id!==id))};
 const updateNotification=async(body:{id?:number;action?:string})=>{try{await write({url:'notifications/',body}).unwrap();setNotificationActionError('')}catch(error){setNotificationActionError(errorText(error))}};
 const openNotification=(notification:PortalNotification)=>{setNotificationPanelOpen(false);void updateNotification({id:notification.id});if(notification.document_id&&notification.document_title)openDocument({id:notification.document_id,title:notification.document_title})};
 const startUpload=(files:File[])=>{
  const id=++uploadId.current;
  const form=new FormData();
  files.forEach(file=>form.append('files',file));
  setUploads(current=>[...current,{id,files:files.map(file=>file.name),progress:0,status:'uploading'}]);
  setUploadTrayOpen(true);
  const request=new XMLHttpRequest();
  request.withCredentials=true;
  request.upload.addEventListener('progress',event=>{
   if(event.lengthComputable){
    const progress=Math.min(100,Math.round(event.loaded/event.total*100));
    updateUpload(id,{progress,status:progress===100?'processing':'uploading'});
   }
  });
  request.addEventListener('load',()=>{
   uploadRequests.current.delete(id);
   if(request.status>=200&&request.status<300){
    dispatch(api.util.invalidateTags(['Data']));
    try{
     const documents=parseUploadedDocuments(request.responseText);
     updateUpload(id,{progress:100,status:'complete',documents});
     addOpenDocuments(documents);
    }catch(error){
     updateUpload(id,{progress:100,status:'error',error:`Upload may have succeeded, but the document details could not be read. ${error instanceof Error?error.message:''}`.trim()});
    }
   }else{
    updateUpload(id,{status:'error',error:uploadError(request)});
   }
  });
  request.addEventListener('error',()=>{
   uploadRequests.current.delete(id);
   updateUpload(id,{status:'error',error:'Network error. Check your connection and try again.'});
  });
  request.addEventListener('abort',()=>uploadRequests.current.delete(id));
  try{
   request.open('POST','/api/v1/documents/');
   const csrfCookie=document.cookie.split('; ').find(cookie=>cookie.startsWith('csrftoken='));
   if(csrfCookie)request.setRequestHeader('X-CSRFToken',decodeURIComponent(csrfCookie.slice('csrftoken='.length)));
   uploadRequests.current.set(id,request);
   request.send(form);
  }catch(error){
   uploadRequests.current.delete(id);
   updateUpload(id,{status:'error',error:error instanceof Error?error.message:'Could not start the upload.'});
  }
 };
 const activeUploads=uploads.filter(task=>task.status==='uploading'||task.status==='processing').length;
 return <div className={'shell'+(sidebarOpen?'':' sidebar-hidden')}>
  <aside>
   <div className="sidebar-head"><div className="brand"><img src={DocNexaLogo} alt="DocNexa"/></div><button type="button" className="sidebar-toggle" aria-label="Hide sidebar" onClick={()=>setSidebarOpen(false)}><Menu size={19}/></button></div>
   <nav aria-label="Main navigation">{menus.map(({label,icon:Icon})=><button key={label} className={'nav '+(page===label?'active':'')} onClick={()=>{setSelectedDocumentId(null);setNotificationPanelOpen(false);dispatch(navigate(label))}}><Icon size={18} strokeWidth={1.8}/><span className="navtext">{label}</span></button>)}</nav>
   {openDocuments.length>0&&<section className="open-documents" aria-label="Open documents"><div className="open-documents-heading">Open documents</div>{openDocuments.map(document=><button className={'nav open-document-nav '+(selectedDocumentId===document.id?'active':'')} key={document.id} title={document.title} onClick={()=>openDocument(document)}><Files size={17}/><span className="navtext">{document.title}</span></button>)}<button className="close-all-documents" onClick={()=>{setOpenDocuments([]);setSelectedDocumentId(null)}}><X size={15}/><span className="navtext">Close all</span></button></section>}
   <div className="nav-utilities">{user.is_superuser&&<><button className={'nav '+(page==='Administration'?'active':'')} onClick={()=>{setSelectedDocumentId(null);setNotificationPanelOpen(false);dispatch(navigate('Administration'))}}><Settings size={18} strokeWidth={1.8}/><span className="navtext">Administration</span></button><button className={'nav '+(page==='Workflows'?'active':'')} onClick={()=>{setSelectedDocumentId(null);setNotificationPanelOpen(false);dispatch(navigate('Workflows'))}}><GitBranch size={18} strokeWidth={1.8}/><span className="navtext">Workflows</span></button></>}<a className="nav report-nav" href="/api/v1/report/"><Download size={18} strokeWidth={1.8}/><span className="navtext">Reports (CSV)</span></a></div>
  </aside>
  <main className="workspace">
   <header>
    <div className="header-left">{!sidebarOpen&&<button type="button" className="sidebar-toggle header-sidebar-toggle" aria-label="Show sidebar" onClick={()=>setSidebarOpen(true)}><Menu size={19}/></button>}<strong className="header-title">{page}</strong></div>
    <span className="header-right">
     {uploads.length>0&&<button className="upload-status-trigger" aria-expanded={uploadTrayOpen} onClick={()=>setUploadTrayOpen(open=>!open)}>{activeUploads>0?<LoaderCircle className="upload-spinner" size={16}/>:<UploadCloud size={16}/>}<span>{activeUploads>0?`Uploading ${activeUploads}`:`Uploads ${uploads.length}`}</span></button>}
     <button className="notification-trigger" aria-label={`Notifications, ${notificationItems.filter(item=>!item.read).length} unread`} aria-expanded={notificationPanelOpen} onClick={()=>{setNotificationPanelOpen(open=>!open);setNotificationActionError('')}}><Bell size={19}/>{notificationItems.some(item=>!item.read)&&<span className="notification-count">{notificationItems.filter(item=>!item.read).length>9?'9+':notificationItems.filter(item=>!item.read).length}</span>}</button>
     <span className="user-name">{user.display_name}</span><span className="avatar" aria-hidden="true">{user.display_name.trim().charAt(0).toUpperCase()}</span>
     <button className="signout" aria-label="Sign out" onClick={async()=>{try{await logout().unwrap();dispatch(api.util.resetApiState());dispatch(navigate('Dashboard'))}catch{alert('Sign out failed')}}}><LogOut size={16}/><span>Sign out</span></button>
    </span>
    {notificationPanelOpen&&<NotificationPanel items={notificationItems} isLoading={notificationQuery.isLoading} isError={notificationQuery.isError} actionError={notificationActionError} onRemove={id=>void updateNotification({id,action:'remove'})} onRemoveAll={()=>void updateNotification({action:'clear'})} onOpenDocument={openNotification}/>}
   </header>
   <div className="content">{page==='Dashboard'?<Dashboard onUpload={startUpload} onOpenDocument={openDocument}/> :['Documents','Favorites','Recycle bin'].includes(page)?<Documents key={page} mode={page} onUpload={startUpload} selectedDocumentId={selectedDocumentId} onOpenDocument={openDocument} onCloseDocument={closeDocument} onAskAi={doc=>{setBotDoc(doc);setBotOpen(true)}}/>:page==='Masters'?<Masters/>:page==='Approvals'?<Approvals/>:page==='Notifications'?<Notifications/>:page==='Administration'?<AdministrationPage currentUserId={user.id}/>:page==='Workflows'?<WorkflowsPage/>:<><h1>Audit trail</h1><Table rows={audit.data||[]}/></>}</div>
  </main>
  {uploadTrayOpen&&uploads.length>0&&<UploadPanel uploads={uploads} onDismiss={id=>setUploads(current=>current.filter(task=>task.id!==id))} onClose={()=>setUploadTrayOpen(false)} onOpenDocument={openDocument}/>}
  <BotDrawer open={botOpen} onToggle={()=>setBotOpen(o=>!o)} scopedDoc={botDoc} onClearScope={()=>setBotDoc(null)} onOpenDocument={openDocument}/>
 </div>
}
function App(){const me=api.useMeQuery();return me.isLoading?<p>Loading...</p>:me.data?<Workspace user={me.data}/>:<Login/>}
createRoot(document.getElementById('root')!).render(<Provider store={store}><App/></Provider>);
