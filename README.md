# DocNexa Document Management System - integrated local test candidate

React/TypeScript, Redux Toolkit/RTK Query, Three.js, Vite, Django REST Framework, MySQL. No Docker or Kubernetes. AI deferred. This is an integrated prototype covering the principal functional areas, not a production-certified or complete feature-parity release.

## Windows local installation (PowerShell)
Install Python 3.12, Node.js 22 LTS, MySQL Server 8 and MySQL Workbench. Extract this ZIP. Open database/setup.sql in Workbench, replace the example password and execute as a database administrator. If the user already exists, set its password explicitly using ALTER USER. Use the same credentials below.

Development ports are configured in the project-root `port.config` file. Change `front_end_port` or `back_end_port` there to update the Vite server, Django development server, frontend API proxy, and Django's trusted local frontend origin.

Terminal 1, from project root:
```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
python -c "import secrets; print(secrets.token_urlsafe(64))"
notepad .env
```
Set DB_PASSWORD to your MySQL password and DJANGO_SECRET_KEY to the generated value. Keep DEBUG=true for localhost only. Then:
```powershell
python manage.py check
python manage.py makemigrations core
python manage.py migrate
python manage.py dms_index
python manage.py dms_seed
python manage.py createsuperuser
python manage.py runserver
```
Terminal 2, from project root:
```powershell
cd frontend
npm install
npm run dev
```
Terminal 3, from project root:
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python manage.py dms_worker
```
Open `http://localhost:<front_end_port>` and login with the superuser you created. Administration is at `http://localhost:<front_end_port>/admin/`. Use Admin to create normal users, profiles, groups and workflows. No default credentials. The local worker polls the database; Redis is not required in local mode. Do not run two different worker modes simultaneously. Start with a plain TXT file and a digital PDF to test extraction before configuring scanned OCR.

## OCR and Office files
Install Tesseract, Ghostscript and OCRmyPDF (see https://ocrmypdf.readthedocs.io/en/latest/installation.html). Ensure their executables are on PATH. Install LibreOffice for DOCX/XLSX/PPTX conversion, set LIBREOFFICE_CMD to its executable path if necessary. OCR_LANG=eng (install additional language data before setting e.g. eng+tam). Missing tools produce a failed processing state; install them and use Retry OCR. OCR processing is limited to one OCR job per document, with a timeout. The original file is preserved. The generated PDF for digital originals is not guaranteed PDF/A. Local antivirus is opt-in; never upload untrusted files without enabling CLAMAV_REQUIRED and installing clamscan. Run worker under a restricted OS user.

## Test flow
1. Create two regular users in Django admin, assign department profiles; sign in as one.
2. Upload TXT and PDF files; confirm the upload notification appears and use Open document. Wait for worker, search text, download original/archive, edit metadata, add note and version.
3. Share explicitly with the other user; check a third user cannot see or download it. Owner and explicit viewers/reviewers can see it; department profiles label documents, but do not automatically grant department-wide access.
4. Submit ordered reviewer IDs, sign in as reviewer, approve or return with remarks. A pending approval locks edits. Set expiry to today, wait for worker, check Notifications. Export CSV. Soft delete and restore.
5. Admin workflow: create enabled rule with keyword, optional type/tag, reviewer IDs as JSON array, then upload a matching document. Rules run after processing. Admin audit lists activity. Test IMAP only with a dedicated test mailbox.

## Optional IMAP import
Set IMAP_HOST, IMAP_USER, IMAP_PASSWORD, IMAP_OWNER in backend/.env, restart worker. SSL IMAP basic authentication is supported for providers allowing it. Unseen messages are fetched, attachments imported, then messages marked seen. Use only a dedicated mailbox. Microsoft Graph/OAuth and SMTP notification delivery are not implemented. Renewal notifications are in-app.

## Production (not validated)
See documentation/DEPLOYMENT.md. Azure Blob storage can be configured via STORAGE_BACKEND=azure, AZURE_STORAGE_CONNECTION_STRING, AZURE_STORAGE_CONTAINER (private container). Use Linux, Nginx, Gunicorn, systemd, TLS and separate DB/storage. Optional Redis + Celery: `celery -A config.celery worker -l info` and `celery -A config.celery beat -l info` (Linux), instead of dms_worker. Set CLAMAV_REQUIRED=true. Secure secrets and test backups/restores. Do not expose this prototype publicly without full security review. AI and SSO actual integration are deferred.

## Validation and scope
See documentation/VALIDATION.md for exact limitations. Generated migrations must be reviewed and committed after first local setup. No npm lockfile is supplied because dependencies could not be installed here. No external mailbox, Azure, OCR or MySQL live test was performed. Use `npm run build` and `python manage.py test` after installing dependencies.
