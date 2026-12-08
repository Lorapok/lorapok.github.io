import { useEffect, useState } from 'react';
import { verifiedPdfBlob } from '../../lib/filePreview';

function PdfPreviewSession({ url, title }: { url: string; title: string }) {
  const [preview, setPreview] = useState<{ src?: string; error?: string }>({});
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void fetch(url, { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error('The PDF could not be loaded.');
      return response.arrayBuffer();
    }).then((buffer) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(verifiedPdfBlob(buffer));
      setPreview({ src: objectUrl });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setPreview({ error: error instanceof Error ? error.message : 'PDF preview unavailable.' });
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);
  if (preview.error) return <p role="alert">{preview.error}</p>;
  if (!preview.src) return <p role="status">Checking PDF content…</p>;
  // The native PDF renderer receives only a verified PDF with a fixed MIME type.
  // Arbitrary HTML/SVG responses never become same-origin embedded documents.
  return <iframe src={`${preview.src}#toolbar=1&navpanes=0`} title={title} style={{ width: '100%', height: '100%', border: 0 }} />;
}

export default function PdfPreview(props: { url: string; title: string }) {
  return <PdfPreviewSession key={props.url} {...props} />;
}
