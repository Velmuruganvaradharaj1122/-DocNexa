import math
import re
from collections import Counter
from django.db.models import Q
from rest_framework.decorators import api_view
from rest_framework.response import Response
from .models import Approval, Master, Notification
from .services import process_one, visible

STOPWORDS = frozenset({
    'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
    'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were',
    'will', 'with', 'this', 'these', 'those', 'what', 'which', 'who', 'whom',
    'when', 'where', 'why', 'how', 'can', 'could', 'should', 'would', 'do', 'does',
    'did', 'have', 'had', 'about', 'into', 'than', 'then', 'there', 'their', 'they',
    'you', 'your', 'me', 'my', 'we', 'our', 'please', 'tell', 'give', 'find', 'show',
})

SUMMARY_HINTS = ('summarize', 'summary', 'overview', 'tldr', 'tl;dr', 'key points')
GREETING_HINTS = {'hi', 'hello', 'hey', 'hii', 'hola', 'namaste'}
STATUS_HINTS = ('help', 'list doc', 'my doc', 'how many doc', 'pending approval', 'status')

TAG_RULES = {
    'Banking': ('#243b6b', ('bank', 'account', 'iban', 'swift', 'statement', 'transfer', 'deposit', 'cheque')),
    'Housing': ('#6f4e22', ('rent', 'lease', 'tenant', 'landlord', 'apartment', 'property', 'mortgage', 'housing')),
    'Insurance': ('#14667a', ('insurance', 'policy', 'premium', 'claim', 'coverage', 'insured', 'underwriter')),
    'Medical': ('#6d2856', ('medical', 'hospital', 'doctor', 'patient', 'diagnosis', 'prescription', 'clinic', 'health')),
    'Receipts': ('#4b7a2c', ('receipt', 'invoice', 'subtotal', 'amount due', 'paid', 'purchase order', 'payment')),
    'Taxes': ('#8b5e1a', ('tax', 'gst', 'vat', 'tds', 'withholding', 'fiscal', 'income tax')),
    'Warranty': ('#4f5bd5', ('warranty', 'guarantee', 'serial number', 'defect', 'repair', 'replacement')),
    'Confidential': ('#9b2c2c', ('confidential', 'nda', 'non-disclosure', 'restricted', 'internal only')),
    'Urgent': ('#b45309', ('urgent', 'asap', 'immediate', 'deadline', 'overdue', 'disposisi')),
}


def auto_tag_document(doc):
    """Assign colored tags based on extracted document title + content."""
    haystack = f'{doc.title} {doc.text}'.lower()
    words = set(re.findall(r'[a-z0-9]+', haystack))
    matched = []

    for tag_name, (color, keywords) in TAG_RULES.items():
        if any((kw in haystack if ' ' in kw else kw in words) for kw in keywords):
            tag, _ = Master.objects.get_or_create(kind='tag', name=tag_name, defaults={'config': {'color': color}})
            matched.append(tag)

    for custom in Master.objects.filter(kind='tag'):
        if custom in matched:
            continue
        kws = custom.config.get('keywords') if isinstance(custom.config, dict) else None
        terms = [str(k).lower() for k in kws] if isinstance(kws, list) else [custom.name.lower()]
        if any((t in haystack if ' ' in t else t in words) for t in terms if t):
            matched.append(custom)

    if not matched and not doc.tags.exists():
        inbox, _ = Master.objects.get_or_create(kind='tag', name='Inbox', defaults={'config': {'color': '#2b7a9b'}})
        matched.append(inbox)

    if matched:
        doc.tags.add(*matched)
    return matched


def extract_metadata_fields(doc):
    """Extract structured metadata fields from document title + text into doc.metadata."""
    text = f'{doc.title}\n{doc.text}'.strip()
    if not text:
        return doc.metadata

    meta = dict(doc.metadata) if isinstance(doc.metadata, dict) else {}
    extracted = {}

    dates = list(dict.fromkeys(re.findall(
        r'\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})\b',
        text,
        flags=re.IGNORECASE,
    )))[:5]
    if dates:
        extracted['detected_dates'] = ', '.join(dates)

    emails = list(dict.fromkeys(re.findall(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', text)))[:5]
    if emails:
        extracted['emails'] = ', '.join(emails)

    amounts = list(dict.fromkeys(re.findall(
        r'(?:USD|INR|IDR|EUR|Rs\.?|[$₹€])\s?\d[\d,]*(?:\.\d{1,2})?',
        text,
        flags=re.IGNORECASE,
    )))[:5]
    if amounts:
        extracted['amounts'] = ', '.join(amounts)

    refs = list(dict.fromkeys(re.findall(
        r'\b(?:[A-Z]{2,5}[-/]\d{2,4}[-/A-Z0-9]*|[A-Z]{2}\.\d{2}\.\d{2})\b',
        text,
    )))[:5]
    if refs:
        extracted['references'] = ', '.join(refs)

    for cf in Master.objects.filter(kind='custom_field'):
        m = re.search(rf'{re.escape(cf.name)}\s*[:\-]\s*([^\n\r;]+)', text, flags=re.IGNORECASE)
        if m and cf.name not in meta:
            extracted[cf.name] = m.group(1).strip()[:200]

    extracted['word_count'] = str(len(re.findall(r'\S+', doc.text))) if doc.text.strip() else '0'

    for k, v in extracted.items():
        if k not in meta or not str(meta[k]).strip():
            meta[k] = v

    if meta != doc.metadata:
        doc.metadata = meta
        doc.save(update_fields=['metadata'])
    return doc.metadata


def tokenize(text):
    return [t for t in re.findall(r'[a-z0-9]{2,}', text.lower()) if t not in STOPWORDS]


def split_sentences(text):
    raw = re.split(r'(?<=[.!?])\s+|\n+', text.strip())
    return [s.strip() for s in raw if len(s.strip()) >= 15]


def summarize_text(text, max_sentences=5):
    """Extractive summary: score sentences by normalized word TF + lead boost."""
    sentences = split_sentences(text)[:250]
    if not sentences:
        return ''
    if len(sentences) <= max_sentences:
        return ' '.join(sentences)

    tf = Counter()
    sent_tokens = []
    for s in sentences:
        toks = tokenize(s)
        sent_tokens.append(toks)
        tf.update(toks)
    if not tf:
        return ' '.join(sentences[:max_sentences])

    max_tf = max(tf.values())
    scored = []
    for idx, toks in enumerate(sent_tokens):
        if not toks:
            continue
        score = sum(tf[t] / max_tf for t in toks) / (len(toks) ** 0.5)
        if idx < 3:
            score *= 1.15
        scored.append((score, idx))

    top_indices = sorted(idx for _, idx in sorted(scored, reverse=True)[:max_sentences])
    return ' '.join(sentences[i] for i in top_indices)


def rank_passages(docs, query, top_k=4):
    """Rank sentences across accessible docs using BM25-style IDF scoring."""
    q_tokens = tokenize(query)
    if not q_tokens:
        return []

    corpus = []
    df = Counter()
    for doc in docs:
        for sent in split_sentences(doc.text)[:300]:
            toks = tokenize(sent)
            if not toks:
                continue
            corpus.append((doc, sent, toks))
            for term in set(toks):
                df[term] += 1

    if not corpus:
        return []

    n_docs = len(corpus)
    avg_len = sum(len(toks) for _, _, toks in corpus) / n_docs
    k1, b = 1.5, 0.75

    results = []
    for doc, sent, toks in corpus:
        counts = Counter(toks)
        doc_len = len(toks)
        score = 0.0
        for q in q_tokens:
            if q not in counts:
                continue
            idf = math.log((n_docs - df[q] + 0.5) / (df[q] + 0.5) + 1.0)
            freq = counts[q]
            denom = freq + k1 * (1 - b + b * (doc_len / avg_len))
            score += idf * (freq * (k1 + 1)) / denom
        if score > 0:
            results.append((score, doc, sent))

    results.sort(key=lambda item: item[0], reverse=True)
    return results[:top_k]


def _workspace_overview(user, accessible):
    total = accessible.count()
    ready = accessible.filter(processing='ready').count()
    queued = accessible.filter(processing__in=['queued', 'processing']).count()
    failed = accessible.filter(processing='failed').count()
    approvals = Approval.objects.filter(reviewer=user, status='pending', document__deleted=False).count()
    unread = Notification.objects.filter(user=user, read=False).count()
    recent = list(accessible.order_by('-id')[:3])
    lines = [
        f"Hi! I'm Bijili, your DocNexa DMS assistant.",
        f"You have {total} document(s): {ready} ready, {queued} queued/processing, {failed} failed.",
        f"Pending approvals: {approvals} · Unread notifications: {unread}.",
        "Ask me any question about your processed documents, or open a document and click 'Ask Bijili' to summarize it.",
    ]
    if queued and not ready:
        lines.append("Note: Your documents are still queued for OCR/text extraction—run `python manage.py dms_worker` so I can search inside their content.")
    return Response({
        'answer': '\n'.join(lines),
        'sources': [{'id': d.pk, 'title': d.title} for d in recent],
    })


@api_view(['POST'])
def chat(request):
    message = str(request.data.get('message', '')).strip()
    if not message:
        return Response({'detail': 'Message is required'}, status=400)

    doc_id = request.data.get('doc_id')
    accessible = visible(request.user).filter(deleted=False)
    words = set(re.findall(r'[a-z0-9]+', message.lower()))

    if doc_id is not None:
        doc = accessible.filter(pk=doc_id).first()
        if not doc:
            return Response({'detail': 'Document not found'}, status=404)
        if doc.processing == 'queued':
            process_one(doc.pk)
            doc.refresh_from_db()
        if not doc.text.strip():
            return Response({
                'answer': f'"{doc.title}" has no extracted text yet (OCR status: {doc.processing}).',
                'sources': [{'id': doc.pk, 'title': doc.title}],
            })
        if any(hint in message.lower() for hint in SUMMARY_HINTS):
            summary = summarize_text(doc.text)
            return Response({
                'answer': summary or doc.text[:600],
                'sources': [{'id': doc.pk, 'title': doc.title}],
            })
        hits = rank_passages([doc], message, top_k=4)
        if not hits:
            summary = summarize_text(doc.text, max_sentences=3)
            return Response({
                'answer': summary or doc.text[:500],
                'sources': [{'id': doc.pk, 'title': doc.title}],
            })
        answer = '\n\n'.join(f'• {sent}' for _, _, sent in hits)
        return Response({'answer': answer, 'sources': [{'id': doc.pk, 'title': doc.title}]})

    if words & GREETING_HINTS and len(words) <= 4:
        name = request.user.get_short_name() or request.user.username
        return Response({
            'answer': f"Hi {name}! I'm Bijili — ask me anything about your documents, or open one to summarize it.",
            'sources': [],
        })

    if any(k in message.lower() for k in STATUS_HINTS):
        return _workspace_overview(request.user, accessible)

    if not accessible.filter(processing='ready').exclude(text='').exists():
        for qpk in accessible.filter(processing='queued').values_list('pk', flat=True)[:3]:
            process_one(qpk)

    ready_docs = accessible.filter(processing='ready').exclude(text='')
    q_tokens = tokenize(message)
    candidates = ready_docs
    if q_tokens:
        filter_q = Q()
        for tok in q_tokens[:6]:
            filter_q |= Q(title__icontains=tok) | Q(text__icontains=tok)
        matched = list(ready_docs.filter(filter_q).order_by('-id')[:15])
        candidates = matched if matched else list(ready_docs.order_by('-id')[:10])
    else:
        candidates = list(ready_docs.order_by('-id')[:10])

    if not candidates:
        total = accessible.count()
        if total > 0:
            sample = list(accessible.order_by('-id')[:3])
            return Response({
                'answer': (
                    f'You have {total} document(s), but none have extracted text yet (they are still queued/processing). '
                    'Start the background worker (`python manage.py dms_worker`) to extract text so Bijili can search inside them.'
                ),
                'sources': [{'id': d.pk, 'title': d.title} for d in sample],
            })
        return Response({
            'answer': 'You do not have any documents yet. Upload a file to start asking Bijili questions.',
            'sources': [],
        })

    if any(hint in message.lower() for hint in SUMMARY_HINTS) and len(candidates) == 1:
        doc = candidates[0]
        return Response({
            'answer': summarize_text(doc.text) or doc.text[:600],
            'sources': [{'id': doc.pk, 'title': doc.title}],
        })

    hits = rank_passages(candidates, message, top_k=4)
    if not hits:
        return Response({
            'answer': 'I could not find a matching passage in your accessible documents. Try more specific keywords.',
            'sources': [],
        })

    sources_seen = {}
    lines = []
    for _, doc, sent in hits:
        sources_seen[doc.pk] = {'id': doc.pk, 'title': doc.title}
        lines.append(f'• [{doc.title}] {sent}')

    return Response({'answer': '\n\n'.join(lines), 'sources': list(sources_seen.values())})
