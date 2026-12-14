import csv, json
from datetime import datetime, time, timedelta
from django.http import FileResponse,HttpResponse
from django.db import transaction,connection
from django.db.models import Q
from django.contrib.auth.models import User
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework.decorators import api_view
from rest_framework.response import Response
from .models import *
from .services import visible,attach,log,start_approval,enqueue_processing,process_one

def fail(msg,code=400): return Response({'detail':str(msg)},status=code)
def editable(user,d): return user.is_superuser or d.owner_id==user.pk

def serialize(d,user):
    v=d.versions.order_by('-id').first()
    tag_items=[{'id':t.id,'name':t.name,'color':(t.config or {}).get('color','#13766f')} for t in d.tags.all()]
    return {'id':d.pk,'title':d.title,'owner':d.owner.username,'department':d.department_id,'document_type':d.document_type_id,'document_type_name':d.document_type.name if d.document_type_id else '', 'correspondent':d.correspondent_id,'correspondent_name':d.correspondent.name if d.correspondent_id else '', 'storage_path':d.storage_path_id,'storage_path_name':d.storage_path.name if d.storage_path_id else '', 'tags':[t['id'] for t in tag_items],'tag_items':tag_items,'metadata':d.metadata,'expiry':d.expiry,'created':d.created,'status':d.status,'processing':d.processing,'error':d.error,'deleted':d.deleted,'filename':v.filename if v else '', 'can_edit':editable(user,d),'favorite':Favorite.objects.filter(user=user,document=d).exists()}

@api_view(['GET','POST'])
def documents(request):
    u=request.user
    if request.method=='POST':
        files=request.FILES.getlist('files')
        if not files or len(files)>20: return fail('Select 1 to 20 files')
        result=[]
        try:
            with transaction.atomic():
                for f in files:
                    profile=Profile.objects.filter(user=u).first()
                    d=Document.objects.create(owner=u,title=f.name[:255],department=profile.department if profile else None)
                    attach(d,f);log(u,d,'uploaded');enqueue_processing(d.pk)
                    Notification.objects.get_or_create(user=u,key=f'upload:{d.pk}',defaults={'message':f'Document {d.title[:210]} has been added to DocNexa DMS.'})
                    result.append(serialize(d,u))
        except (ValueError,OSError) as e: return fail(e)
        return Response(result,status=201)
    q=visible(u).filter(deleted=request.query_params.get('trash')=='1')
    term=request.query_params.get('q','')[:255]
    if term:
        match=Q(title__icontains=term)|Q(text__icontains=term)|Q(metadata__icontains=term)
        if connection.vendor=='mysql':
            from django.db.models.expressions import RawSQL
            with connection.cursor() as c:
                c.execute("SHOW INDEX FROM core_document WHERE Key_name='dms_text_search'")
                indexed=bool(c.fetchone())
            if indexed: match |= Q(pk__in=Document.objects.annotate(score=RawSQL('MATCH(title, text) AGAINST (%s IN NATURAL LANGUAGE MODE)',(term,))).filter(score__gt=0).values('pk'))
        q=q.filter(match)
    raw_tags=request.query_params.get('tags','').strip()
    if raw_tags:
        tag_values=list(dict.fromkeys(value.strip() for value in raw_tags.split(',') if value.strip()))
        unassigned='none' in tag_values
        try: tag_ids=[int(value) for value in tag_values if value!='none']
        except ValueError: return fail('Invalid tag filter')
        if not tag_ids and not unassigned: return fail('Invalid tag filter')
        if Master.objects.filter(pk__in=tag_ids,kind='tag').count()!=len(tag_ids): return fail('Invalid tag filter')
        tag_mode=request.query_params.get('tag_mode','any')
        if tag_mode not in ['any','all']: return fail('Invalid tag matching mode')
        if unassigned and tag_mode=='all' and tag_ids: return fail('Unassigned cannot be combined with match all')
        if unassigned and tag_ids: q=q.filter(Q(tags__isnull=True)|Q(tags__pk__in=tag_ids))
        elif unassigned: q=q.filter(tags__isnull=True)
        elif tag_mode=='all':
            for tag_id in tag_ids: q=q.filter(tags__pk=tag_id)
        else:
            q=q.filter(tags__pk__in=tag_ids)
        q=q.distinct()
    for parameter,kind,field in [('correspondent','correspondent','correspondent'),('document_type','type','document_type'),('storage_path','storage_path','storage_path')]:
        value=request.query_params.get(parameter,'')
        if value:
            try: master_id=int(value)
            except ValueError: return fail(f'Invalid {parameter} filter')
            if not Master.objects.filter(pk=master_id,kind=kind).exists(): return fail(f'Invalid {parameter} filter')
            q=q.filter(**{f'{field}_id':master_id})
    metadata_field=request.query_params.get('metadata_field','').strip()
    metadata_value=request.query_params.get('metadata_value','').strip()
    if metadata_field or metadata_value:
        if not metadata_field or not metadata_value: return fail('Select a custom field and value')
        if not Master.objects.filter(kind='custom_field',name=metadata_field).exists(): return fail('Invalid custom field')
        q=q.filter(**{f'metadata__{metadata_field}__icontains':metadata_value})
    permission=request.query_params.get('permission','')
    if permission=='owned': q=q.filter(owner=u)
    elif permission=='shared': q=q.filter(viewers=u).exclude(owner=u)
    elif permission: return fail('Invalid permissions filter')
    date_field=request.query_params.get('date_field','created')
    raw_date_from=request.query_params.get('date_from','')
    raw_date_to=request.query_params.get('date_to','')
    if raw_date_from or raw_date_to:
        if date_field not in ['created','expiry']: return fail('Invalid date field')
        date_from=parse_date(raw_date_from) if raw_date_from else None
        date_to=parse_date(raw_date_to) if raw_date_to else None
        if (raw_date_from and not date_from) or (raw_date_to and not date_to): return fail('Invalid date filter')
        if date_from and date_to and date_from>date_to: return fail('Date range start must not be after end')
        if date_field=='expiry':
            if date_from: q=q.filter(expiry__gte=date_from)
            if date_to: q=q.filter(expiry__lte=date_to)
        else:
            if date_from: q=q.filter(created__gte=timezone.make_aware(datetime.combine(date_from,time.min)))
            if date_to: q=q.filter(created__lt=timezone.make_aware(datetime.combine(date_to+timedelta(days=1),time.min)))
    if request.query_params.get('favorites')=='1': q=q.filter(favorite__user=u)
    tag_param=request.query_params.get('tag','')
    if tag_param=='none': q=q.filter(tags__isnull=True)
    elif tag_param.isdigit(): q=q.filter(tags__id=int(tag_param))
    try: page=max(1,int(request.query_params.get('page',1)))
    except ValueError: return fail('Invalid page')
    return Response({'count':q.count(),'items':[serialize(d,u) for d in q.order_by('-id')[(page-1)*25:page*25]]})

@api_view(['GET','PATCH','DELETE','POST'])
def document(request,pk):
    u=request.user;d=visible(u).filter(pk=pk).first()
    if not d: return fail('Not found',404)
    if request.method=='GET':
        import mimetypes
        from pathlib import Path
        v=d.versions.order_by('-id').first()
        file_meta=None
        duplicates=[]
        if v:
            try: size=v.file.size
            except (OSError,ValueError): size=None
            mime=mimetypes.guess_type(v.filename)[0] or 'application/octet-stream'
            file_meta={'checksum':v.checksum,'size':size,'mime':mime,'archive_name':Path(v.archive.name).name if v.archive else '','modified':v.created}
            duplicates=list(visible(u).filter(deleted=False,versions__checksum=v.checksum).exclude(pk=d.pk).values('id','title').distinct())
        return Response({**serialize(d,u),'text':d.text,'file_meta':file_meta,'duplicates':duplicates,'versions':list(d.versions.values('id','filename','created')),'notes':list(Note.objects.filter(document=d).values('body','user__username','created')),'approvals':list(d.approvals.values('reviewer__username','stage','status','remarks'))})
    action=request.data.get('action','')
    if action=='favorite' and not d.deleted:
        f,created=Favorite.objects.get_or_create(user=u,document=d)
        if not created:f.delete()
        return Response({'ok':True})
    if action=='note' and not d.deleted:
        body=str(request.data.get('body','')).strip()[:10000]
        if not body:return fail('Note required')
        Note.objects.create(document=d,user=u,body=body);log(u,d,'note');return Response({'ok':True})
    if not editable(u,d): return fail('Forbidden',403)
    try:
        with transaction.atomic():
            d=Document.objects.select_for_update().get(pk=pk)
            if action=='restore': d.deleted=False;d.save(update_fields=['deleted'])
            elif d.deleted: return fail('Restore document first')
            elif d.status=='submitted': return fail('Pending approval; changes locked')
            elif request.method=='DELETE': d.deleted=True;d.save(update_fields=['deleted'])
            elif request.method=='PATCH':
                from django.utils.dateparse import parse_date
                for k in ('title','metadata'):
                    if k in request.data:
                        val=request.data[k]
                        if k=='title' and (not isinstance(val,str) or not val.strip() or len(val)>255): raise ValueError('Invalid title')
                        if k=='metadata' and not isinstance(val,dict): raise ValueError('Metadata must be an object')
                        setattr(d,k,val)
                if 'expiry' in request.data: d.expiry=parse_date(request.data['expiry']) if request.data['expiry'] else None
                for k,kind in [('document_type','type'),('correspondent','correspondent'),('department','department'),('storage_path','storage_path')]:
                    if k in request.data:
                        if k=='department' and not u.is_superuser: raise ValueError('Only administrator can change department')
                        val=request.data[k];m=Master.objects.filter(pk=val,kind=kind).first() if val else None
                        if val and not m: raise ValueError('Invalid master')
                        setattr(d,k,m)
                if 'tags' in request.data:
                    ids=request.data['tags'];tags=Master.objects.filter(kind='tag',pk__in=ids)
                    if tags.count()!=len(set(ids)): raise ValueError('Invalid tags')
                    d.tags.set(tags)
                d.save()
            elif action=='version':
                if d.processing=='processing': return fail('Processing in progress')
                attach(d,request.FILES['file']);d.status='draft';d.save(update_fields=['status']);enqueue_processing(d.pk)
            elif action=='retry':
                if d.processing=='processing': return fail('Processing in progress')
                d.processing='queued';d.save(update_fields=['processing']);enqueue_processing(d.pk)
            elif action=='extract_metadata':
                if d.processing=='queued': process_one(d.pk); d.refresh_from_db()
                from .bot import auto_tag_document, extract_metadata_fields
                auto_tag_document(d); extract_metadata_fields(d)
            elif action=='share':
                ids=request.data.get('users',[])
                users=User.objects.filter(pk__in=ids,is_active=True)
                if users.count()!=len(set(ids)): raise ValueError('Invalid users')
                d.viewers.set(users)
            elif action=='submit': start_approval(d,request.data.get('reviewers',[]))
            else:return fail('Unknown action')
            log(u,d,action or request.method.lower())
    except (ValueError,KeyError,TypeError) as e:return fail(e)
    return Response(serialize(d,u))

@api_view(['GET'])
def download(request,pk,version):
    d=visible(request.user).filter(pk=pk,deleted=False).first()
    if not d:return fail('Not found',404)
    v=d.versions.filter(pk=version).first()
    if not v:return fail('Not found',404)
    preview=request.query_params.get('preview')=='1'
    archive=request.query_params.get('archive')=='1';f=v.archive if archive else v.file
    if not f:return fail('Archive not available',404)
    log(request.user,d,'preview' if preview else 'download');response=FileResponse(f.open('rb'),as_attachment=not preview,filename='archive.pdf' if archive else v.filename);response['X-Content-Type-Options']='nosniff';return response

@api_view(['GET','POST'])
def masters(request):
    if request.method=='POST':
        if not request.user.is_superuser:return fail('Forbidden',403)
        kind=request.data.get('kind');name=str(request.data.get('name','')).strip()
        if kind not in ['department','company','location','category','type','correspondent','tag','custom_field','retention','storage_path'] or not name or len(name)>180:return fail('Invalid master')
        obj,_=Master.objects.get_or_create(kind=kind,name=name);return Response({'id':obj.pk})
    return Response(list(Master.objects.values('id','kind','name','config').order_by('id')))

@api_view(['GET'])
def users(request):return Response(list(User.objects.filter(is_active=True).values('id','username')))

@api_view(['GET','POST'])
def approvals(request):
    if request.method=='GET':return Response(list(Approval.objects.filter(reviewer=request.user,status='pending',document__deleted=False).values('id','document_id','document__title','stage')))
    with transaction.atomic():
        a=Approval.objects.filter(pk=request.data.get('id'),reviewer=request.user).first()
        if not a:return fail('Not found',404)
        d=Document.objects.select_for_update().get(pk=a.document_id);a.refresh_from_db()
        if a.status!='pending' or d.status!='submitted' or d.deleted:return fail('Not pending')
        decision=request.data.get('decision');remarks=str(request.data.get('remarks',''))[:10000]
        if decision not in ['approved','returned','rejected'] or (decision!='approved' and not remarks):return fail('Invalid decision or missing remarks')
        a.status=decision;a.remarks=remarks;a.save()
        if decision=='approved':
            nxt=d.approvals.filter(status='waiting').order_by('stage').first()
            if nxt:nxt.status='pending';nxt.save(update_fields=['status'])
            else:d.status='approved'
        else:d.status=decision;d.approvals.filter(status='waiting').update(status='cancelled')
        d.save(update_fields=['status']);log(request.user,d,decision)
    return Response({'ok':True})

@api_view(['GET','POST'])
def notifications(request):
    q=Notification.objects.filter(user=request.user)
    if request.method=='POST':
        action=request.data.get('action')
        if action=='clear':
            q.delete();return Response({'ok':True})
        notification=q.filter(pk=request.data.get('id')).first()
        if not notification:return fail('Notification not found',404)
        if action=='remove':notification.delete()
        else:notification.read=True;notification.save(update_fields=['read'])
        return Response({'ok':True})
    items=list(q.order_by('-id').values()[:100])
    uploaded_ids={}
    for item in items:
        key=item['key']
        if key.startswith('upload:') and key[7:].isdigit():
            document_id=int(key[7:])
            item['document_id']=document_id
            uploaded_ids[document_id]=item
    for document_id,document in Document.objects.in_bulk(uploaded_ids).items():
        item=uploaded_ids[document_id]
        item['document_title']=document.title
    return Response(items)

@api_view(['GET','POST'])
def saved(request):
    q=SavedView.objects.filter(user=request.user)
    if request.method=='POST':q.create(user=request.user,name=str(request.data.get('name',''))[:120],query=str(request.data.get('query',''))[:255])
    return Response(list(q.values()))

@api_view(['GET'])
def report(request):
    response=HttpResponse(content_type='text/csv');response['Content-Disposition']='attachment; filename="documents.csv"';w=csv.writer(response);w.writerow(['ID','Title','Owner','Status','Processing','Expiry'])
    for d in visible(request.user).filter(deleted=False):w.writerow([d.pk,"'"+d.title,"'"+d.owner.username,d.status,d.processing,d.expiry])
    return response

@api_view(['GET'])
def audit(request):
    if not request.user.is_superuser:return fail('Forbidden',403)
    return Response(list(Audit.objects.order_by('-id').values('id','user__username','document__title','action','created')[:200]))


@api_view(['GET','POST','PATCH'])
def admin_users(request):
    if not request.user.is_superuser: return fail('Forbidden',403)
    if request.method=='GET':
        rows=[]
        for u in User.objects.select_related('profile__department').order_by('id'):
            prof=getattr(u,'profile',None)
            dept=prof.department if prof else None
            rows.append({'id':u.pk,'username':u.username,'email':u.email,'is_active':u.is_active,'is_superuser':u.is_superuser,'department':dept.pk if dept else None,'department_name':dept.name if dept else ''})
        return Response(rows)
    if request.method=='POST':
        username=str(request.data.get('username','')).strip()
        password=str(request.data.get('password',''))
        email=str(request.data.get('email','')).strip()
        if not username or not password: return fail('Username and password are required')
        if User.objects.filter(username=username).exists(): return fail('Username already exists')
        dept_id=request.data.get('department') or None
        dept=Master.objects.filter(pk=dept_id,kind='department').first() if dept_id else None
        if dept_id and not dept: return fail('Invalid department')
        u=User.objects.create_user(username=username,password=password,email=email,is_superuser=bool(request.data.get('is_superuser')),is_staff=bool(request.data.get('is_superuser')))
        Profile.objects.update_or_create(user=u,defaults={'department':dept})
        return Response({'id':u.pk,'username':u.username},status=201)
    uid=request.data.get('id')
    u=User.objects.filter(pk=uid).first()
    if not u: return fail('User not found',404)
    if 'is_active' in request.data:
        if u.pk==request.user.pk and not request.data['is_active']: return fail('Cannot deactivate yourself')
        u.is_active=bool(request.data['is_active'])
    if 'is_superuser' in request.data:
        if u.pk==request.user.pk and not request.data['is_superuser']: return fail('Cannot remove your own superuser access')
        u.is_superuser=bool(request.data['is_superuser']);u.is_staff=u.is_superuser
    if request.data.get('password'): u.set_password(str(request.data['password']))
    u.save()
    if 'department' in request.data:
        dept_id=request.data.get('department') or None
        dept=Master.objects.filter(pk=dept_id,kind='department').first() if dept_id else None
        if dept_id and not dept: return fail('Invalid department')
        Profile.objects.update_or_create(user=u,defaults={'department':dept})
    return Response({'ok':True})


@api_view(['GET','POST','PATCH','DELETE'])
def workflows(request):
    if not request.user.is_superuser: return fail('Forbidden',403)
    if request.method=='GET':
        return Response([{'id':w.pk,'name':w.name,'enabled':w.enabled,'keyword':w.keyword,'document_type':w.document_type_id,'document_type_name':w.document_type.name if w.document_type else '','tag':w.tag_id,'tag_name':w.tag.name if w.tag else '','approvers':w.approvers} for w in Workflow.objects.select_related('document_type','tag').order_by('id')])
    if request.method=='DELETE':
        w=Workflow.objects.filter(pk=request.data.get('id') or request.query_params.get('id')).first()
        if not w: return fail('Workflow not found',404)
        w.delete();return Response({'ok':True})
    w=Workflow.objects.filter(pk=request.data.get('id')).first() if request.method=='PATCH' else Workflow()
    if request.method=='PATCH' and not w: return fail('Workflow not found',404)
    if 'name' in request.data or request.method=='POST':
        name=str(request.data.get('name','')).strip()
        if not name: return fail('Workflow name is required')
        w.name=name[:180]
    if 'enabled' in request.data or request.method=='POST': w.enabled=bool(request.data.get('enabled',True))
    if 'keyword' in request.data or request.method=='POST': w.keyword=str(request.data.get('keyword','')).strip()[:180]
    if 'document_type' in request.data:
        dt_id=request.data.get('document_type') or None
        dt=Master.objects.filter(pk=dt_id,kind='type').first() if dt_id else None
        if dt_id and not dt: return fail('Invalid document type')
        w.document_type=dt
    if 'tag' in request.data:
        tag_id=request.data.get('tag') or None
        tag=Master.objects.filter(pk=tag_id,kind='tag').first() if tag_id else None
        if tag_id and not tag: return fail('Invalid tag')
        w.tag=tag
    if 'approvers' in request.data:
        raw=request.data.get('approvers') or []
        try: ids=list(dict.fromkeys(int(x) for x in raw if int(x)>0))
        except (TypeError,ValueError): return fail('Invalid approvers')
        if ids and User.objects.filter(pk__in=ids,is_active=True).count()!=len(ids): return fail('Invalid approver user IDs')
        w.approvers=ids
    w.save()
    return Response({'id':w.pk},status=201 if request.method=='POST' else 200)
