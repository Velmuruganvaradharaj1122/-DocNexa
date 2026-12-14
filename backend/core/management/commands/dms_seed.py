from django.core.management.base import BaseCommand
from core.models import Master
class Command(BaseCommand):
    def handle(self,*args,**opts):
        for kind,names in {'department':['IT','HR','Finance','Legal','QC','Procurement'],'type':['Invoice','Agreement','Certificate','Purchase Order'],'tag':['Confidential','Urgent'],'company':['DocNexa']}.items():
            for name in names:Master.objects.get_or_create(kind=kind,name=name)
        self.stdout.write('Sample masters created')
