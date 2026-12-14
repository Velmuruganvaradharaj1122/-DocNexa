from django.contrib import admin
from django.urls import path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from core import views
urlpatterns=[path('admin/',admin.site.urls),path('api/v1/health/',views.health),path('api/v1/auth/csrf/',views.csrf),path('api/v1/auth/login/',views.signin),path('api/v1/auth/logout/',views.signout),path('api/v1/auth/me/',views.me),path('api/v1/dashboard/',views.dashboard),path('api/schema/',SpectacularAPIView.as_view(),name='schema'),path('api/docs/',SpectacularSwaggerView.as_view(url_name='schema'))]
from core import dms, bot
urlpatterns += [path('api/v1/documents/',dms.documents),path('api/v1/documents/<int:pk>/',dms.document),path('api/v1/documents/<int:pk>/versions/<int:version>/',dms.download),path('api/v1/masters/',dms.masters),path('api/v1/users/',dms.users),path('api/v1/approvals/',dms.approvals),path('api/v1/notifications/',dms.notifications),path('api/v1/saved/',dms.saved),path('api/v1/report/',dms.report),path('api/v1/audit/',dms.audit),path('api/v1/admin/users/',dms.admin_users),path('api/v1/workflows/',dms.workflows),path('api/v1/bot/chat/',bot.chat)]
