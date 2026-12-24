import { Loader2, Mail, RefreshCw, Send } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';

interface EmailLogRow {
  id: number;
  recipient_email: string;
  subject: string;
  category: string;
  status: 'sent' | 'failed' | 'skipped';
  provider_host: string;
  error_message: string;
  created_at: string;
}

export function AdminSmtpTester() {
  const [recipient, setRecipient] = useState('');
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [logs, setLogs] = useState<EmailLogRow[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await apiRequest<{ logs: EmailLogRow[] }>('/api/admin/email-logs');
      setLogs(res.logs || []);
    } catch {
      setLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const handleSendTest = async () => {
    setSending(true);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; host: string; recipient: string }>(
        '/api/admin/system-config/test-email',
        {
          method: 'POST',
          body: { to: recipient.trim() || undefined },
        }
      );
      setStatusMsg({
        kind: 'ok',
        text: `Test email delivered to ${res.recipient} via ${res.host}.`,
      });
      loadLogs();
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to send test email.',
      });
      loadLogs();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/70 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
            <Mail className="w-4 h-4 text-blue-700" />
            Live SMTP Verification &amp; Delivery Logs
          </h4>
          <p className="text-xs text-slate-500">
            Sends a real test message using your saved MAIL_HOST, port, TLS/STARTTLS, and credentials.
          </p>
        </div>
        <button
          type="button"
          onClick={loadLogs}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
          Refresh Logs
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="email"
          value={recipient}
          onChange={(e) => setRecipient(e.target.value)}
          placeholder="Recipient email (defaults to your admin email)"
          className="flex-1 px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
        />
        <button
          type="button"
          disabled={sending}
          onClick={handleSendTest}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          {sending ? 'Sending...' : 'Send Test Email'}
        </button>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-lg text-xs font-medium border ${
            statusMsg.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {logs.length > 0 && (
        <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Recipient</th>
                <th className="py-2 px-3">Category</th>
                <th className="py-2 px-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.slice(0, 8).map((l) => (
                <tr key={l.id}>
                  <td className="py-2 px-3">
                    <span
                      className={`font-semibold uppercase text-[11px] ${
                        l.status === 'sent'
                          ? 'text-emerald-700'
                          : l.status === 'failed'
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {l.status}
                    </span>
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-800">{l.recipient_email}</td>
                  <td className="py-2 px-3 text-slate-600">{l.category}</td>
                  <td className="py-2 px-3 text-slate-500 max-w-xs truncate">
                    {l.error_message || `${l.provider_host || 'smtp'} · ${l.created_at}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
