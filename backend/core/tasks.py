from celery import shared_task
from .services import process_one,renewals
@shared_task
def process_queue():
    from .models import Document
    for pk in Document.objects.filter(processing='queued',deleted=False).values_list('pk',flat=True)[:10]:process_one(pk)
@shared_task
def scheduled():
    from .management.commands.dms_worker import mail_import
    renewals();mail_import()
