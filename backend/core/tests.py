import tempfile
from django.test import TestCase
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.contrib.auth.models import User
from django.utils import timezone
from .models import Document,Master,Notification,Version
from .services import visible,start_approval,attach,process_one

class AccessTests(TestCase):
    def setUp(self):
        self.a=User.objects.create_user('a',password='test-password-123')
        self.b=User.objects.create_user('b',password='test-password-123')
        self.d=Document.objects.create(owner=self.a,title='private')
    def test_private(self):
        self.assertFalse(visible(self.b).exists());self.assertTrue(visible(self.a).exists())
        self.client.force_login(self.b)
        self.assertEqual(self.client.get(f'/api/v1/documents/{self.d.pk}/').status_code,404)
    def test_share(self):
        self.d.viewers.add(self.b);self.assertTrue(visible(self.b).exists())
    def test_approval(self):
        start_approval(self.d,[self.b.pk]);self.assertEqual(self.d.approvals.first().status,'pending')

class UploadNotificationTests(TestCase):
    def setUp(self):
        self.user=User.objects.create_user('uploader',password='test-password-123')
        self.media=tempfile.TemporaryDirectory()
        settings=override_settings(MEDIA_ROOT=self.media.name)
        settings.enable()
        self.addCleanup(settings.disable)
        self.addCleanup(self.media.cleanup)
        self.client.force_login(self.user)

    def test_upload_creates_openable_notification(self):
        response=self.client.post('/api/v1/documents/',{'files':[SimpleUploadedFile('notice.txt',b'Uploaded content')]})
        self.assertEqual(response.status_code,201)
        document=response.json()[0]
        notifications=self.client.get('/api/v1/notifications/').json()
        self.assertEqual(len(notifications),1)
        self.assertEqual(notifications[0]['message'],'Document notice.txt has been added to DocNexa DMS.')
        self.assertEqual(notifications[0]['document_id'],document['id'])
        self.assertEqual(notifications[0]['document_title'],'notice.txt')

    def test_original_version_can_be_streamed_inline_for_preview(self):
        document=Document.objects.create(owner=self.user,title='Preview')
        version=Version.objects.create(
            document=document,
            file=SimpleUploadedFile('preview.pdf',b'%PDF-1.4 preview'),
            filename='preview.pdf',
            checksum='preview-checksum',
        )

        response=self.client.get(f'/api/v1/documents/{document.pk}/versions/{version.pk}/?preview=1')

        self.assertEqual(response.status_code,200)
        self.assertTrue(response['Content-Disposition'].startswith('inline;'))
        self.assertEqual(b''.join(response.streaming_content),b'%PDF-1.4 preview')

    def test_remove_all_only_clears_the_current_users_notifications(self):
        other=User.objects.create_user('other',password='test-password-123')
        Notification.objects.create(user=self.user,key='one',message='One')
        Notification.objects.create(user=other,key='two',message='Two')
        response=self.client.post('/api/v1/notifications/',{'action':'clear'})
        self.assertEqual(response.status_code,200)
        self.assertFalse(Notification.objects.filter(user=self.user).exists())
        self.assertTrue(Notification.objects.filter(user=other).exists())


class MetadataExtractionTests(TestCase):
    def setUp(self):
        self.user=User.objects.create_user('metadata_user',password='test-password-123')
        self.media=tempfile.TemporaryDirectory()
        settings=override_settings(MEDIA_ROOT=self.media.name)
        settings.enable()
        self.addCleanup(settings.disable)
        self.addCleanup(self.media.cleanup)

    def test_worker_extracts_configured_metadata_from_labeled_text(self):
        Master.objects.create(
            kind='custom_field',
            name='Invoice number',
            config={'keywords':['Invoice No']},
        )
        document=Document.objects.create(
            owner=self.user,
            title='invoice.txt',
            metadata={'mail_key':'mail:123'},
        )
        attach(document,SimpleUploadedFile(
            'invoice.txt',
            b'Invoice No: INV-2026-004\nSupplier: DocNexa',
        ))

        process_one(document.pk)

        document.refresh_from_db()
        self.assertEqual(document.processing,'ready')
        self.assertEqual(document.metadata,{
            'mail_key':'mail:123',
            'Invoice number':'INV-2026-004',
        })


class DashboardAnalyticsTests(TestCase):
    def test_dashboard_returns_seven_day_activity_and_processing_breakdown(self):
        from datetime import timedelta
        user=User.objects.create_user('dashboard_user',password='test-password-123')
        Document.objects.create(owner=user,title='Queued document')
        Document.objects.create(owner=user,title='Ready document',processing='ready')
        self.client.force_login(user)

        response=self.client.get('/api/v1/dashboard/')

        self.assertEqual(response.status_code,200)
        data=response.json()
        self.assertEqual(len(data['upload_activity']),7)
        start=timezone.localdate()-timedelta(days=6)
        expected={ (start+timedelta(days=offset)).isoformat():0 for offset in range(7)}
        for created in Document.objects.filter(owner=user).values_list('created',flat=True):
            day=timezone.localtime(created).date().isoformat()
            if day in expected: expected[day]+=1
        self.assertEqual(data['upload_activity'],[{'date':day,'count':expected[day]} for day in expected])
        self.assertEqual(data['processing_breakdown'],{'queued':1,'processing':0,'ready':1,'failed':0})


class DocumentFilterTests(TestCase):
    def setUp(self):
        from datetime import date
        self.user=User.objects.create_user('filter_user',password='test-password-123')
        self.other=User.objects.create_user('filter_other',password='test-password-123')
        self.tag_one=Master.objects.create(kind='tag',name='Invoices')
        self.tag_two=Master.objects.create(kind='tag',name='Paid')
        self.correspondent=Master.objects.create(kind='correspondent',name='DocNexa')
        self.document_type=Master.objects.create(kind='type',name='Invoice')
        self.storage_path=Master.objects.create(kind='storage_path',name='Finance')
        Master.objects.create(kind='custom_field',name='Invoice number')
        self.document=Document.objects.create(
            owner=self.user,
            title='DocNexa invoice',
            correspondent=self.correspondent,
            document_type=self.document_type,
            storage_path=self.storage_path,
            metadata={'Invoice number':'INV-2026-04'},
            expiry=date(2026,12,10),
        )
        self.document.tags.add(self.tag_one,self.tag_two)
        self.unassigned=Document.objects.create(owner=self.user,title='Unassigned document')
        self.shared=Document.objects.create(owner=self.other,title='Shared unassigned')
        self.shared.viewers.add(self.user)
        self.client.force_login(self.user)

    def test_combined_metadata_tag_date_and_master_filters(self):
        response=self.client.get('/api/v1/documents/',{
            'tags':f'{self.tag_one.pk},{self.tag_two.pk}',
            'tag_mode':'all',
            'correspondent':self.correspondent.pk,
            'document_type':self.document_type.pk,
            'storage_path':self.storage_path.pk,
            'metadata_field':'Invoice number',
            'metadata_value':'2026-04',
            'date_field':'expiry',
            'date_from':'2026-12-10',
            'date_to':'2026-12-10',
            'permission':'owned',
        })

        self.assertEqual(response.status_code,200)
        self.assertEqual([item['id'] for item in response.json()['items']],[self.document.pk])

    def test_unassigned_tags_and_shared_permission_filters(self):
        response=self.client.get('/api/v1/documents/',{'tags':'none','permission':'shared'})

        self.assertEqual(response.status_code,200)
        self.assertEqual([item['id'] for item in response.json()['items']],[self.shared.pk])

    def test_owner_can_assign_storage_path(self):
        response=self.client.patch(
            f'/api/v1/documents/{self.unassigned.pk}/',
            {'storage_path':self.storage_path.pk},
            content_type='application/json',
        )

        self.assertEqual(response.status_code,200)
        self.assertEqual(response.json()['storage_path'],self.storage_path.pk)
        self.assertEqual(response.json()['storage_path_name'],self.storage_path.name)


class BotTests(TestCase):
    def setUp(self):
        self.owner=User.objects.create_user('bot_owner',password='test-password-123')
        self.other=User.objects.create_user('bot_other',password='test-password-123')
        self.doc=Document.objects.create(
            owner=self.owner,
            title='Vendor Policy',
            processing='ready',
            text=(
                'DocNexa vendor invoices must be submitted within thirty days of delivery. '
                'All purchase orders above fifty thousand require finance approval. '
                'Standard payment terms are net forty five days from invoice receipt.'
            ),
        )

    def test_requires_authentication(self):
        res=self.client.post('/api/v1/bot/chat/',{'message':'payment terms'},content_type='application/json')
        self.assertEqual(res.status_code,403)

    def test_enforces_document_acl(self):
        self.client.force_login(self.other)
        res=self.client.post('/api/v1/bot/chat/',{'message':'payment terms','doc_id':self.doc.pk},content_type='application/json')
        self.assertEqual(res.status_code,404)
        global_res=self.client.post('/api/v1/bot/chat/',{'message':'payment terms'},content_type='application/json')
        self.assertEqual(global_res.status_code,200)
        self.assertEqual(global_res.json()['sources'],[])

    def test_qa_and_summarize(self):
        self.client.force_login(self.owner)
        qa=self.client.post('/api/v1/bot/chat/',{'message':'What are the payment terms?'},content_type='application/json')
        self.assertEqual(qa.status_code,200)
        self.assertIn('forty five days',qa.json()['answer'])
        self.assertEqual(qa.json()['sources'][0]['id'],self.doc.pk)

        summ=self.client.post('/api/v1/bot/chat/',{'message':'summarize','doc_id':self.doc.pk},content_type='application/json')
        self.assertEqual(summ.status_code,200)
        self.assertTrue(len(summ.json()['answer'])>20)

    def test_greeting_returns_welcome_note(self):
        self.client.force_login(self.owner)
        res=self.client.post('/api/v1/bot/chat/',{'message':'hi'},content_type='application/json')
        self.assertEqual(res.status_code,200)
        self.assertIn('Bijili',res.json()['answer'])
        self.assertIn(self.owner.username,res.json()['answer'])
        self.assertEqual(res.json()['sources'],[])

    def test_auto_tag_and_filter(self):
        from .bot import auto_tag_document
        auto_tag_document(self.doc)
        names=set(self.doc.tags.values_list('name',flat=True))
        self.assertIn('Receipts',names)
        self.client.force_login(self.owner)
        tag_id=self.doc.tags.get(name='Receipts').pk
        res=self.client.get(f'/api/v1/documents/?tag={tag_id}')
        self.assertEqual(res.status_code,200)
        self.assertEqual(res.json()['count'],1)
        self.assertIn('Receipts',[t['name'] for t in res.json()['items'][0]['tag_items']])

    def test_detail_returns_file_meta_and_duplicates(self):
        from .models import Version
        self.client.force_login(self.owner)
        dup=Document.objects.create(owner=self.owner,title='Duplicate Copy')
        private_dup=Document.objects.create(owner=self.other,title='Other User Copy')
        Version.objects.create(document=self.doc,filename='a.pdf',checksum='abc123')
        Version.objects.create(document=dup,filename='b.pdf',checksum='abc123')
        Version.objects.create(document=private_dup,filename='c.pdf',checksum='abc123')
        res=self.client.get(f'/api/v1/documents/{self.doc.pk}/')
        self.assertEqual(res.status_code,200)
        data=res.json()
        self.assertEqual(data['file_meta']['checksum'],'abc123')
        self.assertEqual(data['file_meta']['mime'],'application/pdf')
        self.assertEqual(data['duplicates'],[{'id':dup.pk,'title':'Duplicate Copy'}])


class AdminWorkflowApiTests(TestCase):
    def setUp(self):
        self.normal=User.objects.create_user('normal_u',password='test-password-123')
        self.admin=User.objects.create_superuser('super_u','s@example.com','test-password-123')

    def test_requires_superuser(self):
        self.client.force_login(self.normal)
        self.assertEqual(self.client.get('/api/v1/admin/users/').status_code,403)
        self.assertEqual(self.client.get('/api/v1/workflows/').status_code,403)

    def test_superuser_user_and_workflow_crud(self):
        from .models import Master
        dept=Master.objects.create(kind='department',name='Finance')
        self.client.force_login(self.admin)
        u_res=self.client.post('/api/v1/admin/users/',{'username':'newuser','password':'pw-123456','department':dept.pk},content_type='application/json')
        self.assertEqual(u_res.status_code,201)
        new_id=u_res.json()['id']

        w_res=self.client.post('/api/v1/workflows/',{'name':'Invoice Rule','keyword':'invoice','approvers':[new_id],'enabled':True},content_type='application/json')
        self.assertEqual(w_res.status_code,201)
        w_id=w_res.json()['id']

        tog=self.client.patch('/api/v1/workflows/',{'id':w_id,'enabled':False},content_type='application/json')
        self.assertEqual(tog.status_code,200)
        self.assertFalse(self.client.get('/api/v1/workflows/').json()[0]['enabled'])

        d_res=self.client.delete('/api/v1/workflows/',{'id':w_id},content_type='application/json')
        self.assertEqual(d_res.status_code,200)

    def test_bijili_extract_metadata_action(self):
        self.client.force_login(self.admin)
        doc=Document.objects.create(owner=self.admin,title='INV-2026-01',processing='ready',text='Invoice date 2026-11-13. Contact billing@DocNexa.in. Total USD 1250.00.')
        res=self.client.post(f'/api/v1/documents/{doc.pk}/',{'action':'extract_metadata'},content_type='application/json')
        self.assertEqual(res.status_code,200)
        meta=res.json()['metadata']
        self.assertEqual(meta['emails'],'billing@DocNexa.in')
        self.assertIn('2026-11-13',meta['detected_dates'])
        self.assertIn('USD 1250.00',meta['amounts'])
