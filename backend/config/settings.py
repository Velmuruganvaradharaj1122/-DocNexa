import os
from pathlib import Path
from dotenv import load_dotenv
from django.core.exceptions import ImproperlyConfigured
from config.port_config import load_ports
BASE_DIR = Path(__file__).resolve().parent.parent
PORTS = load_ports()
load_dotenv(BASE_DIR / '.env')
DEBUG = os.getenv('DJANGO_DEBUG', 'false').lower() == 'true'
SECRET_KEY = os.getenv('DJANGO_SECRET_KEY', '')
if len(SECRET_KEY) < 32 or (not DEBUG and SECRET_KEY.startswith('dev-')):
    raise ImproperlyConfigured('Set a unique DJANGO_SECRET_KEY of at least 32 characters.')
ALLOWED_HOSTS = os.getenv('ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')
CSRF_TRUSTED_ORIGINS = list(dict.fromkeys(
    [x for x in os.getenv('CSRF_TRUSTED_ORIGINS', '').split(',') if x]
    + [
        f"http://localhost:{PORTS['front_end_port']}",
        f"http://127.0.0.1:{PORTS['front_end_port']}",
    ]
))
INSTALLED_APPS = ['django.contrib.admin','django.contrib.auth','django.contrib.contenttypes','django.contrib.sessions','django.contrib.messages','django.contrib.staticfiles','rest_framework','drf_spectacular','core']
MIDDLEWARE = ['django.middleware.security.SecurityMiddleware','django.contrib.sessions.middleware.SessionMiddleware','django.middleware.common.CommonMiddleware','django.middleware.csrf.CsrfViewMiddleware','django.contrib.auth.middleware.AuthenticationMiddleware','django.contrib.messages.middleware.MessageMiddleware','django.middleware.clickjacking.XFrameOptionsMiddleware']
ROOT_URLCONF = 'config.urls'
TEMPLATES = [{'BACKEND':'django.template.backends.django.DjangoTemplates','DIRS':[BASE_DIR/'core'/'templates'],'APP_DIRS':True,'OPTIONS':{'context_processors':['django.template.context_processors.request','django.contrib.auth.context_processors.auth','django.contrib.messages.context_processors.messages']}}]
WSGI_APPLICATION = 'config.wsgi.application'
DATABASES = {'default': {'ENGINE':'django.db.backends.mysql','NAME':os.getenv('DB_NAME','DocNexa_dms'),'USER':os.getenv('DB_USER','DocNexa_dms'),'PASSWORD':os.getenv('DB_PASSWORD',''),'HOST':os.getenv('DB_HOST','127.0.0.1'),'PORT':os.getenv('DB_PORT','3306'),'OPTIONS':{'charset':'utf8mb4','init_command':"SET sql_mode='STRICT_TRANS_TABLES'"}}}
AUTH_PASSWORD_VALIDATORS = [{'NAME':'django.contrib.auth.password_validation.'+x} for x in ['UserAttributeSimilarityValidator','MinimumLengthValidator','CommonPasswordValidator','NumericPasswordValidator']]
LANGUAGE_CODE='en-us'
TIME_ZONE='Asia/Kolkata'
USE_TZ=True
STATIC_URL='/static/'
STATIC_ROOT=BASE_DIR/'staticfiles'
DEFAULT_AUTO_FIELD='django.db.models.BigAutoField'
SESSION_COOKIE_HTTPONLY=True
SESSION_COOKIE_SECURE=not DEBUG
CSRF_COOKIE_SECURE=not DEBUG
SESSION_COOKIE_SAMESITE='Lax'
CSRF_COOKIE_SAMESITE='Lax'
SESSION_COOKIE_AGE=1800
SECURE_SSL_REDIRECT=not DEBUG
SECURE_PROXY_SSL_HEADER=('HTTP_X_FORWARDED_PROTO','https')
SECURE_HSTS_SECONDS=31536000 if not DEBUG else 0
SECURE_CONTENT_TYPE_NOSNIFF=True
X_FRAME_OPTIONS='DENY'
REST_FRAMEWORK={'DEFAULT_AUTHENTICATION_CLASSES':['rest_framework.authentication.SessionAuthentication'],'DEFAULT_PERMISSION_CLASSES':['rest_framework.permissions.IsAuthenticated'],'DEFAULT_SCHEMA_CLASS':'drf_spectacular.openapi.AutoSchema'}
SPECTACULAR_SETTINGS={'TITLE':'DocNexa DMS API','VERSION':'1.0.0','SERVE_PERMISSIONS':['rest_framework.permissions.IsAdminUser']}
STORAGES={'default':{'BACKEND':'django.core.files.storage.FileSystemStorage','OPTIONS':{'location':str(BASE_DIR/'private_storage')}},'staticfiles':{'BACKEND':'django.contrib.staticfiles.storage.StaticFilesStorage'}}
if os.getenv('STORAGE_BACKEND','local')=='azure':
    STORAGES['default']={'BACKEND':'storages.backends.azure_storage.AzureStorage','OPTIONS':{'connection_string':os.environ['AZURE_STORAGE_CONNECTION_STRING'],'azure_container':os.environ['AZURE_STORAGE_CONTAINER'],'expiration_secs':60}}
CELERY_BROKER_URL=os.getenv('REDIS_URL','redis://127.0.0.1:6379/0')
CELERY_TASK_IGNORE_RESULT=True
CACHES={'default':{'BACKEND':'django.core.cache.backends.locmem.LocMemCache'}} if DEBUG else {'default':{'BACKEND':'django.core.cache.backends.redis.RedisCache','LOCATION':CELERY_BROKER_URL}}
if DEBUG and os.getenv('DMS_TEST_SQLITE')=='1':
    DATABASES={'default':{'ENGINE':'django.db.backends.sqlite3','NAME':BASE_DIR/'local_test.sqlite3'}}
CELERY_BEAT_SCHEDULE={'process-queue':{'task':'core.tasks.process_queue','schedule':10.0},'renewals-mail':{'task':'core.tasks.scheduled','schedule':60.0}}
