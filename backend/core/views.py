from django.contrib.auth import authenticate, login, logout
from django.db import connection, DatabaseError
from django.middleware.csrf import get_token
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_POST
from django.http import JsonResponse
from django.core.cache import cache
from django.contrib.auth.models import User, Group
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema
import json, hashlib

def identity(user):
    return {'id':user.pk,'username':user.username,'display_name':user.get_full_name() or user.username,'is_staff':user.is_staff,'is_superuser':user.is_superuser}

@api_view(['GET'])
@permission_classes([AllowAny])
def health(request):
    try:
        with connection.cursor() as cursor: cursor.execute('SELECT 1'); cursor.fetchone()
    except DatabaseError:
        return Response({'status':'unavailable'},status=503)
    return Response({'status':'ok'})

@ensure_csrf_cookie
def csrf(request):
    return JsonResponse({'csrfToken':get_token(request)})

@require_POST
@csrf_protect
def signin(request):
    try:
        data=json.loads(request.body)
        username=data['username']; password=data['password']
        if not isinstance(username,str) or not isinstance(password,str) or len(username)>150 or len(password)>1024: raise ValueError()
    except (ValueError, KeyError, TypeError):
        return JsonResponse({'detail':'Invalid login request.'},status=400)
    key='login:'+hashlib.sha256((request.META.get('REMOTE_ADDR','')+'|'+username.casefold()).encode()).hexdigest()
    if cache.get(key,0)>=10: return JsonResponse({'detail':'Too many attempts. Try again later.'},status=429)
    user=authenticate(request,username=username,password=password)
    if user is None:
        cache.add(key,0,300)
        try: cache.incr(key)
        except ValueError: cache.set(key,1,300)
        return JsonResponse({'detail':'Invalid username or password.'},status=401)
    cache.delete(key)
    login(request,user)
    return JsonResponse(identity(user))

@require_POST
@csrf_protect
def signout(request):
    logout(request)
    return JsonResponse({'detail':'Signed out'})

@api_view(['GET'])
def me(request):
    return Response(identity(request.user))

@api_view(['GET'])
def dashboard(request):
    staff=request.user.is_staff
    return Response({'users':User.objects.filter(is_active=True).count() if staff else None,'groups':Group.objects.count() if staff else None,'documents':None,'pending_approvals':None,'phase':1})

@api_view(['GET'])
def dashboard(request):
    from datetime import datetime, time, timedelta
    from django.db.models import Count
    from django.utils import timezone
    from .services import visible
    from .models import Approval
    q=visible(request.user).filter(deleted=False)
    today=timezone.localdate()
    start=today-timedelta(days=6)
    day_start=timezone.make_aware(datetime.combine(start,time.min))
    day_end=timezone.make_aware(datetime.combine(today+timedelta(days=1),time.min))
    activity={}
    for _,created in q.filter(created__gte=day_start,created__lt=day_end).values_list('id','created'):
        day=timezone.localtime(created).date().isoformat()
        activity[day]=activity.get(day,0)+1
    upload_activity=[]
    for offset in range(7):
        day=start+timedelta(days=offset)
        upload_activity.append({'date':day.isoformat(),'count':activity.get(day.isoformat(),0)})
    processing_breakdown={'queued':0,'processing':0,'ready':0,'failed':0}
    processing_breakdown.update({row['processing']:row['count'] for row in q.values('processing').annotate(count=Count('id'))})
    return Response({'documents':q.count(),'pending_approvals':Approval.objects.filter(reviewer=request.user,status='pending',document__deleted=False).count(),'queued':processing_breakdown['queued'],'failed':processing_breakdown['failed'],'upload_activity':upload_activity,'processing_breakdown':processing_breakdown})
