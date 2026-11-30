import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { CrmWebForm } from '../../types/erp';
import { CrmFormRenderer, parseCrmFormFields } from './CrmFormRenderer';

interface CrmEmbedFormPageProps {
  slug: string;
}

function safeRedirectHref(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function CrmEmbedFormPage({ slug }: CrmEmbedFormPageProps) {
  const isEmbeddedIframe =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('embed') === '1';

  const [form, setForm] = useState<CrmWebForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<{ ref: string; message: string } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    setSubmitted(null);
    apiRequest<{ form: CrmWebForm }>(`/api/public/crm-forms/${encodeURIComponent(slug)}`, {
      skipAuthCheck: true,
    })
      .then((res) => {
        if (!active) return;
        setForm(res.form);
        setValues({});
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load form.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!isEmbeddedIframe || typeof window === 'undefined' || !containerRef.current) return;
    const el = containerRef.current;
    const postHeight = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      try {
        window.parent.postMessage({ type: 'kscat-crm-form-resize', slug, height }, '*');
      } catch {
        // ignore cross-window errors
      }
    };
    postHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(postHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isEmbeddedIframe, slug, loading, submitted, form]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const sourceUrl =
        typeof window !== 'undefined'
          ? document.referrer || window.location.href
          : '';
      const res = await apiRequest<{
        ok: boolean;
        ref: string;
        message: string;
        redirectUrl: string | null;
      }>(`/api/public/crm-forms/${encodeURIComponent(slug)}/submit`, {
        method: 'POST',
        body: {
          responses: values,
          sourceUrl,
        },
        skipAuthCheck: true,
      });

      try {
        window.parent.postMessage({ type: 'kscat-crm-form-submitted', slug, ref: res.ref }, '*');
      } catch {
        // ignore
      }

      const nextHref = safeRedirectHref(res.redirectUrl);
      if (nextHref) {
        window.location.href = nextHref;
        return;
      }

      setSubmitted({
        ref: res.ref,
        message: res.message || form.success_message,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit inquiry.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleReset() {
    setSubmitted(null);
    setSubmitError('');
    setValues({});
  }

  if (loading) {
    return (
      <div
        ref={containerRef}
        className={
          isEmbeddedIframe
            ? 'p-4 text-xs text-zinc-500 text-center'
            : 'min-h-screen bg-zinc-100 flex items-center justify-center p-6 text-sm text-zinc-600'
        }
      >
        Loading inquiry form...
      </div>
    );
  }

  if (!form) {
    return (
      <div
        ref={containerRef}
        className={
          isEmbeddedIframe
            ? 'p-4'
            : 'min-h-screen bg-zinc-100 flex items-center justify-center p-6'
        }
      >
        <div className="max-w-md w-full mx-auto bg-white border border-zinc-200 rounded-xl p-6 text-center space-y-2">
          <h1 className="text-sm font-semibold text-zinc-900">Form Unavailable</h1>
          <p className="text-xs text-zinc-600">
            {loadError || 'This web form is currently paused or could not be found.'}
          </p>
        </div>
      </div>
    );
  }

  const fields = parseCrmFormFields(form.fields_json);

  return (
    <div
      ref={containerRef}
      className={
        isEmbeddedIframe
          ? 'p-2 bg-transparent'
          : 'min-h-screen bg-zinc-100 py-10 px-4'
      }
    >
      <div className={isEmbeddedIframe ? 'w-full max-w-2xl mx-auto' : 'max-w-xl mx-auto space-y-4'}>
        {!isEmbeddedIframe && (
          <div className="flex items-center justify-between gap-4 text-xs text-zinc-500">
            <span>Lead &amp; Inquiry Capture</span>
            <span className="font-mono text-[11px]">{form.ref}</span>
          </div>
        )}

        {submitted ? (
          <div className="bg-white border border-zinc-200 rounded-xl p-8 text-center space-y-4 shadow-xs">
            <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-zinc-900">{form.headline}</h2>
              <p className="text-sm text-zinc-600 leading-relaxed">{submitted.message}</p>
              <p className="text-xs text-zinc-500 pt-1">
                Reference <span className="font-mono font-semibold text-zinc-900">{submitted.ref}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 rounded-lg border border-zinc-300 text-xs font-medium text-zinc-700 hover:bg-zinc-50 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Submit Another Inquiry</span>
            </button>
          </div>
        ) : (
          <CrmFormRenderer
            headline={form.headline}
            description={form.description}
            submitLabel={form.submit_label}
            accentColor={form.accent_color}
            themeMode={form.theme_mode}
            borderRadius={form.border_radius}
            fields={fields}
            values={values}
            onChange={(key, val) => setValues((prev) => ({ ...prev, [key]: val }))}
            onSubmit={handleSubmit}
            submitting={submitting}
            errorMessage={submitError}
          />
        )}
      </div>
    </div>
  );
}
