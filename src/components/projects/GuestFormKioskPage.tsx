import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { EventGuestForm } from '../../types/erp';
import { ClientInformationSheet, parseGuestFormFields } from './ClientInformationSheet';

interface GuestFormKioskPageProps {
  slug: string;
}

export function GuestFormKioskPage({ slug }: GuestFormKioskPageProps) {
  const [form, setForm] = useState<EventGuestForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [values, setValues] = useState<Record<string, string>>({
    date: new Date().toISOString().slice(0, 10),
  });
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiRequest<{ form: EventGuestForm }>(`/api/public/guest-forms/${encodeURIComponent(slug)}`, {
      skipAuthCheck: true,
    })
      .then((res) => {
        if (!active) return;
        setForm(res.form);
        setValues({ date: new Date().toISOString().slice(0, 10) });
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load guest registration form.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest<{ ok: boolean; ref: string }>(`/api/public/guest-forms/${encodeURIComponent(slug)}/submit`, {
        method: 'POST',
        body: { responses: values },
        skipAuthCheck: true,
      });
      setSubmittedRef(res.ref);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit form.');
    } finally {
      setSubmitting(false);
    }
  }

  function resetForNextGuest() {
    setSubmittedRef(null);
    setError('');
    setValues({ date: new Date().toISOString().slice(0, 10) });
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-100 flex items-center justify-center p-6">
        <div className="text-sm text-zinc-600">Loading event registration sheet...</div>
      </div>
    );
  }

  if (!form) {
    return (
      <div className="min-h-screen bg-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-zinc-200 rounded-xl p-6 text-center space-y-3">
          <h1 className="text-base font-semibold text-zinc-900">Event Form Unavailable</h1>
          <p className="text-xs text-zinc-600">{error || 'This guest registration form is inactive or not found.'}</p>
          <a
            href="/"
            className="inline-block px-4 py-2 rounded-lg bg-zinc-900 text-white text-xs font-medium"
          >
            Return to ERP Sign In
          </a>
        </div>
      </div>
    );
  }

  const fields = parseGuestFormFields(form.fields_json);

  return (
    <div className="min-h-screen bg-zinc-100 py-8 px-4">
      <div className="max-w-[780px] mx-auto space-y-4">
        <div className="flex items-center justify-between gap-4 text-xs text-zinc-500">
          <span>Event Guest Registration</span>
          <a href="/" className="text-zinc-700 hover:text-zinc-900 underline whitespace-nowrap">
            Staff Sign In
          </a>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {submittedRef ? (
          <div className="bg-white border border-zinc-300 rounded-xl p-8 text-center space-y-4">
            <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-zinc-900">Thank You for Visiting {form.event_name}</h2>
              <p className="text-xs text-zinc-600">
                Your Client Information Sheet has been recorded under reference{' '}
                <span className="font-mono font-semibold text-zinc-900">{submittedRef}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={resetForNextGuest}
              className="px-5 py-2.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-semibold"
            >
              Register Another Guest
            </button>
          </div>
        ) : (
          <ClientInformationSheet
            sheet={{
              event_name: form.event_name,
              event_date_display: form.event_date_display,
              venue: form.venue,
              sheet_title: form.sheet_title,
              company_subtitle: form.company_subtitle,
              show_logo: form.show_logo,
              title_color: form.title_color,
              date_color: form.date_color,
              fields,
            }}
            mode="fill"
            values={values}
            onChangeValue={(key, val) => setValues((prev) => ({ ...prev, [key]: val }))}
            onSubmit={handleSubmit}
            submitting={submitting}
            submitLabel="Submit Information Sheet"
            onClear={resetForNextGuest}
          />
        )}
      </div>
    </div>
  );
}
