from django.contrib import admin
from .models import Master,Profile,Document,Version,Workflow,Approval,Audit,Notification,Note,SavedView,Favorite

admin.site.site_header = 'DocNexa DMS Administration'
admin.site.site_title = 'DocNexa DMS Admin'
admin.site.index_title = 'System Administration'

class MasterAdmin(admin.ModelAdmin):
    list_display = ('id', 'kind', 'name')
    list_filter = ('kind',)
    search_fields = ('name',)
    ordering = ('id',)
    fieldsets = (
        (None, {'fields': ('kind', 'name')}),
        ('Advanced options', {'classes': ('collapse',), 'fields': ('config',), 'description': 'Optional JSON settings (e.g. {"color": "#243b6b"} for tags).'}),
    )

admin.site.register(Master, MasterAdmin)
for model in (Profile,Workflow): admin.site.register(model)
class ReadOnly(admin.ModelAdmin):
    def has_add_permission(self,request): return False
    def has_change_permission(self,request,obj=None): return False
    def has_delete_permission(self,request,obj=None): return False
for model in (Audit,Approval,Document,Version,Notification,Note,SavedView,Favorite): admin.site.register(model,ReadOnly)
for model in (Master,Profile,Workflow,Audit,Approval,Document,Version,Notification,Note,SavedView,Favorite):
    registered=admin.site._registry[model]
    registered.has_module_permission=lambda request: request.user.is_superuser
    registered.has_view_permission=lambda request,obj=None: request.user.is_superuser
    if model in (Master,Profile,Workflow):
        registered.has_add_permission=lambda request: request.user.is_superuser
        registered.has_change_permission=lambda request,obj=None: request.user.is_superuser
        registered.has_delete_permission=lambda request,obj=None: request.user.is_superuser
