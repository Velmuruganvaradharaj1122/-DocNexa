import hashlib, os, re, tempfile, subprocess, shutil
from pathlib import Path
from django.db import transaction
from django.core.files import File
from django.contrib.auth.models import User
from django.utils import timezone
from .models import *

def visible(user):
    q=Document.objects.all()
    if user.is_superuser: return q
    from django.db.models import Q
    return q.filter(Q(owner=user)|Q(viewers=user)|Q(approvals__reviewer=user)).distinct()

def enqueue_processing(pk):
    import threading
    from django.conf import settings
    if getattr(settings, 'TESTING', False):
        return
    transaction.on_commit(lambda: threading.Thread(target=process_one, args=(pk,), daemon=True).start())


def log(user,doc,action): Audit.objects.create(user=user,document=doc,action=action)

def extract_custom_metadata(text,metadata):
    values=dict(metadata) if isinstance(metadata,dict) else {}
    if not text:return values
    for field in Master.objects.filter(kind='custom_field').order_by('id'):
        if values.get(field.name) not in (None,''):continue
        config=field.config if isinstance(field.config,dict) else {}
        keywords=config.get('keywords',[])
        labels=[field.name]
        if isinstance(keywords,list):
            labels.extend(keyword.strip() for keyword in keywords if isinstance(keyword,str) and keyword.strip())
        for label in dict.fromkeys(labels):
            pattern=rf'^\s*{re.escape(label.rstrip(":"))}\s*[.:=#-]\s*(?P<value>\S.*?)\s*$'
            match=re.search(pattern,text,re.IGNORECASE|re.MULTILINE)
            if match:
                values[field.name]=match.group('value')[:500]
                break
    return values

def attach(doc,upload):
    if upload.size>50*1024*1024: raise ValueError('Maximum file size is 50 MB')
    ext=Path(upload.name).suffix.lower()
    if ext not in ('.pdf','.png','.jpg','.jpeg','.tif','.tiff','.txt','.csv','.docx','.xlsx','.pptx'): raise ValueError('Unsupported file format')
    h=hashlib.sha256()
    for chunk in upload.chunks(): h.update(chunk)
    upload.seek(0)
    if doc.versions.filter(checksum=h.hexdigest()).exists(): raise ValueError('Duplicate version')
    if os.getenv('CLAMAV_REQUIRED','false').lower()=='true':
        with tempfile.NamedTemporaryFile(delete=False) as tmp:
            for chunk in upload.chunks(): tmp.write(chunk)
            path=tmp.name
        try:
            if subprocess.run(['clamscan','--no-summary',path],timeout=90,capture_output=True).returncode!=0: raise ValueError('File rejected by malware scanner')
        finally: os.unlink(path)
        upload.seek(0)
    v=Version(document=doc,filename=Path(upload.name).name,checksum=h.hexdigest()); v.file.save(v.filename,upload,save=True)
    doc.processing='queued';doc.text='';doc.error='';doc.save(update_fields=['processing','text','error'])
    return v

def start_approval(doc,ids):
    ids=list(dict.fromkeys(ids))
    if not ids or len(ids)>20 or User.objects.filter(pk__in=ids,is_active=True).count()!=len(ids): raise ValueError('Invalid reviewer list')
    if doc.status!='draft' and doc.status!='returned': raise ValueError('Document is not available for submission')
    doc.approvals.filter(status__in=['waiting','pending']).update(status='cancelled')
    for i,uid in enumerate(ids): Approval.objects.create(document=doc,reviewer_id=uid,stage=i,status='pending' if i==0 else 'waiting')
    doc.status='submitted';doc.save(update_fields=['status'])

def process_one(pk):
    with transaction.atomic():
        doc=Document.objects.select_for_update().get(pk=pk)
        if doc.processing!='queued' or doc.deleted: return
        doc.processing='processing';doc.save(update_fields=['processing']);v=doc.versions.latest('id')
    try:
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/('input'+Path(v.filename).suffix.lower());out=Path(tmp)/'archive.pdf'
            with v.file.open('rb') as f,p.open('wb') as dest: shutil.copyfileobj(f,dest)
            ext=p.suffix
            if ext in ('.txt','.csv'): text=p.read_text(encoding='utf-8',errors='replace')
            else:
                if ext in ('.docx','.xlsx','.pptx'):
                    subprocess.run([os.getenv('LIBREOFFICE_CMD','soffice'),'--headless',f'-env:UserInstallation={Path(tmp,"lo").as_uri()}','--convert-to','pdf','--outdir',tmp,str(p)],check=True,timeout=120,capture_output=True);p=p.with_suffix('.pdf')
                elif ext!='.pdf':
                    from PIL import Image
                    img=Image.open(p); img.convert('RGB').save(p.with_suffix('.pdf'));p=p.with_suffix('.pdf')
                from pypdf import PdfReader
                reader=PdfReader(p);text='\n'.join(page.extract_text() or '' for page in reader.pages)
                if not all((page.extract_text() or '').strip() for page in reader.pages):
                    subprocess.run(['ocrmypdf','--skip-text','--jobs','1','-l',os.getenv('OCR_LANG','eng'),str(p),str(out)],timeout=600,check=True,capture_output=True)
                    text='\n'.join(page.extract_text() or '' for page in PdfReader(out).pages)
                else: shutil.copyfile(p,out)
                with out.open('rb') as f: v.archive.save(f'{v.pk}.pdf',File(f))
            with transaction.atomic():
                doc=Document.objects.select_for_update().get(pk=pk)
                if doc.versions.latest('id').pk!=v.pk: return
                doc.text=text[:2000000]
                doc.metadata=extract_custom_metadata(doc.text,doc.metadata)
                doc.processing='ready';doc.error='';doc.save(update_fields=['text','metadata','processing','error'])
                from .bot import auto_tag_document, extract_metadata_fields
                auto_tag_document(doc)
                if not Master.objects.filter(kind='custom_field').exists():
                    extract_metadata_fields(doc)
                for rule in Workflow.objects.filter(enabled=True):
                    if rule.document_type_id and rule.document_type_id!=doc.document_type_id: continue
                    if rule.keyword.casefold() not in (doc.title+' '+doc.text).casefold(): continue
                    if rule.tag_id: doc.tags.add(rule.tag_id)
                    if rule.approvers and doc.status=='draft': start_approval(doc,rule.approvers)
                log(None,doc,'processed')
    except Exception as exc:
        Document.objects.filter(pk=pk,processing='processing').update(processing='failed',error=type(exc).__name__+' - check worker configuration or file')

def renewals():
    today=timezone.localdate()
    for doc in Document.objects.filter(deleted=False,expiry__isnull=False):
        days=(doc.expiry-today).days
        if days in (90,60,30,15,7,1,0): Notification.objects.get_or_create(user=doc.owner,key=f'expiry:{doc.pk}:{doc.expiry}:{days}',defaults={'message':f'{doc.title[:150]} expires in {days} days'})
