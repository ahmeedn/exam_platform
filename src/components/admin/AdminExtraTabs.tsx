import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Cloud,
  Database,
  FileText,
  Image as ImageIcon,
  RefreshCw,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatBytes, formatDateTime } from '../../lib/format';
import { useToast } from '../ui/ToastProvider';

export function AdminFilesTab() {
  const { showToast } = useToast();
  const [files, setFiles] = useState<
    Array<{ id: number; original_name: string; file_type: string; size_bytes: number; url: string; created_at: string }>
  >([]);
  const [uploading, setUploading] = useState(false);

  const load = () => {
    apiRequest<{ files: typeof files }>('/api/admin/files', { admin: true })
      .then((res) => setFiles(res.files))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      await apiRequest('/api/admin/files', { method: 'POST', admin: true, formData: fd });
      showToast('تم رفع الملف بنجاح', 'success');
      load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل رفع الملف', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const remove = async (id: number) => {
    if (!window.confirm('حذف هذا الملف نهائيًا؟')) return;
    await apiRequest(`/api/admin/files/${id}`, { method: 'DELETE', admin: true });
    showToast('تم حذف الملف', 'success');
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">الملفات المرفوعة</h2>
          <p className="text-xs text-slate-500">ملفات المراجعة (PDF) وصور الأسئلة والأغلفة</p>
        </div>
        <label className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer">
          <Upload className="w-4 h-4" />
          <span>{uploading ? 'جارٍ الرفع...' : 'رفع صورة أو PDF'}</span>
          <input
            type="file"
            accept="application/pdf,image/png,image/jpeg,image/webp,image/gif"
            onChange={handleUpload}
            disabled={uploading}
            className="sr-only"
          />
        </label>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        {files.map((f) => (
          <div key={f.id} className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {f.file_type === 'pdf' ? (
                <FileText className="w-5 h-5 text-rose-500 shrink-0" />
              ) : (
                <ImageIcon className="w-5 h-5 text-blue-500 shrink-0" />
              )}
              <div className="min-w-0">
                <a
                  href={f.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-semibold hover:underline truncate block"
                >
                  {f.original_name}
                </a>
                <div className="text-xs text-slate-500 tabular-nums">
                  {formatBytes(f.size_bytes)} · {formatDateTime(f.created_at)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => remove(f.id)}
              className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminNotificationsTab() {
  const { showToast } = useToast();
  const [exams, setExams] = useState<Array<{ id: number; title: string }>>([]);
  const [items, setItems] = useState<
    Array<{ id: number; exam_title: string; title: string; description: string; link_url: string | null; link_label: string }>
  >([]);
  const [examId, setExamId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('فتح الرابط');

  const load = () => {
    apiRequest<{ notifications: typeof items }>('/api/admin/notifications', { admin: true })
      .then((res) => setItems(res.notifications))
      .catch(() => {});
  };

  useEffect(() => {
    load();
    apiRequest<{ exams: Array<{ id: number; title: string }> }>('/api/admin/exams', { admin: true })
      .then((res) => {
        setExams(res.exams);
        if (res.exams[0]) setExamId(String(res.exams[0].id));
      })
      .catch(() => {});
  }, []);

  const add = async () => {
    if (!examId || !title.trim()) {
      showToast('اختر الامتحان وأدخل عنوان الإشعار', 'error');
      return;
    }
    await apiRequest('/api/admin/notifications', {
      method: 'POST',
      admin: true,
      body: {
        exam_id: Number(examId),
        title,
        description,
        link_url: linkUrl || null,
        link_label: linkLabel || 'فتح الرابط',
      },
    });
    setTitle('');
    setDescription('');
    setLinkUrl('');
    showToast('تمت إضافة الإشعار', 'success');
    load();
  };

  const remove = async (id: number) => {
    await apiRequest(`/api/admin/notifications/${id}`, { method: 'DELETE', admin: true });
    load();
  };

  return (
    <div className="space-y-5">
      <h2 className="font-display text-xl font-bold">الإشعارات المخصصة للامتحانات</h2>
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select
            value={examId}
            onChange={(e) => setExamId(e.target.value)}
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title}
              </option>
            ))}
          </select>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان الإشعار..."
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
          <input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            dir="ltr"
            placeholder="https://... أو #/exam/..."
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
          <input
            value={linkLabel}
            onChange={(e) => setLinkLabel(e.target.value)}
            placeholder="نص الزر (مثل: فتح الملف)"
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
        </div>
        <textarea
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="وصف مختصر..."
          className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
        />
        <button
          type="button"
          onClick={add}
          className="min-h-[42px] px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
        >
          إضافة إشعار
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        {items.map((n) => (
          <div key={n.id} className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Bell className="w-4 h-4 text-blue-500 mt-1 shrink-0" />
              <div>
                <div className="text-sm font-bold">{n.title}</div>
                <div className="text-xs text-slate-500">{n.exam_title} · {n.description}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => remove(n.id)}
              className="p-2 text-rose-500 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminFeedbackTab() {
  const [items, setItems] = useState<
    Array<{ id: number; rating: number; message: string; full_name: string | null; exam_title: string | null; created_at: string }>
  >([]);

  const load = () => {
    apiRequest<{ feedback: typeof items }>('/api/admin/feedback', { admin: true })
      .then((res) => setItems(res.feedback))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const remove = async (id: number) => {
    await apiRequest(`/api/admin/feedback/${id}`, { method: 'DELETE', admin: true });
    load();
  };

  return (
    <div className="space-y-5">
      <h2 className="font-display text-xl font-bold">تقييمات المنصة</h2>
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        {items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">لا توجد تقييمات بعد.</div>
        ) : (
          items.map((f) => (
            <div key={f.id} className="p-4 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={`w-4 h-4 ${s <= f.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-700'}`}
                    />
                  ))}
                  <span className="text-xs text-slate-500 mr-2">
                    {f.full_name || 'زائر'} · {f.exam_title || 'عام'}
                  </span>
                </div>
                {f.message && <p className="text-sm text-slate-700 dark:text-slate-300">{f.message}</p>}
              </div>
              <button type="button" onClick={() => remove(f.id)} className="p-2 text-rose-500 cursor-pointer">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function AdminSettingsTab() {
  const { showToast } = useToast();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    apiRequest<{ settings: Record<string, string> }>('/api/admin/settings', { admin: true })
      .then((res) => setSettings(res?.settings && typeof res.settings === 'object' ? res.settings : {}))
      .catch(() => {});
  }, []);

  const saveSettings = async () => {
    await apiRequest('/api/admin/settings', {
      method: 'PUT',
      admin: true,
      body: settings,
    });
    showToast('تم حفظ إعدادات المنصة', 'success');
  };

  const changePassword = async () => {
    try {
      await apiRequest('/api/admin/auth/change-password', {
        method: 'POST',
        admin: true,
        body: { current_password: currentPassword, new_password: newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      showToast('تم تحديث كلمة المرور بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل التحديث', 'error');
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <h2 className="font-display text-xl font-bold">الإعدادات العامة</h2>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-500">اسم المنصة</label>
          <input
            value={settings.platform_name || ''}
            onChange={(e) => setSettings({ ...settings, platform_name: e.target.value })}
            className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-500">الوصف المختصر</label>
          <input
            value={settings.platform_tagline || ''}
            onChange={(e) => setSettings({ ...settings, platform_tagline: e.target.value })}
            className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={saveSettings}
          className="min-h-[42px] px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
        >
          حفظ الإعدادات
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <h3 className="font-display font-bold text-base">تغيير كلمة مرور الأدمن</h3>
        <input
          type="password"
          dir="ltr"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          placeholder="كلمة المرور الحالية"
          className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
        />
        <input
          type="password"
          dir="ltr"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="كلمة المرور الجديدة (8 أحرف على الأقل)"
          className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
        />
        <button
          type="button"
          disabled={!currentPassword || newPassword.length < 8}
          onClick={changePassword}
          className="min-h-[42px] px-5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
        >
          تحديث كلمة المرور
        </button>
      </div>

      <SupabaseSettingsCard />
    </div>
  );
}

interface SupabaseStatusState {
  configured: boolean;
  connected: boolean;
  has_publishable_key: boolean;
  has_secret_key: boolean;
  jwks_ok: boolean;
  bucket_name: string;
  bucket_ready: boolean;
  schema_ready: boolean;
  missing_tables: string[];
  table_counts: Array<{ table: string; sqlite_count: number; supabase_count: number | null }>;
  error?: string;
}

function SupabaseSettingsCard() {
  const { showToast } = useToast();
  const [status, setStatus] = useState<SupabaseStatusState | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [settingBucket, setSettingBucket] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<SupabaseStatusState>('/api/admin/supabase/status', { admin: true });
      setStatus(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر فحص اتصال Supabase', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const setupBucket = async () => {
    setSettingBucket(true);
    try {
      const res = await apiRequest<{ bucket: string; created: boolean }>(
        '/api/admin/supabase/setup-bucket',
        { method: 'POST', admin: true }
      );
      showToast(
        res.created ? `تم إنشاء حاوية التخزين ${res.bucket}` : `حاوية التخزين ${res.bucket} جاهزة بالفعل`,
        'success'
      );
      await loadStatus();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل تهيئة حاوية التخزين', 'error');
    } finally {
      setSettingBucket(false);
    }
  };

  const runSync = async () => {
    setSyncing(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        synced_tables: Array<{ table: string; rows: number; ok: boolean; error?: string }>;
        synced_files: Array<{ name: string; ok: boolean }>;
        error?: string;
      }>('/api/admin/supabase/sync', { method: 'POST', admin: true });
      const totalRows = res.synced_tables.reduce((acc, t) => acc + (t.ok ? t.rows : 0), 0);
      showToast(`تمت مزامنة ${totalRows} سجل و${res.synced_files.filter((f) => f.ok).length} ملف بنجاح`, 'success');
      await loadStatus();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشلت المزامنة مع Supabase', 'error');
      await loadStatus();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Database className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <div>
            <h3 className="font-display font-bold text-base">ربط Supabase</h3>
            <p className="text-xs text-slate-500">
              حالة قاعدة البيانات، والتحقق JWKS، وتخزين الملفات، ومزامنة البيانات
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadStatus}
          disabled={loading}
          className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث الحالة</span>
        </button>
      </div>

      {status && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            {[
              { label: 'الإعدادات', ok: status.configured },
              { label: 'الاتصال', ok: status.connected },
              { label: 'مفاتيح JWKS', ok: status.jwks_ok },
              { label: 'المخطط (13 جدول)', ok: status.schema_ready },
            ].map((item) => (
              <div
                key={item.label}
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center gap-2"
              >
                {item.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span className="font-medium truncate">{item.label}</span>
              </div>
            ))}
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cloud className="w-4 h-4 text-blue-500" />
              <span>
                حاوية التخزين:{' '}
                <code dir="ltr" className="font-mono font-semibold">
                  {status.bucket_name}
                </code>
              </span>
            </div>
            <span className={status.bucket_ready ? 'text-emerald-600 font-semibold' : 'text-amber-600 font-semibold'}>
              {status.bucket_ready ? 'جاهزة' : 'غير مُنشأة بعد'}
            </span>
          </div>

          {status.error && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200">
              {status.error}
            </div>
          )}

          {status.connected && !status.schema_ready && (
            <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200">
              نفّذ ملف <code dir="ltr" className="font-mono">supabase/migrations/0001_initial_schema.sql</code> داخل
              SQL Editor في لوحة Supabase لإنشاء الجداول ثم اضغط مزامنة البيانات.
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={setupBucket}
              disabled={!status.connected || settingBucket}
              className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              {settingBucket ? 'جارٍ التهيئة...' : 'تهيئة حاوية التخزين'}
            </button>
            <button
              type="button"
              onClick={runSync}
              disabled={!status.connected || syncing}
              className="min-h-[40px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
            >
              {syncing ? 'جارٍ المزامنة...' : 'مزامنة البيانات والملفات إلى Supabase'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

