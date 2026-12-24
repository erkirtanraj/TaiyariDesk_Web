import { CheckCircle2, FileText, Loader2, Upload, X } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { apiRequest } from '../lib/api';

interface MediaUploadFieldProps {
  kind: 'image' | 'pdf';
  value: string;
  onChange: (urlOrKey: string, meta?: { originalName: string; sizeBytes: number }) => void;
  label?: string;
  placeholder?: string;
  compact?: boolean;
}

export function MediaUploadField({
  kind,
  value,
  onChange,
  label,
  placeholder,
  compact = false,
}: MediaUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [lastFile, setLastFile] = useState('');

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const maxBytes = kind === 'image' ? 5 * 1024 * 1024 : 12 * 1024 * 1024;
    if (file.size > maxBytes) {
      setError(kind === 'image' ? 'Image must be 5 MB or less.' : 'PDF must be 12 MB or less.');
      e.target.value = '';
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected file.'));
        reader.readAsDataURL(file);
      });

      if (kind === 'image') {
        const res = await apiRequest<{ url: string; size_bytes: number }>('/api/uploads/image', {
          method: 'POST',
          body: { fileName: file.name, mimeType: file.type, dataBase64: dataUrl },
        });
        onChange(res.url, { originalName: file.name, sizeBytes: res.size_bytes });
        setLastFile(file.name);
      } else {
        const res = await apiRequest<{ storage_key: string; size_bytes: number }>('/api/uploads/pdf', {
          method: 'POST',
          body: { fileName: file.name, mimeType: file.type, dataBase64: dataUrl },
        });
        onChange(res.storage_key, { originalName: file.name, sizeBytes: res.size_bytes });
        setLastFile(file.name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
      {label && <label className="block text-xs font-semibold text-slate-700">{label}</label>}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            placeholder || (kind === 'image' ? 'Upload image or paste URL' : 'Upload PDF to private vault')
          }
          className="min-w-0 flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        />
        <input
          ref={inputRef}
          type="file"
          accept={kind === 'image' ? 'image/png,image/jpeg,image/webp' : 'application/pdf'}
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50 shrink-0 cursor-pointer"
        >
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          {uploading ? 'Uploading...' : kind === 'image' ? 'Upload Image' : 'Upload PDF'}
        </button>
        {value && (
          <button
            type="button"
            aria-label="Clear uploaded file"
            onClick={() => {
              onChange('');
              setLastFile('');
            }}
            className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {kind === 'image' && value && !compact && (
        <div className="flex items-center gap-2.5 pt-0.5">
          <img
            src={value}
            alt="Uploaded preview"
            className="w-16 h-10 rounded object-cover border border-slate-200 bg-slate-50"
          />
          {lastFile && (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {lastFile}
            </span>
          )}
        </div>
      )}

      {kind === 'pdf' && lastFile && (
        <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
          <FileText className="w-3.5 h-3.5" />
          Stored securely in vault: {lastFile}
        </span>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
