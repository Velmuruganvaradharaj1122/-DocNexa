import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';

GlobalWorkerOptions.workerSrc = workerUrl;

const MIN_THUMBNAIL_WIDTH = 120;
const MAX_THUMBNAIL_WIDTH = 360;
const PAGE_GUTTER = 40;

type Props = {
  src: string;
  title: string;
};

function PageThumbnail({
  pdf,
  pageNumber,
  selected,
  onSelect,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const container = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { root: element.parentElement, rootMargin: '120px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let renderTask: RenderTask | undefined;

    pdf.getPage(pageNumber).then((page) => {
      if (cancelled) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 112 / baseViewport.width });
      const target = canvas.current;
      const context = target?.getContext('2d');
      if (!target || !context) return;
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      renderTask = page.render({ canvasContext: context, viewport });
      return renderTask.promise;
    }).catch((error: unknown) => {
      if (!cancelled && !(error instanceof Error && error.name === 'RenderingCancelledException')) {
        canvas.current?.classList.add('has-render-error');
      }
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageNumber, pdf, visible]);

  return (
    <button
      ref={container}
      type="button"
      className={`pdf-thumbnail${selected ? ' is-selected' : ''}`}
      aria-label={`Go to page ${pageNumber}`}
      aria-current={selected ? 'page' : undefined}
      onClick={onSelect}
    >
      <canvas ref={canvas} aria-hidden="true" />
      <span>{pageNumber}</span>
    </button>
  );
}

export function PdfPreview({ src, title }: Props) {
  const viewer = useRef<HTMLDivElement>(null);
  const pageScroll = useRef<HTMLDivElement>(null);
  const pageCanvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [thumbnailWidth, setThumbnailWidth] = useState(220);
  const [viewerWidth, setViewerWidth] = useState(0);
  const [pageAreaWidth, setPageAreaWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState('');
  const maxThumbnailWidth = Math.max(
    MIN_THUMBNAIL_WIDTH,
    Math.min(MAX_THUMBNAIL_WIDTH, viewerWidth - MIN_THUMBNAIL_WIDTH),
  );

  useEffect(() => {
    let cancelled = false;
    const loadingTask: PDFDocumentLoadingTask = getDocument(src);
    setPdf(null);
    setPageNumber(1);
    setError('');

    loadingTask.promise.then((loadedPdf) => {
      if (cancelled) {
        void loadedPdf.destroy();
        return;
      }
      setPdf(loadedPdf);
    }).catch(() => {
      if (!cancelled) setError('This PDF preview could not be opened. Download the original file to view it.');
    });

    return () => {
      cancelled = true;
      void loadingTask.destroy();
    };
  }, [src]);

  useEffect(() => {
    const element = viewer.current;
    if (!element) return;
    const updateSize = () => {
      const width = element.clientWidth;
      const maximum = Math.max(MIN_THUMBNAIL_WIDTH, Math.min(MAX_THUMBNAIL_WIDTH, width - MIN_THUMBNAIL_WIDTH));
      setViewerWidth(width);
      setThumbnailWidth((current) => Math.min(current, maximum));
    };
    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    updateSize();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = pageScroll.current;
    if (!element) return;
    const updateWidth = () => setPageAreaWidth(Math.max(0, element.clientWidth - PAGE_GUTTER));
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    updateWidth();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdf || !pageAreaWidth) return;
    let cancelled = false;
    let renderTask: RenderTask | undefined;

    pdf.getPage(pageNumber).then((page) => {
      if (cancelled) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = Math.min(1.6, pageAreaWidth / baseViewport.width);
      const viewport = page.getViewport({ scale: fitScale * zoom });
      const canvas = pageCanvas.current;
      const context = canvas?.getContext('2d', { alpha: false });
      if (!canvas || !context) return;

      const outputScale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.ceil(viewport.width * outputScale);
      canvas.height = Math.ceil(viewport.height * outputScale);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      renderTask = page.render({
        canvasContext: context,
        viewport,
        transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
      });
      return renderTask.promise;
    }).catch((renderError: unknown) => {
      if (!cancelled && !(renderError instanceof Error && renderError.name === 'RenderingCancelledException')) {
        setError('This PDF page could not be rendered.');
      }
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageAreaWidth, pageNumber, pdf, zoom]);

  const resizeThumbnailPane = (width: number) => {
    setThumbnailWidth(Math.max(MIN_THUMBNAIL_WIDTH, Math.min(maxThumbnailWidth, width)));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: thumbnailWidth };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    resizeThumbnailPane(drag.current.startWidth + event.clientX - drag.current.startX);
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };

  const handleSplitterKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      resizeThumbnailPane(thumbnailWidth + 20);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      resizeThumbnailPane(thumbnailWidth - 20);
    } else if (event.key === 'Home') {
      event.preventDefault();
      resizeThumbnailPane(MIN_THUMBNAIL_WIDTH);
    } else if (event.key === 'End') {
      event.preventDefault();
      resizeThumbnailPane(maxThumbnailWidth);
    }
  };

  return (
    <div className="pdf-viewer" ref={viewer} aria-label={`PDF preview: ${title}`}>
      <div className="pdf-viewer-toolbar">
        <div className="pdf-viewer-controls">
          <button type="button" aria-label="Previous page" disabled={!pdf || pageNumber <= 1} onClick={() => setPageNumber((current) => current - 1)}>
            <ChevronLeft size={17} />
          </button>
          <span>{pdf ? `${pageNumber} / ${pdf.numPages}` : 'Loading PDF…'}</span>
          <button type="button" aria-label="Next page" disabled={!pdf || pageNumber >= pdf.numPages} onClick={() => setPageNumber((current) => current + 1)}>
            <ChevronRight size={17} />
          </button>
        </div>
        <div className="pdf-viewer-controls">
          <button type="button" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((current) => Math.max(0.5, current - 0.25))}>
            <Minus size={16} />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom((current) => Math.min(2, current + 0.25))}>
            <Plus size={16} />
          </button>
        </div>
      </div>
      <div className="pdf-viewer-body">
        <aside className="pdf-thumbnail-pane" style={{ width: `${thumbnailWidth}px` }} aria-label="PDF pages">
          {pdf&&Array.from({ length: pdf.numPages }, (_, index) => {
            const number = index + 1;
            return <PageThumbnail key={number} pdf={pdf} pageNumber={number} selected={pageNumber === number} onSelect={() => setPageNumber(number)} />;
          })}
        </aside>
        <div
          className="pdf-viewer-splitter"
          role="separator"
          aria-label="Resize PDF thumbnails panel"
          aria-orientation="vertical"
          aria-valuemin={MIN_THUMBNAIL_WIDTH}
          aria-valuemax={maxThumbnailWidth}
          aria-valuenow={Math.min(thumbnailWidth, maxThumbnailWidth)}
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleSplitterKeyDown}
        >
          <span />
        </div>
        <div className="pdf-page-scroll" ref={pageScroll}>
          <div className="pdf-page-stage">
            {error
              ? <p className="pdf-viewer-error" role="status">{error}</p>
              : <canvas ref={pageCanvas} role="img" aria-label={`Page ${pageNumber} of ${pdf?.numPages ?? 0}`} />}
          </div>
        </div>
      </div>
    </div>
  );
}
