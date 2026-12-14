import time,os,imaplib,email
from email import policy
from django.core.management.base import BaseCommand
from django.core.files.uploadedfile import SimpleUploadedFile
from django.contrib.auth.models import User
from django.db import transaction,close_old_connections
from core.models import Document
from core.services import attach,process_one,renewals,log

def mail_import():
    if not os.getenv('IMAP_HOST'):return
    owner=User.objects.get(username=os.environ['IMAP_OWNER'],is_active=True)
    with imaplib.IMAP4_SSL(os.environ['IMAP_HOST'],timeout=30) as m:
        m.login(os.environ['IMAP_USER'],os.environ['IMAP_PASSWORD']);m.select('INBOX')
        _,ids=m.uid('search',None,'UNSEEN')
        for uid in ids[0].split()[:20]:
            _,data=m.uid('fetch',uid,'(BODY.PEEK[])')
            raw=next((x[1] for x in data if isinstance(x,tuple)),None)
            if not raw:continue
            msg=email.message_from_bytes(raw,policy=policy.default)
            with transaction.atomic():
                for i,p in enumerate(msg.iter_attachments()):
                    name=p.get_filename();content=p.get_payload(decode=True)
                    if not name or not content:continue
                    key=f'{os.environ["IMAP_HOST"]}:{os.environ["IMAP_USER"]}:{uid.decode()}:{i}'
                    if Document.objects.filter(owner=owner,metadata__mail_key=key).exists():continue
                    d=Document.objects.create(owner=owner,title=name[:255],metadata={'mail_key':key})
                    attach(d,SimpleUploadedFile(name,content));log(owner,d,'email import')
            m.uid('store',uid,'+FLAGS','(\\Seen)')

class Command(BaseCommand):
    help='Local single-process background worker; run in a separate terminal.'
    def add_arguments(self,p):p.add_argument('--once',action='store_true')
    def handle(self,*args,**opts):
        last=0
        while True:
            close_old_connections()
            if time.monotonic()-last>60 or not last:
                try: renewals();mail_import()
                except Exception as e:self.stderr.write(type(e).__name__+': scheduled task failed; check settings')
                last=time.monotonic()
            for pk in list(Document.objects.filter(processing='queued',deleted=False).values_list('pk',flat=True)[:10]):process_one(pk)
            if opts['once']:return
            time.sleep(3)
