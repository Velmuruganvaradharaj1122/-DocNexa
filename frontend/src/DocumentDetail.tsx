import React,{useEffect,useState} from 'react';
import {ArrowLeft,Bot,Download,RefreshCw,Save,Trash2} from 'lucide-react';
import {api} from './store';

type Props={
 id:number;
 onClose:()=>void;
 onAskAi?:(document:{id:number;title:string})=>void;
 onOpenDocument?:(document:{id:number;title:string})=>void;
};

type DetailTab='Details'|'Contents'|'Metadata'|'Notes'|'Duplicates';
type MetadataEntry={key:string;value:string};

function formatBytes(n?:number|null){if(n==null)return '—';if(n<1024)return `${n} B`;if(n<1048576)return `${Math.round(n/1024)} KB`;return `${(n/1048576).toFixed(1)} MB`}
function metadataValueText(value:unknown):string{
 if(value==null)return '';
 if(Array.isArray(value))return value.map(metadataValueText).filter(Boolean).join(', ');
 if(typeof value==='object')return Object.entries(value as Record<string,unknown>).map(([key,item])=>`${key}: ${metadataValueText(item)}`).join('; ');
 return String(value);
}
function metadataEntriesFromObject(value:Record<string,unknown>):MetadataEntry[]{
 return Object.entries(value).map(([key,item])=>({key,value:metadataValueText(item)}));
}
function metadataObjectFromEntries(entries:MetadataEntry[]):Record<string,string>{
 return entries.reduce<Record<string,string>>((result,entry)=>{
  const key=entry.key.trim();
  if(key)result[key]=entry.value.trim();
  return result;
 },{});
}
function errorText(error:any){return error?.data?.detail||'Could not save changes. Try again.'}
function supportsOriginalPreview(filename:string){return /\.(pdf|png|jpe?g|gif|webp|svg|txt|csv)$/i.test(filename)}
const PdfPreview=React.lazy(()=>import('./PdfPreview').then(module=>({default:module.PdfPreview})));

export function DocumentDetail({id,onClose,onAskAi,onOpenDocument}:Props){
 const query=api.useReadQuery(`documents/${id}/`,{pollingInterval:5000});
 const mastersQuery=api.useReadQuery('masters/');
 const usersQuery=api.useReadQuery('users/');
 const [write]=api.useWriteMutation();
 const document=query.data;
 const [tab,setTab]=useState<DetailTab>('Details');
 const [title,setTitle]=useState<string|null>(null);
 const [expiry,setExpiry]=useState<string|null>(null);
 const [correspondent,setCorrespondent]=useState<string|null>(null);
 const [documentType,setDocumentType]=useState<string|null>(null);
 const [storagePath,setStoragePath]=useState<string|null>(null);
 const [tags,setTags]=useState<string[]|null>(null);
 const [metadataEntries,setMetadataEntries]=useState<MetadataEntry[]|null>(null);
 const [note,setNote]=useState('');
 const [reviewers,setReviewers]=useState('');
 const [viewers,setViewers]=useState('');
 const [message,setMessage]=useState('');
 const [selectedVersion,setSelectedVersion]=useState<number|null>(null);
 const [previewUrl,setPreviewUrl]=useState<string|null>(null);
 const [previewState,setPreviewState]=useState<'empty'|'loading'|'ready'|'processing'|'unavailable'>('empty');
 const [previewRefresh,setPreviewRefresh]=useState(0);
 const versions=document?.versions||[];
 const versionId=selectedVersion??versions.at(-1)?.id??null;
 const versionFilename=versions.find((version:any)=>version.id===versionId)?.filename||'';
 const previewKind=supportsOriginalPreview(versionFilename)
  ?/\.pdf$/i.test(versionFilename)?'pdf':/\.(png|jpe?g|gif|webp|svg)$/i.test(versionFilename)?'image':'document'
  :'pdf';
 const masters=mastersQuery.data||[];
 const detailUrl=`documents/${id}/`;

 useEffect(()=>{
  if(!versionId){
   setPreviewUrl(null);
   setPreviewState('empty');
   return;
  }
  const controller=new AbortController();
  let objectUrl='';
  setPreviewUrl(null);
  setPreviewState('loading');
  const previewUrl=supportsOriginalPreview(versionFilename)
   ?`/api/v1/${detailUrl}versions/${versionId}/?preview=1`
   :`/api/v1/${detailUrl}versions/${versionId}/?archive=1&preview=1`;
  fetch(previewUrl,{signal:controller.signal})
   .then(response=>{
    if(!response.ok)throw new Error(`Preview request failed (${response.status})`);
    return response.blob();
   })
   .then(blob=>{
    objectUrl=URL.createObjectURL(blob);
    setPreviewUrl(objectUrl);
    setPreviewState('ready');
   })
   .catch(error=>{
    if(error instanceof Error&&error.name==='AbortError')return;
    setPreviewState(document?.processing==='queued'||document?.processing==='processing'?'processing':'unavailable');
   });
  return ()=>{
   controller.abort();
   if(objectUrl)URL.revokeObjectURL(objectUrl);
  };
 },[detailUrl,document?.processing,versionId,previewRefresh]);

 if(!document)return <section className="document-detail-loading"><button type="button" onClick={onClose}><ArrowLeft size={16}/>Back to documents</button><p>{query.isError?'Could not load this document.':'Loading document details…'}</p></section>;

 const metadataObject=document.metadata&&typeof document.metadata==='object'&&!Array.isArray(document.metadata)?document.metadata:{};
 const currentMetadataEntries=metadataEntries??metadataEntriesFromObject(metadataObject);
 const hasAdditionalMetadata=currentMetadataEntries.some(entry=>entry.key.trim()||entry.value.trim());
 const metadataEmptyMessage=document.processing==='queued'||document.processing==='processing'
  ?'Bijili is processing this document automatically. Click "Extract with Bijili" to run immediately.'
  :document.processing==='failed'
   ?'Processing failed, so no additional metadata was extracted. Check the processing error and retry.'
   :'No metadata extracted yet. Click "Extract with Bijili" or add fields manually.';

 const updateMetadataEntry=(index:number,key:keyof MetadataEntry,value:string)=>{
  setMetadataEntries(current=>(current??metadataEntriesFromObject(metadataObject)).map((entry,i)=>i===index?{...entry,[key]:value}:entry));
 };
 const addMetadataEntry=()=>{
  setMetadataEntries(current=>[...(current??metadataEntriesFromObject(metadataObject)),{key:'',value:''}]);
 };
 const removeMetadataEntry=(index:number)=>{
  setMetadataEntries(current=>(current??metadataEntriesFromObject(metadataObject)).filter((_,i)=>i!==index));
 };

 const save=async(closeAfterSave=false)=>{
  const entries=metadataEntries??metadataEntriesFromObject(metadataObject);
  if(metadataEntries&&entries.some(entry=>entry.value.trim()&&!entry.key.trim())){
   setMessage('Enter a field name for each metadata value.');
   return;
  }
  const names=entries.map(entry=>entry.key.trim()).filter(Boolean);
  if(new Set(names).size!==names.length){
   setMessage('Metadata field names must be unique.');
   return;
  }
  const metadataPayload=metadataEntries===null?metadataObject:metadataObjectFromEntries(entries);
  try{
   await write({
    url:detailUrl,
    method:'PATCH',
    body:{
     title:title??document.title,
     expiry:expiry??document.expiry??'',
     correspondent:Number(correspondent??document.correspondent)||null,
     document_type:Number(documentType??document.document_type)||null,
     storage_path:Number(storagePath??document.storage_path)||null,
     tags:tags??(document.tags||[]).map((tag:number)=>String(tag)),
     metadata:metadataPayload
    }
   }).unwrap();
   setTitle(null);
   setExpiry(null);
   setCorrespondent(null);
   setDocumentType(null);
   setStoragePath(null);
   setTags(null);
   setMetadataEntries(null);
   setMessage('Changes saved.');
   if(closeAfterSave)onClose();
  }catch(error){
   setMessage(errorText(error));
  }
 };

 const addNote=async()=>{
  if(!note.trim())return;
  try{
   await write({url:detailUrl,body:{action:'note',body:note}}).unwrap();
   setNote('');
   setMessage('Note added.');
  }catch(error){
   setMessage(errorText(error));
  }
 };

 const deleteDocument=async()=>{
  if(!window.confirm('Move this document to the recycle bin?'))return;
  try{
   await write({url:detailUrl,method:'DELETE'}).unwrap();
   onClose();
  }catch(error){
   setMessage(errorText(error));
  }
 };

 const parseIds=(value:string)=>value.split(',').map(part=>Number(part.trim())).filter(value=>value>0);
 const statusMessage=previewState==='loading'?'Preparing document preview…':previewState==='processing'?'This file needs conversion. Its preview will appear when processing finishes.':previewState==='unavailable'?'Preview is unavailable. You can still download the original file.':'No document version is available to preview.';
 const editable=document.can_edit&&!document.deleted&&document.status!=='submitted';
 const dupCount=document.duplicates?.length||0;

 return <section className="document-detail-page">
  <div className="document-detail-topline"><button type="button" className="detail-back" onClick={onClose}><ArrowLeft size={16}/>Back to documents</button><span>Document {document.id}</span></div>
  <header className="document-detail-header">
   <div className="document-detail-title">
    <h1>{title??document.title}</h1>
    <div><span className="detail-status">{document.status}</span><span className="detail-status">{document.processing}</span>{document.error&&<span className="detail-error">{document.error}</span>}</div>
    <p>{document.filename||'Original file not available'}</p>
   </div>
   <div className="document-detail-actions">
    {editable&&<button type="button" className="detail-delete" onClick={()=>void deleteDocument()}><Trash2 size={15}/>Delete</button>}
    {document.deleted&&document.can_edit&&<button type="button" className="detail-secondary-action" onClick={()=>void write({url:detailUrl,body:{action:'restore'}}).unwrap().then(()=>{setMessage('Document restored.');onClose()}).catch(error=>setMessage(errorText(error)))}>Restore</button>}
    {versions.length>0&&<label className="detail-version-picker">Versions<select aria-label="Select document version" value={versionId??''} onChange={event=>setSelectedVersion(Number(event.target.value)||null)}>{versions.map((version:any,index:number)=><option key={version.id} value={version.id}>{version.filename||`Version ${index+1}`}</option>)}</select></label>}
    {versionId&&<a className="detail-download" href={`/api/v1/${detailUrl}versions/${versionId}/`}><Download size={15}/>Original</a>}
    {versionId&&<a className="detail-download" href={`/api/v1/${detailUrl}versions/${versionId}/?archive=1`}><Download size={15}/>PDF</a>}
    {onAskAi&&<button type="button" className="detail-ask-ai" onClick={()=>onAskAi({id:document.id,title:document.title})}><Bot size={15}/>Ask Bijili</button>}
    {editable&&<button type="button" className="detail-secondary-action" onClick={()=>void write({url:detailUrl,body:{action:'retry'}}).unwrap().then(()=>setMessage('Processing restarted.')).catch(error=>setMessage(errorText(error)))}><RefreshCw size={15}/>Retry</button>}
   </div>
  </header>
  {message&&<p className="detail-message" role="status">{message}</p>}
  <div className="document-detail-layout">
   <section className="detail-editor">
    <div className="detail-tabs" role="tablist" aria-label="Document information">
     {(['Details','Contents','Metadata','Notes','Duplicates'] as DetailTab[]).map(item=><button type="button" role="tab" aria-selected={tab===item} className={tab===item?'active':''} key={item} onClick={()=>setTab(item)}>{item}{item==='Duplicates'&&dupCount>0&&<span className="detail-tab-badge">{dupCount}</span>}</button>)}
    </div>
    <div className="detail-tab-panel" role="tabpanel">
     {tab==='Details'&&<>
      <div className="detail-fields">
       <label>Title<input value={title??document.title} disabled={!editable} onChange={event=>setTitle(event.target.value)}/></label>
       <label>Document ID<input value={document.id} readOnly/></label>
       <label>Expiry date<input type="date" value={expiry??document.expiry??''} disabled={!editable} onChange={event=>setExpiry(event.target.value)}/></label>
       <label>Correspondent<select value={correspondent??String(document.correspondent??'')} disabled={!editable} onChange={event=>setCorrespondent(event.target.value)}><option value="">Not assigned</option>{masters.filter((master:any)=>master.kind==='correspondent').map((master:any)=><option key={master.id} value={master.id}>{master.name}</option>)}</select></label>
       <label>Document type<select value={documentType??String(document.document_type??'')} disabled={!editable} onChange={event=>setDocumentType(event.target.value)}><option value="">Not assigned</option>{masters.filter((master:any)=>master.kind==='type').map((master:any)=><option key={master.id} value={master.id}>{master.name}</option>)}</select></label>
       <label>Storage path<select value={storagePath??String(document.storage_path??'')} disabled={!editable} onChange={event=>setStoragePath(event.target.value)}><option value="">Not assigned</option>{masters.filter((master:any)=>master.kind==='storage_path').map((master:any)=><option key={master.id} value={master.id}>{master.name}</option>)}</select></label>
       <label className="detail-tags-field">Tags<select multiple value={tags??(document.tags||[]).map((tag:number)=>String(tag))} disabled={!editable} onChange={event=>setTags(Array.from(event.target.selectedOptions,option=>option.value))}>{masters.filter((master:any)=>master.kind==='tag').map((master:any)=><option key={master.id} value={master.id}>{master.name}</option>)}</select></label>
      </div>
      {editable&&<div className="detail-save-actions"><button type="button" className="detail-save-secondary" onClick={()=>void save(true)}>Save &amp; close</button><button type="button" onClick={()=>void save()}><Save size={15}/>Save</button></div>}
      <section className="detail-sharing">
       <h2>Sharing and approvals</h2>
       <p>Available users: {usersQuery.data?.map((user:any)=>`${user.id}: ${user.username}`).join(', ')||'No users found.'}</p>
       {editable&&<><label>Viewer IDs<input placeholder="Separate IDs with commas" value={viewers} onChange={event=>setViewers(event.target.value)}/></label><button type="button" className="detail-save-secondary" onClick={()=>void write({url:detailUrl,body:{action:'share',users:parseIds(viewers)}}).unwrap().then(()=>setMessage('Sharing updated.')).catch(error=>setMessage(errorText(error)))}>Update sharing</button><label>Reviewer IDs<input placeholder="Reviewer IDs in approval order" value={reviewers} onChange={event=>setReviewers(event.target.value)}/></label><button type="button" className="detail-save-secondary" onClick={()=>void write({url:detailUrl,body:{action:'submit',reviewers:parseIds(reviewers)}}).unwrap().then(()=>setMessage('Document submitted for approval.')).catch(error=>setMessage(errorText(error)))}>Submit for approval</button></>}
      </section>
     </>}
     {tab==='Contents'&&<div className="detail-content-tab"><h2>Extracted content</h2><pre>{document.text||'No text has been extracted yet. The document may still be processing.'}</pre></div>}
     {tab==='Metadata'&&<div className="detail-content-tab">
      <dl className="meta-table">
       <dt>Added on</dt><dd>{new Date(document.created).toLocaleDateString()}</dd>
       <dt>Changed on</dt><dd>{document.file_meta?.modified?new Date(document.file_meta.modified).toLocaleDateString():'—'}</dd>
       <dt>Media file name</dt><dd>{document.file_meta?.archive_name||'—'}</dd>
       <dt>Original filename</dt><dd>{document.filename||'—'}</dd>
       <dt>Original SHA256 checksum</dt><dd><code className="checksum-code">{document.file_meta?.checksum||'—'}</code></dd>
       <dt>Original file size</dt><dd>{formatBytes(document.file_meta?.size)}</dd>
       <dt>MIME type Original</dt><dd>{document.file_meta?.mime||'—'}</dd>
      </dl>
      <h2>Additional metadata</h2>
      {!hasAdditionalMetadata&&<p className="metadata-empty-state" role="status">{metadataEmptyMessage}</p>}
      {editable?<div className="metadata-editor">
       {currentMetadataEntries.map((entry,index)=><div className="metadata-entry" key={index}>
        <label><span>Field name</span><input aria-label={`Metadata field name ${index+1}`} value={entry.key} onChange={event=>updateMetadataEntry(index,'key',event.target.value)}/></label>
        <label><span>Value</span><input aria-label={`Metadata field value ${index+1}`} value={entry.value} onChange={event=>updateMetadataEntry(index,'value',event.target.value)}/></label>
        <button type="button" className="detail-delete" onClick={()=>removeMetadataEntry(index)}>Remove</button>
       </div>)}
       <div className="detail-save-actions metadata-actions"><button type="button" className="detail-save-secondary" onClick={()=>void write({url:detailUrl,body:{action:'extract_metadata'}}).unwrap().then(()=>{setMetadataEntries(null);setMessage('Metadata extracted by Bijili.')}).catch(error=>setMessage(errorText(error)))}><Bot size={15}/>Extract with Bijili</button><button type="button" className="detail-save-secondary" onClick={addMetadataEntry}>Add field</button><button type="button" onClick={()=>void save()}><Save size={15}/>Save metadata</button></div>
      </div>:hasAdditionalMetadata?<dl className="metadata-values">{currentMetadataEntries.filter(entry=>entry.key.trim()||entry.value.trim()).map((entry,index)=><React.Fragment key={`${entry.key}-${index}`}><dt>{entry.key}</dt><dd>{entry.value||'—'}</dd></React.Fragment>)}</dl>:null}
     </div>}
     {tab==='Notes'&&<div className="detail-content-tab"><h2>Notes</h2>{document.notes?.length?<div className="detail-note-list">{document.notes.map((item:any,index:number)=><article key={`${item.created}-${index}`}><p>{item.body}</p><small>{item.user__username} · {new Date(item.created).toLocaleString()}</small></article>)}</div>:<p className="detail-empty">No notes yet.</p>}{!document.deleted&&<><textarea aria-label="New document note" placeholder="Write a note…" value={note} onChange={event=>setNote(event.target.value)}/><button type="button" disabled={!note.trim()} onClick={()=>void addNote()}>Add note</button></>}</div>}
     {tab==='Duplicates'&&<div className="detail-content-tab">{dupCount===0?<p className="detail-empty">No duplicate documents detected.</p>:<><p className="detail-empty">Duplicate documents detected:</p><div className="duplicates-tab">{document.duplicates.map((dup:any)=><button key={dup.id} type="button" className="duplicate-card" onClick={()=>onOpenDocument?.(dup)}><span>{dup.title}</span><span className="duplicate-id">#{dup.id}</span></button>)}</div></>}</div>}
    </div>
   </section>
   <section className="detail-preview-panel" aria-label="Document preview">
    <div className="detail-preview-heading"><div><strong>Document preview</strong><span>{versionId?`Version ${versions.findIndex((version:any)=>version.id===versionId)+1} of ${versions.length}`:'No version selected'}</span></div><button type="button" className="preview-refresh" aria-label="Refresh preview" onClick={()=>setPreviewRefresh(value=>value+1)}><RefreshCw size={15}/></button></div>
    <div className="detail-preview-viewport">{previewUrl?previewKind==='pdf'?<React.Suspense fallback={<div className="detail-preview-state"><strong>Opening PDF viewer…</strong></div>}><PdfPreview src={previewUrl} title={document.title}/></React.Suspense>:previewKind==='image'?<img className="detail-preview-image" src={previewUrl} alt={`Preview of ${document.title}`}/>:<iframe title={`Preview of ${document.title}`} src={previewUrl}/>:<div className="detail-preview-state"><span><Download size={22}/></span><strong>{statusMessage}</strong>{document.processing==='failed'&&<small>{document.error||'Check the original file and try processing again.'}</small>}</div>}</div>
   </section>
  </div>
 </section>;
}
