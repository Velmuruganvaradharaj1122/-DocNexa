from django.db import models
from django.contrib.auth.models import User, Group
from uuid import uuid4

def file_path(instance, name):
    return f'originals/{uuid4().hex}'

class Master(models.Model):
    kind=models.CharField(max_length=40)
    name=models.CharField(max_length=180)
    config=models.JSONField(default=dict,blank=True)
    class Meta:
        constraints=[models.UniqueConstraint(fields=['kind','name'],name='unique_master')]
    def __str__(self): return f'{self.kind}: {self.name}'

class Profile(models.Model):
    user=models.OneToOneField(User,on_delete=models.CASCADE)
    department=models.ForeignKey(Master,null=True,blank=True,on_delete=models.SET_NULL,limit_choices_to={'kind':'department'})

class Document(models.Model):
    title=models.CharField(max_length=255)
    owner=models.ForeignKey(User,on_delete=models.PROTECT)
    department=models.ForeignKey(Master,null=True,blank=True,on_delete=models.PROTECT,related_name='documents',limit_choices_to={'kind':'department'})
    document_type=models.ForeignKey(Master,null=True,blank=True,on_delete=models.SET_NULL,related_name='typed_documents',limit_choices_to={'kind':'type'})
    correspondent=models.ForeignKey(Master,null=True,blank=True,on_delete=models.SET_NULL,related_name='correspondent_documents',limit_choices_to={'kind':'correspondent'})
    storage_path=models.ForeignKey(Master,null=True,blank=True,on_delete=models.SET_NULL,related_name='stored_documents',limit_choices_to={'kind':'storage_path'})
    tags=models.ManyToManyField(Master,blank=True,related_name='tagged_documents',limit_choices_to={'kind':'tag'})
    viewers=models.ManyToManyField(User,blank=True,related_name='shared_documents')
    metadata=models.JSONField(default=dict,blank=True)
    expiry=models.DateField(null=True,blank=True)
    created=models.DateTimeField(auto_now_add=True)
    deleted=models.BooleanField(default=False)
    status=models.CharField(max_length=20,default='draft')
    text=models.TextField(blank=True)
    processing=models.CharField(max_length=20,default='queued')
    error=models.CharField(max_length=255,blank=True)
    def __str__(self): return self.title

class Version(models.Model):
    document=models.ForeignKey(Document,on_delete=models.CASCADE,related_name='versions')
    file=models.FileField(upload_to=file_path)
    filename=models.CharField(max_length=255)
    checksum=models.CharField(max_length=64,db_index=True)
    archive=models.FileField(upload_to='archives/',blank=True)
    created=models.DateTimeField(auto_now_add=True)

class Note(models.Model):
    document=models.ForeignKey(Document,on_delete=models.CASCADE)
    user=models.ForeignKey(User,on_delete=models.PROTECT)
    body=models.TextField()
    created=models.DateTimeField(auto_now_add=True)

class Workflow(models.Model):
    name=models.CharField(max_length=180)
    enabled=models.BooleanField(default=True)
    keyword=models.CharField(max_length=180,blank=True)
    document_type=models.ForeignKey(Master,null=True,blank=True,on_delete=models.SET_NULL,limit_choices_to={'kind':'type'})
    tag=models.ForeignKey(Master,null=True,blank=True,on_delete=models.SET_NULL,related_name='+',limit_choices_to={'kind':'tag'})
    approvers=models.JSONField(default=list,blank=True,help_text='Ordered list of reviewer user IDs')
    def __str__(self): return self.name

class Approval(models.Model):
    document=models.ForeignKey(Document,on_delete=models.CASCADE,related_name='approvals')
    reviewer=models.ForeignKey(User,on_delete=models.PROTECT)
    stage=models.PositiveIntegerField()
    status=models.CharField(max_length=20,default='waiting')
    remarks=models.TextField(blank=True)
    created=models.DateTimeField(auto_now_add=True)

class Audit(models.Model):
    user=models.ForeignKey(User,null=True,on_delete=models.SET_NULL)
    document=models.ForeignKey(Document,null=True,on_delete=models.SET_NULL)
    action=models.CharField(max_length=80)
    created=models.DateTimeField(auto_now_add=True)

class Notification(models.Model):
    user=models.ForeignKey(User,on_delete=models.CASCADE)
    message=models.CharField(max_length=255)
    key=models.CharField(max_length=180)
    read=models.BooleanField(default=False)
    created=models.DateTimeField(auto_now_add=True)
    class Meta:
        constraints=[models.UniqueConstraint(fields=['user','key'],name='unique_notification')]

class SavedView(models.Model):
    user=models.ForeignKey(User,on_delete=models.CASCADE)
    name=models.CharField(max_length=120)
    query=models.CharField(max_length=255,blank=True)

class Favorite(models.Model):
    user=models.ForeignKey(User,on_delete=models.CASCADE)
    document=models.ForeignKey(Document,on_delete=models.CASCADE)
    class Meta:
        constraints=[models.UniqueConstraint(fields=['user','document'],name='unique_favorite')]
