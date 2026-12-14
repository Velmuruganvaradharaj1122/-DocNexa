from django.core.management.base import BaseCommand
from django.db import connection
class Command(BaseCommand):
    def handle(self,*args,**opts):
        if connection.vendor!='mysql':return
        with connection.cursor() as c:
            c.execute("SHOW INDEX FROM core_document WHERE Key_name='dms_text_search'")
            if not c.fetchone():c.execute('CREATE FULLTEXT INDEX dms_text_search ON core_document (title, text)')
